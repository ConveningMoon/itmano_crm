import 'server-only'
import type { createAdminClient } from '@/lib/supabase/admin'
import { columns } from '@/lib/supabase/columns'

// Alta de usuarios de Auth. Única vía: registro, owner desde el Centro de
// control e invitación de un agente.
//
// Un usuario de Auth sin perfil NUNCA se reutiliza: pudo crearlo otra persona con
// ese correo y una contraseña suya (account pre-hijacking), y su contraseña,
// sesiones, factores e identidades servirían para entrar en la cuenta nueva. Se
// descarta y se crea otro, con otro UUID.

type AdminDb = ReturnType<typeof createAdminClient>

/** Intentos de descartar y crear cuando otro proceso recrea el correo entre medias. */
const MAX_ATTEMPTS = 3

export type FreshAuthUserResult =
  | { ok: true; userId: string }
  /** El correo ya pertenece a alguien: no se tocó nada. */
  | { ok: false; reason: 'has_profile' }
  | { ok: false; reason: 'error'; message: string }

/**
 * Crea un usuario de Auth nuevo, con el correo confirmado y sin contraseña. El
 * correo tiene que haberse verificado (o ser responsabilidad de quien invita).
 */
export async function createFreshAuthUser(db: AdminDb, email: string): Promise<FreshAuthUserResult> {
  for (let attempt = 0; ; attempt++) {
    const profile = await db.rpc('auth_email_has_profile', { p_email: email })
    if (profile.error) return failed('auth_email_has_profile', profile.error.message)
    if (profile.data === true) return { ok: false, reason: 'has_profile' }
    if (attempt === MAX_ATTEMPTS) return { ok: false, reason: 'error', message: 'el correo sigue registrado tras descartarlo' }

    // Devuelve false si no hay nada que descartar o si acaba de aparecer un
    // perfil; en ese caso createUser falla y la siguiente vuelta lo ve.
    const discarded = await db.rpc('auth_discard_unprofiled_user', { p_email: email })
    if (discarded.error) return failed('auth_discard_unprofiled_user', discarded.error.message)

    const { data, error } = await db.auth.admin.createUser({ email, email_confirm: true })
    if (!error && data.user) return { ok: true, userId: data.user.id }
    if (!isAlreadyRegistered(error)) return { ok: false, reason: 'error', message: error?.message ?? 'desconocido' }
  }
}

function failed(step: string, message: string): FreshAuthUserResult {
  return { ok: false, reason: 'error', message: `${step}: ${message}` }
}

function isAlreadyRegistered(error: { code?: string; message: string } | null): boolean {
  if (!error) return false
  return error.code === 'email_exists' || error.code === 'user_already_exists'
    || /already (?:been )?registered/i.test(error.message)
}

/** El perfil que ya ocupa ese correo, para decirle a un administrador dónde está. */
export async function findProfileByEmail(
  db: AdminDb,
  email: string,
): Promise<{ tenant_id: string | null; role: string } | null> {
  const { data: userId, error } = await db.rpc('auth_user_id_by_email', { p_email: email })
  if (error || !userId) return null
  // Sin filtro de tenant a propósito: se busca precisamente si está en otro.
  const { data } = await db
    .from('user_profiles')
    .select(columns('user_profiles', ['tenant_id', 'role']))
    .eq('id', userId as string)
    .maybeSingle()
  return (data as unknown as { tenant_id: string | null; role: string } | null) ?? null
}
