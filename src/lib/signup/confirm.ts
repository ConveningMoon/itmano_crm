import 'server-only'
import { TRIAL } from '@/lib/plans'
import type { createCheckoutTransaction } from '@/lib/paddle/checkout'
import type { createAdminClient } from '@/lib/supabase/admin'
import { columns } from '@/lib/supabase/columns'
import type { BillingCycle } from '@/lib/subscriptions'
import { provisionTenant } from '@/lib/tenants/provision'
import { signupTelegramText } from './notify'
import type { SignupPlan } from './preset'
import { ACCOUNT_EXISTS } from './request'
import { hashSignupToken } from './token'

// Confirmación del registro (fase 8A, spec §3): de un enlace verificado a un
// usuario de Auth, un tenant en prueba y una sesión.
//
//   1. Reclamar la solicitud (pending → processing) en un solo UPDATE: el enlace
//      vale una vez aunque se pulse dos.
//   2. Usuario de Auth: se reutiliza uno sin perfil o se crea.
//   3. provision_tenant: tenant, suscripción, perfil y solicitud consumida, todo
//      o nada.
//   4. Sesión, aviso y checkout. A partir de aquí la cuenta existe: ningún fallo
//      la deshace.
//
// Abrir la página sólo lee (getPendingSignup): los escáneres de correo siguen el
// enlace antes que la persona.

type AdminDb = ReturnType<typeof createAdminClient>

export type ConfirmError =
  | 'used_or_expired'
  | 'account_exists'
  | 'slug_taken'
  /** No se llegó a reclamar la solicitud: el mismo enlace sigue sirviendo. */
  | 'retry'
  | 'unknown'

export type ConfirmResult =
  | { ok: true; redirectTo: string }
  | { ok: false; error: ConfirmError }

export interface ConfirmDeps {
  db:            AdminDb
  /** Lanza si no queda abierta la sesión de exactamente ese usuario. */
  createSession: (email: string, userId: string) => Promise<void>
  startCheckout: typeof createCheckoutTransaction
  notify:        (text: string) => Promise<void>
}

interface ClaimedRequest {
  id:            string
  email:         string
  business_name: string
  slug:          string
  plan:          SignupPlan
  billing_cycle: BillingCycle | null
}

const WELCOME = '/dashboard?bienvenida=1'

// La forma que emite newSignupToken. Lo demás ni se hashea ni llega a la base.
const TOKEN_FORMAT = /^[A-Za-z0-9_-]{43}$/

function tokenHash(token: unknown): string | null {
  return typeof token === 'string' && TOKEN_FORMAT.test(token) ? hashSignupToken(token) : null
}

// Nunca el token, su hash ni el correo: la solicitud se identifica por su id.
function log(level: 'error' | 'warn', error: string, requestId: string | null, detail?: unknown) {
  const text = detail instanceof Error ? detail.message : detail === undefined ? undefined : String(detail)
  console[level](JSON.stringify({ service: 'signup', error, request_id: requestId, detail: text?.slice(0, 500) }))
}

/** Lo que muestra la página. Sólo lee. Lanza si la base falla. */
export async function getPendingSignup(
  db: AdminDb,
  token: string,
): Promise<{ businessName: string; email: string } | null> {
  const hash = tokenHash(token)
  if (!hash) return null
  const { data, error } = await db
    .from('signup_requests')
    .select(columns('signup_requests', ['business_name', 'email']))
    .eq('token_hash', hash)
    .eq('status', 'pending')
    .is('error', null)
    .gt('expires_at', new Date().toISOString())
    .maybeSingle()
  if (error) throw new Error(`getPendingSignup: ${error.message}`)
  if (!data) return null
  const row = data as unknown as Pick<ClaimedRequest, 'business_name' | 'email'>
  return { businessName: row.business_name, email: row.email }
}

