import { getCurrentTenantContext } from '@/lib/auth/tenant-context'
import { getTenantStorageUsage, type TenantStorageUsage } from '@/lib/data/storage'
import { SettingsCard } from '@/components/ui/settings-row'
import { Skeleton } from '@/components/ui/skeleton'

// Configuración → Cuenta y acceso → "Tu almacenamiento" (spec fase 4, §6).
// Server Component que lee la sesión y la base: page.tsx lo monta detrás de
// <Suspense> con StorageUsageSkeleton, así que no frena el resto de la pestaña.
// Sin `use cache: private`: es una lectura barata y sólo la ve el owner.
//
// El tenant sale de la sesión (getCurrentTenantContext, con cache()), nunca de
// una prop que pudiera venir del cliente. Sólo owner y super_admin la ven.

export async function StorageUsageSection() {
  const ctx = await getCurrentTenantContext()
  if (ctx.role === 'agent' || !ctx.tenant_id) return null

  const usage = await getTenantStorageUsage(ctx.tenant_id)
  if (!usage) return null
  return <StorageUsageCard usage={usage} />
}

const HINT =
  'Suma las fotos y fichas de tus propiedades, las imágenes de tus newsletters, ' +
  'tu logo, las fotos del equipo, las imágenes de tus páginas y lo que crees en el Estudio. ' +
  'Las fotos se optimizan automáticamente al subirlas. Tu plan no tiene tope de almacenamiento.'

/** Tarjeta pura (sin lecturas): la parte que se prueba con render. */
export function StorageUsageCard({ usage }: { usage: TenantStorageUsage }) {
  return (
    <SettingsCard title="Tu almacenamiento" hint={HINT}>
      <div className="plan-usage-row">
        <div className="plan-usage-head">
          <span className="plan-usage-label">Total</span>
          <span className="plan-usage-detail">
            {formatStorageBytes(usage.totalBytes)} · {formatObjects(usage.totalObjects)}
          </span>
        </div>
      </div>
      {usage.buckets.map(bucket => {
        // Proporción sobre el total del tenant, no sobre un tope (no hay).
        const percent = usage.totalBytes > 0 ? Math.round((bucket.bytes / usage.totalBytes) * 100) : 0
        return (
          <div key={bucket.key} className="plan-usage-row" data-bucket={bucket.key}>
            <div className="plan-usage-head">
              <span className="plan-usage-label">{bucket.label}</span>
              <span className="plan-usage-detail">
                {formatStorageBytes(bucket.bytes)} · {formatObjects(bucket.objects)}
              </span>
            </div>
            {/* Decorativa: la cifra ya está en el texto de la fila. */}
            <div className="plan-usage-bar" aria-hidden="true">
              <span style={{ width: `${percent}%` }} />
            </div>
          </div>
        )
      })}
    </SettingsCard>
  )
}

const MB = 1024 * 1024
const decimal = new Intl.NumberFormat('es-MX', { minimumFractionDigits: 1, maximumFractionDigits: 1 })
const integer = new Intl.NumberFormat('es-MX', { maximumFractionDigits: 0 })

/** MB con un decimal; por debajo de 1 MB, KB enteros. */
export function formatStorageBytes(bytes: number): string {
  if (bytes >= MB) return `${decimal.format(bytes / MB)} MB`
  return `${integer.format(Math.round(bytes / 1024))} KB`
}

function formatObjects(n: number): string {
  return `${integer.format(n)} ${n === 1 ? 'archivo' : 'archivos'}`
}

// Forma real de la tarjeta: fila de total sin barra y cuatro filas con barra.
export function StorageUsageSkeleton() {
  return (
    <div className="settings-card" aria-busy="true">
      <div style={{ marginBottom: '14px' }}>
        <Skeleton w="150px" h={16} r={4} />
      </div>
      <div className="plan-usage-row">
        <div className="plan-usage-head">
          <Skeleton w="60px" h={13} r={3} />
          <Skeleton w="130px" h={12} r={3} />
        </div>
      </div>
      {[0, 1, 2, 3].map(i => (
        <div key={i} className="plan-usage-row">
          <div className="plan-usage-head">
            <Skeleton w="170px" h={13} r={3} />
            <Skeleton w="120px" h={12} r={3} />
          </div>
          <Skeleton w="100%" h={6} r={3} style={{ marginTop: '8px' }} />
        </div>
      ))}
    </div>
  )
}
