import { Suspense } from 'react'
import { createAdminClient } from '@/lib/supabase/admin'
import { requireTenantContext } from '@/lib/auth/tenant-context'
import { getProperties } from '@/lib/data/properties'
import { getTenantEntitlements } from '@/lib/subscriptions/entitlements-server'
import { overCapNoticeFor } from '@/lib/subscriptions/over-cap'
import { getPhotoLimit } from '@/lib/subscriptions/photo-limit-server'
import type { PlanBlock } from './plan-block'
import { PropertiesClient } from './properties-client'
import { PropertiesListSkeleton } from './properties-skeleton'
import { freshOnNavigation } from '@/components/layout/fresh-page'
import { PageHeader } from '@/components/ui/page-header'
import { pageMetadata } from '@/lib/routing/page-titles'

export const metadata = pageMetadata('/properties')

// Lo que lee la sesión o la base vive aquí, detrás del Suspense de
// PropertiesPage: la cabecera sale del shell estático.
async function PropertiesContent() {
  const ctx = await requireTenantContext()
  const { tenant_id, role } = ctx
  // Picker de tenant en el modal: solo super_admin SIN selección (hoy
  // inalcanzable aquí por requireTenantContext; actuando como tenant, la action
  // resuelve el tenant desde el contexto).
  const needsTenantPicker = role === 'super_admin' && !tenant_id

  // Derechos del plan en el mismo Promise.all (sin salto serial). La UI solo
  // explica el bloqueo; la Server Action vuelve a validar. El tope de fotos lee
  // la misma suscripción memoizada que los derechos: no suma round-trip.
  const [properties, tenants, entitlements, photoLimit] = await Promise.all([
    getProperties(tenant_id),
    needsTenantPicker
      ? createAdminClient()
          .from('tenants')
          .select('id, name')
          .order('name')
          .then(({ data }) =>
            // eslint-disable-next-line @typescript-eslint/no-explicit-any
            (data ?? []).map((t: any) => ({ id: t.id as string, name: t.name as string }))
          )
      : Promise.resolve<Array<{ id: string; name: string }>>([] ),
    tenant_id ? getTenantEntitlements(tenant_id) : Promise.resolve(null),
    tenant_id ? getPhotoLimit(tenant_id, role === 'super_admin') : Promise.resolve(null),
  ])

  const toBlock = (e: { allowed: boolean; message: string | null; upgradeTo: string | null } | undefined): PlanBlock | null =>
    e && !e.allowed ? { message: e.message ?? 'Tu plan no permite esta operación.', upgradeTo: e.upgradeTo } : null
  // super_admin salta el tope de publicación (la action lo ignora igual).
  const baseBlock = role === 'super_admin' ? null : toBlock(entitlements?.publishProperty)
  // Aviso previo a la despublicación automática (fecha y cuántas): se suma al
  // motivo del bloqueo para que no ocurra sin que el cliente lo haya visto.
  const overCapNotice = role === 'super_admin' || !entitlements ? null : overCapNoticeFor(entitlements.publishProperty)
  const publishBlock = baseBlock && overCapNotice
    ? { ...baseBlock, message: `${baseBlock.message} ${overCapNotice}` }
    : baseBlock
  const aiBlock = toBlock(entitlements?.aiPropertyIntake)

  return (
    <PropertiesClient
      properties={properties}
      tenants={tenants}
      viewerRole={role}
      publishBlock={publishBlock}
      aiBlock={aiBlock}
      photoLimit={photoLimit}
    />
  )
}

function PropertiesPage() {
  return (
    <>
      <PageHeader
        title="Propiedades"
        hint="El inventario de la agencia. Cada propiedad puede tener su página pública y sus open houses; ábrela para editarla, publicarla o programar uno."
      />
      <Suspense fallback={<PropertiesListSkeleton />}>
        <PropertiesContent />
      </Suspense>
    </>
  )
}

export default freshOnNavigation(PropertiesPage)