export async function confirmSignupCore(token: string, deps: ConfirmDeps): Promise<ConfirmResult> {
  const { db } = deps
  const hash = tokenHash(token)
  if (!hash) return { ok: false, error: 'used_or_expired' }

  // Las solicitudes señuelo (error no nulo) no se pueden reclamar.
  const { data, error: claimError } = await db
    .from('signup_requests')
    .update({ status: 'processing' })
    .eq('token_hash', hash)
    .eq('status', 'pending')
    .is('error', null)
    .gt('expires_at', new Date().toISOString())
    .select(columns('signup_requests', ['id', 'email', 'business_name', 'slug', 'plan', 'billing_cycle']))
    .maybeSingle()
  if (claimError) {
    log('error', 'claim_failed', null, claimError.message)
    return { ok: false, error: 'retry' }
  }
  if (!data) return { ok: false, error: 'used_or_expired' }
  const request = data as unknown as ClaimedRequest

  const account = await createAccount(db, request)
  if (!account.ok) return account

  let hasSession = true
  try {
    await deps.createSession(request.email, account.userId)
  } catch (e) {
    hasSession = false
    log('error', 'session_failed', request.id, e)
  }

  try {
    await deps.notify(signupTelegramText({
      businessName: request.business_name,
      slug:         request.slug,
      email:        request.email,
      plan:         request.plan,
      cycle:        request.billing_cycle,
    }))
  } catch (e) {
    log('warn', 'notify_failed', request.id, e)
  }

  if (!hasSession) return { ok: true, redirectTo: '/login?error=cuenta-creada' }
  if (request.plan === 'trial') return { ok: true, redirectTo: WELCOME }

  // El plan y el ciclo salen de la solicitud reclamada. Si Paddle falla, la
  // cuenta queda en la misma prueba y se paga desde Configuración.
  try {
    if (!request.billing_cycle) throw new Error('la solicitud no trae ciclo')
    const { transactionId } = await deps.startCheckout(account.tenantId, request.plan, request.billing_cycle)
    return { ok: true, redirectTo: `/pago?_ptxn=${encodeURIComponent(transactionId)}&desde=registro` }
  } catch (e) {
    log('warn', 'checkout_failed', request.id, e)
    return { ok: true, redirectTo: WELCOME }
  }
}

type AccountResult = { ok: true; tenantId: string; userId: string } | { ok: false; error: ConfirmError }

async function createAccount(db: AdminDb, request: ClaimedRequest): Promise<AccountResult> {
  let userId: string | null = null
  // Sólo se puede borrar un usuario que creó este intento, y sólo si la base
  // respondió que el alta falló: ante un corte de red puede estar a medias.
  let deletable = false
  let reason: 'slug_taken' | 'unknown' = 'unknown'
  try {
    const owner = await resolveOwner(db, request.email)
    if (owner === ACCOUNT_EXISTS) {
      await markFailed(db, request.id, ACCOUNT_EXISTS)
      return { ok: false, error: 'account_exists' }
    }
    userId = owner.userId

    const tenant = await provisionTenant(db, {
      name:            request.business_name,
      slug:            request.slug,
      plan:            TRIAL.plan,
      startTrial:      true,
      ownerUserId:     owner.userId,
      signupRequestId: request.id,
    })
    if (tenant.ok) return { ok: true, tenantId: tenant.tenantId, userId }
    deletable = owner.created && tenant.definite
    if (tenant.error === 'slug_taken') reason = 'slug_taken'
    log(reason === 'slug_taken' ? 'warn' : 'error', 'provision_failed', request.id, tenant.message)
  } catch (e) {
    log('error', 'create_account_failed', request.id, e)
  }
  return rollback(db, request, reason, userId, deletable)
}

/**
 * Cierra la solicitud fallida y borra el usuario sólo si se puede (`deletable`) y
 * nadie más lo está usando. Cerrarla espera a un provision_tenant en curso, que
 * tiene el lock de la fila, e impide que uno tardío la consuma. Ante la duda no
 * borra: un usuario de Auth sin perfil
 * no puede entrar y el siguiente registro lo reutiliza.
 */
async function rollback(
  db: AdminDb,
  request: ClaimedRequest,
  reason: 'slug_taken' | 'unknown',
  userId: string | null,
  deletable: boolean,
): Promise<AccountResult> {
  try {
    const closed = await markFailed(db, request.id, reason === 'slug_taken' ? 'slug_taken' : 'provision_failed')
    if (!closed) {
      // Ya no estaba en proceso: la transacción se confirmó y se perdió la
      // respuesta. La cuenta existe.
      const tenantId = await consumedTenant(db, request.id)
      if (tenantId && userId) return { ok: true, tenantId, userId }
      return { ok: false, error: 'unknown' }
    }

    // Otra solicitud del mismo correo puede haber adoptado este usuario. El orden
    // importa: de "en proceso" pasa a "con perfil" en una sola transacción.
    const othersInProgress = await hasOtherInProgress(db, request)
    const hasProfile = await emailHasProfile(db, request.email)

    if (hasProfile) {
      const { error } = await db
        .from('signup_requests')
        .update({ error: ACCOUNT_EXISTS })
        .eq('id', request.id)
        .eq('status', 'failed')
      if (error) log('warn', 'update_reason_failed', request.id, error.message)
      return { ok: false, error: 'account_exists' }
    }
    if (userId && deletable && !othersInProgress) {
      const { error } = await db.auth.admin.deleteUser(userId)
      if (error) log('error', 'delete_user_failed', request.id, error.message)
    }
    return { ok: false, error: reason }
  } catch (e) {
    log('error', 'rollback_failed', request.id, e)
    return { ok: false, error: reason }
  }
}

