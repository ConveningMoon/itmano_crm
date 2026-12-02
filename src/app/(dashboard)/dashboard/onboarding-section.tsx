import { Suspense } from 'react'
import { unstable_rethrow } from 'next/navigation'
import { after } from 'next/server'
import { getCurrentTenantContext } from '@/lib/auth/tenant-context'
import { getOnboardingData, stampOnboardingDismissed } from '@/lib/data/onboarding'
import { getTenantRow } from '@/lib/data/tenants'
import { onboardingSteps, shouldShowOnboarding, ONBOARDING_STEP_COUNT } from '@/lib/onboarding/steps'
import { Skeleton } from '@/components/ui/skeleton'
import { OnboardingCard } from './onboarding-card'

// "Configura tu cuenta" (spec fase 8, §7). Sin `use cache`: lee la sesión y
// cambia con cada cosa que el owner configura.
//
// Un fallo aquí nunca tumba el dashboard: se registra y no se pinta nada.

function logFailure(step: string, tenantId: string, err: unknown) {
  console.error(JSON.stringify({
    service: 'onboarding', step, tenant_id: tenantId,
    error: err instanceof Error ? err.message : String(err),
  }))
}

/**
 * Decide si hay tarjeta. Sólo el owner (tampoco el super_admin que actúa en su
 * tenant). Las consultas de los pasos sólo se hacen si no está oculta. Para
 * quien ya la ocultó, la carga completa no suma nada (la fila del tenant es la
 * que ya lee el shell) y volver desde otra ruta cuesta una lectura por clave
 * primaria, porque ahí el shell no se vuelve a renderizar.
 */
export async function OnboardingSection() {
  const ctx = await getCurrentTenantContext()
  if (ctx.role !== 'agent_owner' || !ctx.tenant_id) return null

  try {
    const tenant = await getTenantRow(ctx.tenant_id)
    if (!tenant) throw new Error('tenant_row_missing')
    if (tenant.onboarding_dismissed_at) return null
  } catch (err) {
    unstable_rethrow(err)
    logFailure('tenant', ctx.tenant_id, err)
    return null
  }

  return (
    <Suspense fallback={<OnboardingSkeleton />}>
      <OnboardingSteps tenantId={ctx.tenant_id} userId={ctx.user_id} />
    </Suspense>
  )
}

export async function OnboardingSteps({ tenantId, userId }: { tenantId: string; userId: string }) {
  let data
  try {
    data = await getOnboardingData(tenantId, userId)
  } catch (err) {
    unstable_rethrow(err)
    logFailure('steps', tenantId, err)
    return null
  }

  const steps = onboardingSteps(data)
  if (shouldShowOnboarding(data, steps)) return <OnboardingCard steps={steps} />

  // Todo hecho: se oculta para siempre, o cada carga volvería a pagar las
  // consultas y a enseñar el esqueleto para nada. Después de responder y sin
  // revalidar: esta carga ya no pinta la tarjeta.
  if (!data.dismissed) after(() => stampCompleted(tenantId))
  return null
}

async function stampCompleted(tenantId: string) {
  try {
    await stampOnboardingDismissed(tenantId)
  } catch (err) {
    logFailure('complete', tenantId, err)
  }
}

export function OnboardingSkeleton() {
  return (
    <div className="onb-card" aria-hidden>
      <div className="onb-head">
        <div className="onb-heading">
          <Skeleton w="150px" h={16} r={4} />
          <Skeleton w="220px" h={12} r={4} style={{ maxWidth: '100%', marginTop: '8px' }} />
        </div>
        <Skeleton w="72px" h={28} r={8} />
      </div>
      <div className="onb-progress">
        <Skeleton w="84px" h={12} r={4} />
        <Skeleton w="100%" h={6} r={3} />
      </div>
      <div className="onb-list">
        {[...Array(ONBOARDING_STEP_COUNT)].map((_, i) => (
          <div key={i} className="onb-step">
            <Skeleton w="20px" h={20} r={10} style={{ flex: 'none' }} />
            <div className="onb-main">
              <Skeleton w="45%" h={13} r={4} />
              <Skeleton w="85%" h={12} r={4} style={{ marginTop: '7px' }} />
            </div>
          </div>
        ))}
      </div>
    </div>
  )
}
