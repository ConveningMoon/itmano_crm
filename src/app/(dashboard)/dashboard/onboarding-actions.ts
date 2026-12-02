'use server'

import { revalidatePath } from 'next/cache'
import { getCurrentTenantContext } from '@/lib/auth/tenant-context'
import { stampOnboardingDismissed } from '@/lib/data/onboarding'

/**
 * Oculta "Configura tu cuenta" para el tenant de la sesión. Sólo el owner: es el
 * único que ve la tarjeta, y un super_admin que actúa en un tenant no debe
 * cerrarla por él. No mira el estado de la suscripción: ocultar un aviso tiene
 * que funcionar también con la prueba vencida.
 */
export async function dismissOnboarding(): Promise<{ ok: true } | { ok: false; error: string }> {
  const ctx = await getCurrentTenantContext()
  if (ctx.role !== 'agent_owner' || !ctx.tenant_id) {
    return { ok: false, error: 'Sólo el propietario de la cuenta puede ocultar esta tarjeta.' }
  }

  if (await stampOnboardingDismissed(ctx.tenant_id) !== null) {
    return { ok: false, error: 'No se pudo ocultar la tarjeta. Inténtalo de nuevo.' }
  }

  revalidatePath('/dashboard')
  return { ok: true }
}
