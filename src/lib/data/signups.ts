import 'server-only'
import { createAdminClient } from '@/lib/supabase/admin'
import { columns } from '@/lib/supabase/columns'
import { ACCOUNT_EXISTS } from '@/lib/signup/request'

// Registros autoservicio de los últimos 30 días (spec fase 8, §4) para
// /admin/operacion. signup_requests no tiene policies (sólo service_role) y
// guarda correos de personas que aún no son clientes: lo lee el admin client y
// sólo lo consume la página después de comprobar que quien mira es super_admin.

const SIGNUP_COLUMNS = columns('signup_requests', [
  'business_name', 'email', 'created_at', 'expires_at', 'status', 'error',
])

export const SIGNUP_WINDOW_DAYS = 30
/** Cuántas solicitudes abiertas se listan (las más recientes). */
export const SIGNUP_LIST_LIMIT = 50

/** Texto corto de cada código de error conocido. Un código nuevo cae en 'Error':
 *  el error crudo de un proveedor nunca llega a la pantalla. */
const FAILURE_REASONS: Record<string, string> = {
  [ACCOUNT_EXISTS]: 'Ya tenía cuenta',
  provision_failed: 'Falló la creación',
  slug_taken:       'Dirección ocupada',
}

export interface SignupItem {
  businessName: string
  email:        string
  createdAt:    string
  status:       string
  /** pending/processing con expires_at ya pasado. Nunca en un señuelo. */
  expired:      boolean
  /** Motivo en español para filas fallidas y señuelos; null si no hay. */
  reason:       string | null
}

export interface SignupSummary {
  consumed: number
  /** pending + processing sin contar señuelos (cuentas que ya existían). */
  pending:  number
  failed:   number
  open:     SignupItem[]
}

interface SignupRowDb {
  business_name: string; email: string; created_at: string; expires_at: string
  status: string; error: string | null
}

export async function getSignupSummary(now: Date = new Date()): Promise<SignupSummary> {
  const db = createAdminClient()
  const since = new Date(now.getTime() - SIGNUP_WINDOW_DAYS * 86_400_000).toISOString()
  // head:true cuenta en la base: no depende del tope de filas de PostgREST.
  const count = () => db.from('signup_requests').select('id', { count: 'exact', head: true }).gte('created_at', since)

  const [consumed, pending, failed, open] = await Promise.all([
    count().eq('status', 'consumed'),
    // Un señuelo es status pending con error: no es una persona esperando.
    count().in('status', ['pending', 'processing']).is('error', null),
    count().eq('status', 'failed'),
    db.from('signup_requests')
      .select(SIGNUP_COLUMNS)
      .gte('created_at', since)
      .in('status', ['pending', 'processing', 'failed'])
      .order('created_at', { ascending: false })
      .limit(SIGNUP_LIST_LIMIT),
  ])
  for (const r of [consumed, pending, failed, open]) {
    if (r.error) throw new Error(`signup_requests: ${r.error.message}`)
  }

  const nowIso = now.toISOString()
  const items = ((open.data ?? []) as unknown as SignupRowDb[]).map((r): SignupItem => {
    const decoy = r.status !== 'failed' && r.error === ACCOUNT_EXISTS
    const live = (r.status === 'pending' || r.status === 'processing') && !decoy
    return {
      businessName: r.business_name,
      email:        r.email,
      createdAt:    r.created_at,
      status:       r.status,
      expired:      live && r.expires_at < nowIso,
      reason:       r.error === null ? null : (FAILURE_REASONS[r.error] ?? 'Error'),
    }
  })

  return {
    consumed: consumed.count ?? 0,
    pending:  pending.count ?? 0,
    failed:   failed.count ?? 0,
    open:     items,
  }
}
