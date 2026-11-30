'use client'

import { useState, useSyncExternalStore, useTransition } from 'react'
import { AlertCircle, Check } from 'lucide-react'
import { ModalShell } from '@/components/motion/modal-shell'
import { formatMb } from '@/lib/uploads/media-upload'
import { deleteStorageOrphans } from './actions'

// Botón "Borrar N huérfanos (X MB)" con confirmación. El servidor vuelve a
// comprobar el rol y recalcula qué sigue huérfano antes de borrar nada.

export function DeleteOrphansButton({ count, sizeLabel }: { count: number; sizeLabel: string }) {
  const [pending, start] = useTransition()
  const [confirming, setConfirming] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [result, setResult] = useState<string | null>(null)

  function run() {
    setError(null); setResult(null)
    start(async () => {
      const res = await deleteStorageOrphans()
      setConfirming(false)
      if (!res.ok) { setError(res.error); return }
      const parts = [`${res.deleted} ${res.deleted === 1 ? 'archivo borrado' : 'archivos borrados'} (${formatMb(res.bytes)})`]
      if (res.skipped > 0) parts.push(`${res.skipped} ya no ${res.skipped === 1 ? 'era huérfano' : 'eran huérfanos'} y se ${res.skipped === 1 ? 'conservó' : 'conservaron'}`)
      if (res.failed > 0) parts.push(`${res.failed} no se ${res.failed === 1 ? 'pudo' : 'pudieron'} borrar`)
      setResult(parts.join(' · '))
    })
  }

  const label = `Borrar ${count} ${count === 1 ? 'huérfano' : 'huérfanos'} (${sizeLabel})`

  return (
    <div className="settings-stack settings-stack-tight">
      <div className="settings-inline">
        <button type="button" className="btn btn-danger btn-sm" onClick={() => setConfirming(true)} disabled={count === 0 || pending}>
          {pending && <span className="loading-spinner" aria-hidden="true" />}
          {pending ? 'Borrando…' : label}
        </button>
        {result && <span className="settings-success" role="status"><Check size={13} aria-hidden="true" /> {result}</span>}
      </div>
      {error && <p className="settings-alert" role="alert"><AlertCircle size={13} aria-hidden="true" /> {error}</p>}

      <ModalShell open={confirming} onClose={() => { if (!pending) setConfirming(false) }} maxWidth={440}>
        <div className="settings-modal">
          <h2 className="settings-modal-title">Borrar archivos huérfanos</h2>
          <p className="settings-confirm-text">
            Se borrarán de Storage hasta <strong>{count} {count === 1 ? 'archivo' : 'archivos'} ({sizeLabel})</strong>.
            Antes de borrar se vuelve a comprobar cada uno: lo que haya vuelto a usarse
            se conserva. El borrado no se puede deshacer; una web externa o un correo
            ya enviado que use alguno de estos archivos dejará de mostrarlo.
          </p>
          <div className="settings-modal-actions">
            <button type="button" onClick={() => setConfirming(false)} className="btn btn-ghost" disabled={pending}>Cancelar</button>
            <button type="button" onClick={run} disabled={pending} className="btn btn-danger">
              {pending && <span className="loading-spinner" aria-hidden="true" />}
              {pending ? 'Borrando…' : label}
            </button>
          </div>
        </div>
      </ModalShell>
    </div>
  )
}

// La hora actual como store externo, redondeada a la hora: instantánea estable
// entre lecturas y sin hora en el servidor (null), como TiempoRelativo.
function suscribirHora(avisar: () => void) {
  const id = setInterval(avisar, 3_600_000)
  return () => clearInterval(id)
}
const horaActual = () => Math.floor(Date.now() / 3_600_000) * 3_600_000
const sinHora = () => null

/**
 * "hace N días" desde la subida. Depende de la hora actual: hasta hidratar se
 * pinta la fecha en UTC (igual en servidor y cliente) y luego los días.
 */
export function DiasDesde({ fecha }: { fecha: string }) {
  const ahora = useSyncExternalStore(suscribirHora, horaActual, sinHora)
  if (ahora === null) {
    return <>{new Intl.DateTimeFormat('es-ES', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }).format(new Date(fecha))}</>
  }
  const dias = Math.max(0, Math.floor((ahora - new Date(fecha).getTime()) / 86_400_000))
  return <>{dias === 1 ? 'hace 1 día' : `hace ${dias} días`}</>
}
