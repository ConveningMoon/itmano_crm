import 'server-only'
import { z } from 'zod'
import type { createAdminClient } from '@/lib/supabase/admin'
import { normalizeEmail } from '@/lib/auth/admin-users'
import { appOrigin } from '@/lib/images/image-route'
import { checkKeyedRateLimit, rateLimitKey } from '@/lib/security/public-rate-limit'
import { isSlugTaken, slugError, SLUG_MAX, SLUG_MIN } from '@/lib/tenants/slug'
import type { BillingCycle, SubscriptionPlan } from '@/lib/subscriptions'
import { isDisposableEmail } from './disposable-domains'
import { signupConfirmEmail, signupExistingAccountEmail } from './emails'
import { newSignupToken } from './token'

// Solicitud de registro autoservicio (fase 8A, spec §1). Toda la lógica de
// /registro salvo BotID, que vive en la Server Action: así se prueba con la
// base y el envío simulados.
//
// Orden del spec: rate limit, validación, desechables, slug, perfil, solicitud.
//
// Tras pasar la validación la respuesta es la misma tenga o no cuenta el
// correo: no se revela quién está registrado.

type AdminDb = ReturnType<typeof createAdminClient>

const REQUEST_TTL_MS = 24 * 60 * 60 * 1000
const RATE_WINDOW_S = 60 * 60
const IP_LIMIT = 5
const EMAIL_LIMIT = 3

export const SIGNUP_GENERIC_ERROR = 'No pudimos procesar tu registro. Intenta de nuevo en unos minutos.'
const RATE_LIMITED_ERROR = 'Hiciste demasiados intentos. Espera una hora y vuelve a intentarlo.'
const SLUG_TAKEN = 'Esa dirección ya está en uso'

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

export const SignupSchema = z
  .object({
    // Sin saltos de línea ni espacios repetidos: el nombre va en el asunto del correo.
    businessName: z.string({ error: 'Escribe el nombre de tu negocio.' })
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

/** El correo tal como llega, normalizado: el límite por correo corre antes que zod. */
function rawEmailOf(input: unknown): string | null {
  const email = (input as { email?: unknown } | null | undefined)?.email
  return typeof email === 'string' && email.trim() ? normalizeEmail(email) : null
}

function logFailure(step: string, detail: string): SignupResult {
  console.error(JSON.stringify({ service: 'signup', error: step, detail: detail.slice(0, 500) }))
  return { ok: false, error: SIGNUP_GENERIC_ERROR }
}

export async function handleSignupRequest(
  input: unknown,
  ctx: { ip: string; db: AdminDb; send: SendFn; now?: Date },
): Promise<SignupResult> {
  // Primero la IP: un bucle desde una sola IP no agota los intentos del correo
  // que escriba.
  if (!(await checkKeyedRateLimit(ctx.ip, 'signup-ip', IP_LIMIT, RATE_WINDOW_S))) {
    return { ok: false, error: RATE_LIMITED_ERROR }
  }
  const rawEmail = rawEmailOf(input)
  if (rawEmail && !(await checkKeyedRateLimit(rawEmail, 'signup-email', EMAIL_LIMIT, RATE_WINDOW_S))) {
    return { ok: false, error: RATE_LIMITED_ERROR }
  }

  const parsed = SignupSchema.safeParse(input)
  if (!parsed.success) return { ok: false, fieldErrors: fieldErrorsOf(parsed.error) }
  const data = parsed.data

  if (isDisposableEmail(data.email)) {
    return { ok: false, fieldErrors: { email: 'Usa un correo permanente: no aceptamos correos temporales.' } }
  }

  const [slugTaken, profile] = await Promise.all([
    isSlugTaken(ctx.db, data.slug, data.email),
    ctx.db.rpc('auth_email_has_profile', { p_email: data.email }),
  ])
  if (slugTaken) return { ok: false, fieldErrors: { slug: SLUG_TAKEN } }
  if (profile.error) return logFailure('profile_check_failed', profile.error.message)

  const origin = appOrigin()

  if (profile.data === true) {
    const sent = await ctx.send({
      to: data.email,
      kind: 'existing',
      ...signupExistingAccountEmail({ loginUrl: `${origin}/login` }),
    })
    if (!sent.ok) return { ok: false, error: SIGNUP_GENERIC_ERROR }
    return { ok: true, email: data.email }
  }

  // Una sola solicitud pendiente por correo: la nueva reemplaza a las
  // anteriores (y a sus enlaces) aunque hayan cambiado el negocio o el plan.
  const { error: deleteError } = await ctx.db
    .from('signup_requests')
    .delete()
    .eq('email', data.email)
    .eq('status', 'pending')
  if (deleteError) return logFailure('delete_pending_failed', deleteError.message)

  const now = ctx.now ?? new Date()
  const { token, hash } = newSignupToken()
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
  })
  if (insertError) return logFailure('insert_failed', insertError.message)

  const url = `${origin}/registro/confirmar?token=${token}`
  const sent = await ctx.send({
    to: data.email,
    kind: 'confirm',
    ...signupConfirmEmail({ businessName: data.businessName, url }),
  })
  if (!sent.ok) return { ok: false, error: SIGNUP_GENERIC_ERROR }

  return { ok: true, email: data.email }
}
