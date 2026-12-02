import { SIGNUP_LIST_LIMIT, SIGNUP_WINDOW_DAYS, type SignupItem, type SignupSummary } from '@/lib/data/signups'
import { DataScope, DataHead, DataBlock, type DataColumn } from '@/components/ui/data-table'
import { FechaLocal } from '@/components/ui/local-date'

// Registros recientes (spec fase 8, §4): cuántas solicitudes de alta se
// confirmaron, cuántas esperan y cuántas fallaron en los últimos 30 días, y las
// que siguen abiertas. Muestra correos de gente que aún no es cliente: la página
// sólo la monta para super_admin. Va en su propio <Suspense>, como los huérfanos.

const FECHA_HORA: Intl.DateTimeFormatOptions = { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }

const COLUMNS: DataColumn[] = [
  { label: 'Negocio' },
  { label: 'Estado' },
  { label: 'Solicitada', right: true, hideSm: true },
]
const COLS = 'minmax(200px, 3fr) minmax(120px, 1.2fr) minmax(110px, 1fr)'
const COLS_SM = 'minmax(160px, 3fr) minmax(110px, 1.2fr)'

const STATUS_LABELS: Record<string, string> = {
  pending:    'Pendiente',
  processing: 'Procesando',
  failed:     'Fallida',
}

function statusLabel(item: SignupItem): string {
  const base = item.reason ?? STATUS_LABELS[item.status] ?? item.status
  return item.expired ? `${base} · caducada` : base
}

export async function SignupsSection({ summary }: { summary: Promise<SignupSummary> }) {
  let data: SignupSummary
  try {
    data = await summary
  } catch (err) {
    return <div className="empty-card">No se pudieron leer los registros: {err instanceof Error ? err.message : String(err)}</div>
  }
  return <SignupsView summary={data} />
}

/** Sin datos propios: la usa la sección y los tests de render. */
export function SignupsView({ summary }: { summary: SignupSummary }) {
  return (
    <div className="settings-stack">
      <dl className="ops-facts">
        <dt>Confirmados</dt><dd>{summary.consumed}</dd>
        <dt>Pendientes</dt><dd>{summary.pending}</dd>
        <dt>Fallidos</dt><dd>{summary.failed}</dd>
      </dl>

      {summary.open.length === 0 ? (
        <div className="empty-card">Sin solicitudes abiertas en los últimos {SIGNUP_WINDOW_DAYS} días.</div>
      ) : (
        <DataScope cols={COLS} colsSm={COLS_SM}>
          <DataHead columns={COLUMNS} />
          <DataBlock>
            {summary.open.map(s => (
              <div key={`${s.email}/${s.createdAt}`} className="dt-grid dt-row">
                <div className="dt-cell-main">
                  <span className="dt-title" title={s.businessName}>{s.businessName}</span>
                  <div className="dt-meta"><span>{s.email}</span></div>
                </div>
                <span>{statusLabel(s)}</span>
                <span className="dt-r dt-hide-sm"><FechaLocal fecha={s.createdAt} opciones={FECHA_HORA} /></span>
              </div>
            ))}
          </DataBlock>
        </DataScope>
      )}
      {summary.open.length >= SIGNUP_LIST_LIMIT && (
        <p className="settings-note">Se muestran las {SIGNUP_LIST_LIMIT} más recientes.</p>
      )}
      <p className="settings-note">
        Los pendientes no incluyen intentos con un correo que ya tenía cuenta; esos aparecen en la
        lista como «Ya tenía cuenta». Las solicitudes sin confirmar se borran a los {SIGNUP_WINDOW_DAYS} días.
      </p>
    </div>
  )
}
