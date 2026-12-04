import 'server-only'
import { z } from 'zod'
import type { createAdminClient } from '@/lib/supabase/admin'
import { normalizeEmail } from '@/lib/auth/admin-users'
import { appOrigin } from '@/lib/images/image-route'
import { checkKeyedRateLimit, rateLimitKey } from '@/lib/security/public-rate-limit'
import { columns } from '@/lib/supabase/columns'
import { isSlugTaken, slugError, SLUG_MAX, SLUG_MIN } from '@/lib/tenants/slug'
import type { BillingCycle, SubscriptionPlan } from '@/lib/subscriptions'
import { isDisposableEmail } from './disposable-domains'
import { signupConfirmEmail, signupExistingAccountEmail } from './emails'
import { newSignupToken } from './token'

// Solicitud de registro autoservicio (fase 8A, spec §1). Toda la lógica de
// /registro salvo BotID, que vive en la Server Action: así se prueba con la
// base y el envío simulados.
//
// Orden: formato (zod, reservados, desechables) sin base ni límites → límite de
// comprobaciones por IP → slug y perfil → límites de envío por IP y por correo →
// topes globales → solicitud y correo. Un error de formato o una dirección ocupada no gastan los
// envíos por hora de una persona real.
//
// Tras pasar la validación, la respuesta, las consultas y su orden son los mismos
// tenga o no cuenta el correo: no se revela quién está registrado. Con cuenta se
// guarda una solicitud señuelo (error = 'account_exists') cuyo token no se envía
// a nadie; sin ella, sondear dos veces el mismo slug delataría la diferencia.

type AdminDb = ReturnType<typeof createAdminClient>

const REQUEST_TTL_MS = 24 * 60 * 60 * 1000
const RATE_WINDOW_S = 60 * 60
/** Comprobaciones de dirección por IP: acota las consultas a la base. */
const CHECK_LIMIT = 30
/** Correos de registro por IP y por destinatario. */
const IP_LIMIT = 5
const EMAIL_LIMIT = 3
/**
 * Topes de toda la plataforma, para un abuso repartido entre muchas IPs y
 * correos. Correos de registro por hora (cuota de Resend y reputación del
 * dominio) y altas en 24 h (cada una trae presupuesto de IA de la prueba). Subirlos
 * es una decisión de operación: un pico real de registros también los toca.
 */
const GLOBAL_EMAIL_LIMIT = 20
const GLOBAL_EMAIL_KEY = 'all'
const DAILY_ACCOUNT_LIMIT = 50
const DAILY_WINDOW_MS = 24 * 60 * 60 * 1000

export const SIGNUP_GENERIC_ERROR = 'No pudimos procesar tu registro. Intenta de nuevo en unos minutos.'
const RATE_LIMITED_ERROR = 'Hiciste demasiados intentos. Espera una hora y vuelve a intentarlo.'
const CAPACITY_ERROR = 'Ahora mismo no podemos crear más cuentas. Inténtalo más tarde.'
const SLUG_TAKEN = 'Esa dirección ya está en uso'
/** signup_requests.error de una solicitud señuelo: nunca se puede confirmar. */
export const ACCOUNT_EXISTS = 'account_exists'

export type SignupInput = {
  businessName: string
  email:        string
  slug:         string
  plan:         'trial' | SubscriptionPlan
  cycle:        BillingCycle | null
  acceptTerms:  true
}

export type SignupResult =
  | { ok: true; email: string }
  | { ok: false; fieldErrors?: Partial<Record<keyof SignupInput, string>>; error?: string }

export interface SignupEmail {
  to:      string
  subject: string
  html:    string
  text:    string
  /** Para el log: qué correo salió. */
  kind:    'confirm' | 'existing'
}

export type SendFn = (email: SignupEmail) => Promise<{ ok: boolean }>

