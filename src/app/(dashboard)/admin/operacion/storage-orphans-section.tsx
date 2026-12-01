import { ExternalLink } from 'lucide-react'
import { ORPHAN_LIST_LIMIT, type StorageOrphansSummary } from '@/lib/data/storage-orphans'
import { SettingsCard } from '@/components/ui/settings-row'
import { DataScope, DataHead, DataBlock, type DataColumn } from '@/components/ui/data-table'
import { FechaLocal } from '@/components/ui/local-date'
import { formatMb } from '@/lib/uploads/media-upload'
import { DeleteOrphansButton, DiasDesde } from './delete-orphans-button'

// Archivos huérfanos de Storage (spec fase 4, §4): la última detección del cron
// diario y el borrado manual revisado. Va en su propio <Suspense>: la lectura
// de storage_orphans no frena el resto del panel. La página lanza la lectura
// en cuanto comprueba el rol y pasa la promesa, así no espera a las demás.

const FECHA_HORA: Intl.DateTimeFormatOptions = { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }

const COLUMNS: DataColumn[] = [
  { label: 'Archivo' },
  { label: 'Tamaño', right: true },
  { label: 'Antigüedad', right: true, hideSm: true },
  { label: '', right: true },
]
const COLS = 'minmax(200px, 3fr) minmax(70px, 1fr) minmax(90px, 1fr) 56px'
const COLS_SM = 'minmax(160px, 3fr) minmax(64px, 1fr) 56px'

export async function StorageOrphansSection({ summary }: { summary: Promise<StorageOrphansSummary> }) {
  let data: StorageOrphansSummary
  try {
    data = await summary
  } catch (err) {
    return <div className="empty-card">No se pudo leer la detección de huérfanos: {err instanceof Error ? err.message : String(err)}</div>
  }
  return <StorageOrphansView summary={data} />
}

/** Sin datos propios: la usa la sección y los tests de render. */
export function StorageOrphansView({ summary }: { summary: StorageOrphansSummary }) {
  const hint = (
    <p className="settings-note">
      Se detectan cada día: archivos de más de 7 días que nada en la base de datos menciona.
      Una imagen que sólo usa una web externa (por ejemplo, una hecha a mano) o un correo ya
      enviado no se detecta como usada, así que revisa la lista antes de borrar.
    </p>
  )

  if (summary.total === 0) {
    return (
      <div className="settings-stack settings-stack-tight">
        <div className="empty-card">
          Sin huérfanos.
          {summary.detectedAt && <> Última detección: <FechaLocal fecha={summary.detectedAt} opciones={FECHA_HORA} />.</>}
        </div>
        {hint}
      </div>
    )
  }

  const sizeLabel = formatMb(summary.bytes)
  return (
    <div className="settings-stack">
      <SettingsCard
        title={`${summary.total} ${summary.total === 1 ? 'archivo' : 'archivos'} · ${sizeLabel}`}
        action={<DeleteOrphansButton count={summary.total} sizeLabel={sizeLabel} />}
      >
        <dl className="ops-facts">
          {summary.byBucket.map(b => (
            <FactRow key={b.bucket} label={b.bucket}>
              {b.count} · {formatMb(b.bytes)}
            </FactRow>
          ))}
          {summary.detectedAt && (
            <FactRow label="Detectados">
              <FechaLocal fecha={summary.detectedAt} opciones={FECHA_HORA} />
            </FactRow>
          )}
        </dl>
        {hint}
      </SettingsCard>

      <DataScope cols={COLS} colsSm={COLS_SM}>
        <DataHead columns={COLUMNS} />
        <DataBlock>
          {summary.items.map(o => (
            <div key={`${o.bucket}/${o.name}`} className="dt-grid dt-row">
              <div className="dt-cell-main">
                <span className="dt-title" title={o.name}>{o.name}</span>
                <div className="dt-meta"><span>{o.bucket}</span></div>
              </div>
              <span className="dt-r dt-num">{formatMb(o.sizeBytes)}</span>
              <span className="dt-r dt-hide-sm">{o.objectCreatedAt ? <DiasDesde fecha={o.objectCreatedAt} /> : '—'}</span>
              <span className="dt-r">
                <a
                  href={o.publicUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="settings-inline"
                  aria-label={`Ver ${o.name} en una pestaña nueva`}
                >
                  Ver <ExternalLink size={12} aria-hidden="true" />
                </a>
              </span>
            </div>
          ))}
        </DataBlock>
      </DataScope>
      {summary.total > summary.items.length && (
        <p className="settings-note">
          Se muestran los {ORPHAN_LIST_LIMIT} más pesados de {summary.total}. El botón borra todos los detectados.
        </p>
      )}
    </div>
  )
}

function FactRow({ label, children }: { label: string; children: React.ReactNode }) {
  return <><dt>{label}</dt><dd>{children}</dd></>
}
