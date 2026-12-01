// Tope de fotos de galería por propiedad según el plan. Puro y client-safe: lo
// usan la Server Action (que es la que decide) y el formulario (que sólo
// explica y evita subir de más).
//
// Reglas (spec fase 4, sección 5):
// - El número vive en `PLANS[plan].limits.maxPhotosPerProperty`. La prueba es
//   `plan: 'growth'`, así que hereda el de Growth sin caso aparte.
// - Cortesía (`billing_exempt`) y super_admin: sin tope.
// - Cuenta sólo `gallery` (ni portada, ni planos, ni PDF).
// - Lo que ya supere el tope se conserva: el permitido es máx(tope, guardado).
//   Sólo se bloquea añadir por encima de eso.
// - El techo técnico (`GALLERY_HARD_MAX`, el `.max(60)` del Zod) aplica siempre.

import { PLANS } from '@/lib/plans'
import type { SubscriptionPlan } from '@/lib/subscriptions'

/** Techo técnico de la galería, igual al `.max(60)` del esquema de la action. */
export const GALLERY_HARD_MAX = 60

export interface PhotoLimitInput {
  plan: SubscriptionPlan
  billingExempt: boolean
  isSuperAdmin: boolean
}

/** Fotos de galería que el plan permite por propiedad; null = sin tope del plan. */
export function maxPhotosPerProperty({ plan, billingExempt, isSuperAdmin }: PhotoLimitInput): number | null {
  if (isSuperAdmin || billingExempt) return null
  return PLANS[plan]?.limits.maxPhotosPerProperty ?? null
}

/**
 * Fotos que la propiedad puede tener tras guardar: el tope del plan, o lo que
 * ya tenía guardado si era más (no se le quita nada a quien ya lo superaba).
 */
export function allowedGalleryCount(limit: number | null, savedCount: number): number | null {
  return limit === null ? null : Math.max(limit, savedCount)
}

/** Máximo efectivo en el formulario: el permitido, nunca por encima del techo técnico. */
export function effectiveGalleryMax(limit: number | null, savedCount: number): number {
  const allowed = allowedGalleryCount(limit, savedCount)
  return allowed === null ? GALLERY_HARD_MAX : Math.min(GALLERY_HARD_MAX, allowed)
}

/** Mensaje de error de la action y aviso del formulario. */
export function photoLimitMessage(limit: number): string {
  return `Tu plan permite ${limit} fotos por propiedad.`
}

/** true si algún plan permite más fotos que `limit` (decide si ofrecer cambiar de plan). */
export function canRaisePhotoLimit(limit: number | null): boolean {
  if (limit === null) return false
  return Object.values(PLANS).some((p) => {
    const cap = p.limits.maxPhotosPerProperty
    return cap === null || cap > limit
  })
}

/**
 * Recorta una selección de archivos a los huecos que quedan, ANTES de subir:
 * así no se sube a Storage algo que luego no se podría guardar.
 */
export function trimSelection<T>(files: readonly T[], remaining: number): { kept: T[]; dropped: number } {
  const room = Math.max(0, Math.floor(remaining))
  const kept = files.slice(0, room)
  return { kept, dropped: files.length - kept.length }
}