const NAME_REJECTED = 'Usa sólo el nombre de tu negocio, sin enlaces ni caracteres especiales.'
const CONTROL_OR_FORMAT = /[\p{Cc}\p{Cf}]/u
// El nombre también es el remitente visible del tenant ("Nombre" <slug@…>).
const HEADER_UNSAFE = /[<>"]/
// Esquema, "www." o dominio (o IP) seguido de ruta. "casas.com" a secas es un
// nombre legítimo.
const URL_LIKE = /:\/\/|www\.|\.(?:\p{L}{2,}|xn--[a-z0-9-]+|\d{1,3})(?::\d+)?\//iu

function looksLikeSpam(name: string): boolean {
  // NFKC: "evil.example／x" con caracteres de ancho completo se ve igual.
  return CONTROL_OR_FORMAT.test(name) || HEADER_UNSAFE.test(name) || URL_LIKE.test(name.normalize('NFKC'))
}

export const SignupSchema = z
  .object({
    // El nombre va en el asunto de un correo que recibe quien diga el formulario:
    // sin caracteres invisibles ni enlaces, para que no sirva de buzón de spam.
    businessName: z.string({ error: 'Escribe el nombre de tu negocio.' })
      .refine(s => !looksLikeSpam(s), NAME_REJECTED)
      .transform(s => s.replace(/\s+/g, ' ').trim())
      .pipe(z.string()
        .min(2, 'Escribe el nombre de tu negocio.')
        .max(80, 'Usa como máximo 80 caracteres.')),
    email: z.string({ error: 'Ingresa un email válido.' })
      .transform(normalizeEmail)
      .pipe(z.email('Ingresa un email válido.').max(254, 'Ingresa un email válido.')),
    slug: z.string({ error: 'Elige una dirección.' })
      .transform(s => s.trim().toLowerCase())
      .superRefine((slug, ctx) => {
        const problem = slugError(slug)
        if (problem === 'reservado') ctx.addIssue({ code: 'custom', message: 'Esa dirección está reservada' })
        if (problem === 'formato') {
          ctx.addIssue({
            code: 'custom',
            message: `Usa de ${SLUG_MIN} a ${SLUG_MAX} letras minúsculas, números o guiones.`,
          })
        }
      }),
    plan:  z.enum(['trial', 'esencial', 'growth', 'partner'], { error: 'Elige un plan.' }),
    cycle: z.enum(['month', 'year'], { error: 'Elige mensual o anual.' }).nullish(),
    acceptTerms: z.literal(true, { error: 'Acepta los Términos y la Privacidad para continuar.' }),
  })
  .superRefine((v, ctx) => {
    if (v.plan !== 'trial' && !v.cycle) {
      ctx.addIssue({ code: 'custom', path: ['cycle'], message: 'Elige mensual o anual.' })
    }
  })
  // La prueba no tiene ciclo: si llega uno (el formulario recuerda el último
  // elegido) se descarta.
  .transform((v): SignupInput => ({ ...v, cycle: v.plan === 'trial' ? null : (v.cycle ?? null) }))

function fieldErrorsOf(error: z.ZodError): Partial<Record<keyof SignupInput, string>> {
  const out: Partial<Record<keyof SignupInput, string>> = {}
  for (const issue of error.issues) {
    const key = issue.path[0] as keyof SignupInput | undefined
    if (key && !out[key]) out[key] = issue.message
  }
  return out
}

function logFailure(step: string, detail: string): SignupResult {
  console.error(JSON.stringify({ service: 'signup', error: step, detail: detail.slice(0, 500) }))
  return { ok: false, error: SIGNUP_GENERIC_ERROR }
}

/**
 * Topes globales. Se consultan igual tenga o no cuenta el correo. El de altas se
 * lee antes para no gastar un envío; si no se puede leer, no se registra a nadie.
 */
async function checkGlobalLimits(db: AdminDb, now: Date): Promise<SignupResult | null> {
  const { count, error } = await db
    .from('signup_requests')
    .select(columns('signup_requests', ['id']), { count: 'exact', head: true })
    .eq('status', 'consumed')
    .gt('consumed_at', new Date(now.getTime() - DAILY_WINDOW_MS).toISOString())
  if (error || count === null) return logFailure('daily_count_failed', error?.message ?? 'sin count')

  const limit =
    count >= DAILY_ACCOUNT_LIMIT ? 'daily_accounts'
    : !(await checkKeyedRateLimit(GLOBAL_EMAIL_KEY, 'signup-global', GLOBAL_EMAIL_LIMIT, RATE_WINDOW_S)) ? 'hourly_emails'
    : null
  if (!limit) return null
  console.warn(JSON.stringify({ service: 'signup', error: 'global_limit', limit, accounts_24h: count }))
  return { ok: false, error: CAPACITY_ERROR }
}

export async function handleSignupRequest(
  input: unknown,
  ctx: { ip: string; db: AdminDb; send: SendFn; now?: Date },
): Promise<SignupResult> {
  const parsed = SignupSchema.safeParse(input)
  if (!parsed.success) return { ok: false, fieldErrors: fieldErrorsOf(parsed.error) }
  const data = parsed.data

  if (isDisposableEmail(data.email)) {
    return { ok: false, fieldErrors: { email: 'Usa un correo permanente: no aceptamos correos temporales.' } }
  }

  if (!(await checkKeyedRateLimit(ctx.ip, 'signup-check', CHECK_LIMIT, RATE_WINDOW_S))) {
    return { ok: false, error: RATE_LIMITED_ERROR }
  }

  const [slugCheck, profile] = await Promise.all([
    isSlugTaken(ctx.db, data.slug, data.email).then(
      taken => ({ taken, error: null }),
      (e: unknown) => ({ taken: false, error: e instanceof Error ? e.message : 'unknown' }),
    ),
    ctx.db.rpc('auth_email_has_profile', { p_email: data.email }),
  ])
  if (slugCheck.error !== null) return logFailure('slug_check_failed', slugCheck.error)
  if (slugCheck.taken) return { ok: false, fieldErrors: { slug: SLUG_TAKEN } }
  if (profile.error) return logFailure('profile_check_failed', profile.error.message)

  // A partir de aquí siempre sale un correo, tenga o no cuenta. Primero la IP:
  // un bucle desde una sola IP no agota los intentos del correo que escriba.
  if (
    !(await checkKeyedRateLimit(ctx.ip, 'signup-ip', IP_LIMIT, RATE_WINDOW_S)) ||
    !(await checkKeyedRateLimit(data.email, 'signup-email', EMAIL_LIMIT, RATE_WINDOW_S))
  ) {
    return { ok: false, error: RATE_LIMITED_ERROR }
  }

  const now = ctx.now ?? new Date()
  const overLimit = await checkGlobalLimits(ctx.db, now)
  if (overLimit) return overLimit

  const origin = appOrigin()
  const hasAccount = profile.data === true
  const { token, hash } = newSignupToken()

  // Insertar → enviar → borrar las anteriores: si algo falla a mitad, el enlace
  // que la persona ya tenía sigue sirviendo.
  const { error: insertError } = await ctx.db.from('signup_requests').insert({
    email:             data.email,
    business_name:     data.businessName,
    slug:              data.slug,
    plan:              data.plan,
    billing_cycle:     data.cycle,
    token_hash:        hash,
    ip_hash:           rateLimitKey(ctx.ip),
    terms_accepted_at: now.toISOString(),
    expires_at:        new Date(now.getTime() + REQUEST_TTL_MS).toISOString(),
    error:             hasAccount ? ACCOUNT_EXISTS : null,
  })
  if (insertError) return logFailure('insert_failed', insertError.message)

  const email: SignupEmail = hasAccount
    ? { to: data.email, kind: 'existing', ...signupExistingAccountEmail({ loginUrl: `${origin}/login` }) }
    : {
        to: data.email,
        kind: 'confirm',
        ...signupConfirmEmail({
          businessName: data.businessName,
          url:          `${origin}/registro/confirmar?token=${token}`,
        }),
      }
  const sent = await ctx.send(email).catch(() => ({ ok: false }))

  if (!sent.ok) {
    const { error: removeError } = await ctx.db.from('signup_requests').delete().eq('token_hash', hash)
    if (removeError) logFailure('remove_unsent_failed', removeError.message)
    return { ok: false, error: SIGNUP_GENERIC_ERROR }
  }

  // Una sola solicitud pendiente por correo: la nueva reemplaza a las anteriores
  // aunque hayan cambiado el negocio o el plan. El correo ya salió: si este
  // borrado falla, la anterior caduca sola.
  const { error: deleteError } = await ctx.db
    .from('signup_requests')
    .delete()
    .eq('email', data.email)
    .eq('status', 'pending')
    .neq('token_hash', hash)
  if (deleteError) logFailure('delete_previous_failed', deleteError.message)

  return { ok: true, email: data.email }
}
