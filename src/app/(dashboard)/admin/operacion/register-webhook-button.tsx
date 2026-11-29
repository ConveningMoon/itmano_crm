'use client'

import { useState, useTransition } from 'react'
import { AlertCircle, Check } from 'lucide-react'
import { registerTelegramWebhook } from './actions'

// Botón de "Registrar webhook". Si la guarda no lo permite llega deshabilitado
// y con el motivo a la vista; el servidor vuelve a aplicar la guarda.
export function RegisterWebhookButton({ allowed, reason }: { allowed: boolean; reason: string | null }) {
  const [pending, start] = useTransition()
  const [error, setError] = useState<string | null>(null)
  const [ok, setOk] = useState(false)

  function register() {
    setError(null); setOk(false)
    start(async () => {
      const res = await registerTelegramWebhook()
      if (!res.ok) { setError(res.error); return }
      setOk(true)
    })
  }

  return (
    <div className="settings-stack settings-stack-tight">
      <div className="settings-inline">
        <button type="button" className="btn btn-primary btn-sm" onClick={register} disabled={!allowed || pending}>
          {pending ? 'Registrando…' : 'Registrar webhook'}
        </button>
        {ok && <span className="settings-success" role="status"><Check size={13} aria-hidden="true" /> Webhook registrado</span>}
      </div>
      {!allowed && reason && <p className="settings-note">{reason}</p>}
      {error && <p className="settings-alert" role="alert"><AlertCircle size={13} aria-hidden="true" /> {error}</p>}
    </div>
  )
}
