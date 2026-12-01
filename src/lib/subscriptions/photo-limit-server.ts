import 'server-only'
import { getSubscriptionRead } from '@/lib/data/subscriptions'
import { maxPhotosPerProperty } from '@/lib/subscriptions/photo-limit'

/**
 * Tope de fotos de galería por propiedad del tenant (null = sin tope del plan).
 * Lee la suscripción con el getter memoizado por request, así que comparte el
 * round-trip con los derechos (`getTenantEntitlements`) de la misma página o
 * acción.
 *
 * Lectura fallida: falla en abierto (null), igual que los derechos por plan —
 * no se bloquea a un tenant de pago por un error; getSubscriptionRead ya dejó
 * el rastro. Sin fila de suscripción: Esencial activo, como el resto.
 */
export async function getPhotoLimit(tenantId: string, isSuperAdmin: boolean): Promise<number | null> {
  if (isSuperAdmin) return null
  const read = await getSubscriptionRead(tenantId)
  if (read.failed) return null
  return maxPhotosPerProperty({
    plan: read.subscription?.plan ?? 'esencial',
    billingExempt: read.subscription?.billingExempt ?? false,
    isSuperAdmin,
  })
}
