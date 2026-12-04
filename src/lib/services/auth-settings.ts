import 'server-only'

// Ajustes públicos de Supabase Auth (GET /auth/v1/settings, con la llave anon).
// El CRM crea todas las cuentas desde el servidor: el registro público de GoTrue
// debe estar cerrado. Es un ajuste del proyecto, no del repositorio, así que nada
// en el código impide que alguien lo reabra; el cron de operación lo vigila.

const TIMEOUT_MS = 5_000

export type SignupSetting = { ok: true; disabled: boolean } | { ok: false; reason: string }

export async function readSignupSetting(): Promise<SignupSetting> {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
  if (!url || !key) return { ok: false, reason: 'falta la URL o la llave anon de Supabase' }
  try {
    const res = await fetch(`${url}/auth/v1/settings`, {
      headers: { apikey: key },
      signal: AbortSignal.timeout(TIMEOUT_MS),
      cache: 'no-store',
    })
    if (!res.ok) return { ok: false, reason: `HTTP ${res.status}` }
    const body = await res.json() as { disable_signup?: unknown } | null
    return { ok: true, disabled: body?.disable_signup === true }
  } catch (err) {
    return { ok: false, reason: err instanceof Error ? err.message : String(err) }
  }
}