async function resolveOwner(
  db: AdminDb,
  email: string,
): Promise<{ userId: string; created: boolean } | typeof ACCOUNT_EXISTS> {
  const before = await findOwner(db, email)
  if (before === ACCOUNT_EXISTS) return before
  if (before) return { userId: await confirmEmail(db, before), created: false }

  const { data, error } = await db.auth.admin.createUser({ email, email_confirm: true })
  if (!error && data.user) return { userId: data.user.id, created: true }
  if (!isAlreadyRegistered(error)) throw new Error(`createUser: ${error?.message ?? 'sin usuario'}`)

  // Otra petición lo creó entre la búsqueda y el alta.
  const raced = await findOwner(db, email)
  if (raced === ACCOUNT_EXISTS) return raced
  if (!raced) throw new Error('createUser: el correo está registrado y no se encuentra')
  return { userId: await confirmEmail(db, raced), created: false }
}

/** Usuario de Auth con ese correo: ACCOUNT_EXISTS si ya tiene perfil, null si no hay. */
async function findOwner(db: AdminDb, email: string): Promise<string | typeof ACCOUNT_EXISTS | null> {
  const [hasProfile, user] = await Promise.all([
    emailHasProfile(db, email),
    db.rpc('auth_user_id_by_email', { p_email: email }),
  ])
  if (user.error) throw new Error(`auth_user_id_by_email: ${user.error.message}`)
  return hasProfile ? ACCOUNT_EXISTS : ((user.data as string | null) ?? null)
}

async function confirmEmail(db: AdminDb, userId: string): Promise<string> {
  const { error } = await db.auth.admin.updateUserById(userId, { email_confirm: true })
  if (error) throw new Error(`updateUserById: ${error.message}`)
  return userId
}

function isAlreadyRegistered(error: { code?: string; message: string } | null): boolean {
  if (!error) return false
  return error.code === 'email_exists' || error.code === 'user_already_exists'
    || /already (?:been )?registered/i.test(error.message)
}

async function emailHasProfile(db: AdminDb, email: string): Promise<boolean> {
  const { data, error } = await db.rpc('auth_email_has_profile', { p_email: email })
  if (error) throw new Error(`auth_email_has_profile: ${error.message}`)
  return data === true
}

async function hasOtherInProgress(db: AdminDb, request: ClaimedRequest): Promise<boolean> {
  const { data, error } = await db
    .from('signup_requests')
    .select(columns('signup_requests', ['id']))
    .eq('email', request.email)
    .eq('status', 'processing')
    .neq('id', request.id)
    .limit(1)
    .maybeSingle()
  if (error) throw new Error(`hasOtherInProgress: ${error.message}`)
  return Boolean(data)
}

/** true si pasó de processing a failed; false si ya no estaba en proceso. */
async function markFailed(db: AdminDb, requestId: string, reason: string): Promise<boolean> {
  const { data, error } = await db
    .from('signup_requests')
    .update({ status: 'failed', error: reason })
    .eq('id', requestId)
    .eq('status', 'processing')
    .select(columns('signup_requests', ['id']))
    .maybeSingle()
  if (error) throw new Error(`markFailed: ${error.message}`)
  return Boolean(data)
}

async function consumedTenant(db: AdminDb, requestId: string): Promise<string | null> {
  const { data, error } = await db
    .from('signup_requests')
    .select(columns('signup_requests', ['tenant_id']))
    .eq('id', requestId)
    .eq('status', 'consumed')
    .maybeSingle()
  if (error) throw new Error(`consumedTenant: ${error.message}`)
  return (data as unknown as { tenant_id: string | null } | null)?.tenant_id ?? null
}
