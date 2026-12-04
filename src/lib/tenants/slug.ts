import type { createAdminClient } from '@/lib/supabase/admin'
import { HOSTED_SUBDOMAIN_REWRITE } from '@/lib/hosted-page'
import { columns } from '@/lib/supabase/columns'

type AdminDb = ReturnType<typeof createAdminClient>

export const SLUG_MIN = 3
export const SLUG_MAX = 40

const SLUG_FORMAT = /^[a-z0-9]+(?:-[a-z0-9]+)*$/

/** Direcciones que el producto usa para sí mismo; ningún tenant puede tomarlas. */
export const RESERVED_SLUGS: ReadonlySet<string> = new Set([
  'www', 'app', 'api', 'admin', 'mail', 'lm', 'events', 'forms', 'properties',
  'news', 'itmano', 'registro', 'login', 'auth', 'pago', 'planes', 'soporte',
  'help', 'ayuda', 'static', 'assets',
  // Rutas que src/proxy.ts deja pasar sin reescribir: en lm.itmano.com la primera
  // parte del path es el slug, y la página alojada del tenant no se serviría.
  'web', 'hp', 'nl', 'terminos', 'privacidad', 'reembolsos', 'unsubscribe',
  // Remitentes: el slug es la parte local de <slug>@mail.itmano.com, el mismo
  // dominio de los correos de la plataforma (authEmailFrom). Con uno de estos un
  // cliente escribiría como si fuera ITMANO o un buzón de administración.
  'acceso', 'noreply', 'no-reply', 'support', 'security', 'seguridad', 'billing',
  'facturacion', 'pagos', 'cuenta', 'cuentas', 'info', 'hola', 'contacto',
  'equipo', 'notificaciones', 'alertas', 'postmaster', 'abuse', 'hostmaster',
  'webmaster', 'root',
  ...Object.keys(HOSTED_SUBDOMAIN_REWRITE),
])

/** Propone una dirección a partir del nombre del negocio. */
export function slugify(name: string): string {
  return name
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, SLUG_MAX)
    .replace(/-+$/g, '')
}

export function slugError(slug: string): 'formato' | 'reservado' | null {
  // Los reservados van primero: 'lm' es más corto que el mínimo y aun así debe
  // decir "reservada", no "formato".
  if (RESERVED_SLUGS.has(slug)) return 'reservado'
  if (slug.length < SLUG_MIN || slug.length > SLUG_MAX || !SLUG_FORMAT.test(slug)) return 'formato'
  return null
}

/**
 * ¿La dirección ya está tomada? Cuenta los tenants (por slug y por el id
 * `tenant-<slug>` que les da provisionTenant: un slug cambiado deja el id) y las
 * solicitudes de registro vigentes de otra persona (`exceptEmail` deja reintentar
 * a quien ya la apartó). Lanza si la base falla: un error no significa que esté
 * libre.
 */
export async function isSlugTaken(db: AdminDb, slug: string, exceptEmail?: string): Promise<boolean> {
  const tenantBy = (column: 'slug' | 'id', value: string) => db
    .from('tenants')
    .select(columns('tenants', ['id']))
    .eq(column, value)
    .limit(1)
    .maybeSingle()
  const tenants = await Promise.all([tenantBy('slug', slug), tenantBy('id', `tenant-${slug}`)])
  for (const { error } of tenants) {
    if (error) throw new Error(`isSlugTaken (tenants): ${error.message}`)
  }
  if (tenants.some(({ data }) => data)) return true

  let q = db
    .from('signup_requests')
    .select(columns('signup_requests', ['id']))
    .eq('slug', slug)
    .in('status', ['pending', 'processing'])
    .gt('expires_at', new Date().toISOString())
  if (exceptEmail) q = q.neq('email', exceptEmail)
  const { data: request, error: requestError } = await q.limit(1).maybeSingle()
  if (requestError) throw new Error(`isSlugTaken (signup_requests): ${requestError.message}`)
  return Boolean(request)
}
