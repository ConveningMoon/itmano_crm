'use client'

import { useEffect, useState, useTransition } from 'react'
import { AlertCircle, Check } from 'lucide-react'
import type { TelegramStatus } from '@/lib/data/telegram'
import {
  MUTABLE_TELEGRAM_GROUPS, TELEGRAM_GROUP_LABELS, type MutableTelegramGroup,
} from '@/lib/notifications/telegram-groups'
import { SettingsCard, SettingsRow } from '@/components/ui/settings-row'
import { Switch } from '@/components/ui/switch'
import { FechaLocal } from '@/components/ui/local-date'
import {
  createTelegramLink, disconnectTelegram, getTelegramStatus, sendTelegramTest, updateTelegramPreferences,
} from './telegram-actions'

// Conexión personal de Telegram (spec fase 7, §6). Autocontenida: sólo recibe
// el estado inicial, así sirve igual en Configuración y en /admin/operacion
// (super_admin sin tenant seleccionado). Todo lo que cambia después vive en el
// estado local y se actualiza con lo que devuelven las acciones.

const TICK_MS = 1_000
const POLL_MS = 2_000
const FECHA = { day: 'numeric', month: 'long', year: 'numeric' } as const

interface PendingLink { url: string; expiresAt: string }

function cuentaAtras(ms: number): string {
  const s = Math.max(0, Math.ceil(ms / 1000))
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
}

export function TelegramSection({ initialStatus }: { initialStatus: TelegramStatus }) {
  const [status, setStatus]           = useState(initialStatus)
  const [link, setLink]               = useState<PendingLink | null>(null)
  const [remainingMs, setRemainingMs] = useState(0)
  const [error, setError]             = useState<string | null>(null)
  const [notice, setNotice]           = useState<string | null>(null)
  const [linkPending, startLink]             = useTransition()
  const [testPending, startTest]             = useTransition()
  const [disconnectPending, startDisconnect] = useTransition()

  const expired = link !== null && remainingMs <= 0

  // Una sola cadena de timeouts por enlace: cuenta atrás cada segundo y polling
  // cada 2 s. Con la pestaña oculta no corre nada; al volver a ser visible se
  // reanuda y recalcula desde la hora real. Se corta al conectar, al vencer, al
  // generar otro enlace o al desmontar.
  useEffect(() => {
    if (!link) return
    const expiresMs = Date.parse(link.expiresAt)
    let timer: ReturnType<typeof setTimeout> | null = null
    // `stopped`: no hay más ticks. `cancelled`: además se ignora la respuesta
    // de un poll en vuelo (desmontado, enlace nuevo o ya conectado).
    let stopped   = false
    let cancelled = false
    let inFlight  = false
    let lastPoll  = Date.now()

    const stop = () => {
      stopped = true
      if (timer) clearTimeout(timer)
      timer = null
    }

    const poll = () => {
      inFlight = true
      lastPoll = Date.now()
      getTelegramStatus()
        .then(next => {
          if (cancelled || !next.connected) return
          cancelled = true
          stop()
          setStatus(next)
          setLink(null)
          setError(null)
          setNotice('Telegram conectado.')
        })
        // Un fallo puntual no corta la espera: el siguiente tick reintenta.
        .catch(() => {})
        .finally(() => { inFlight = false })
    }

    const tick = () => {
      timer = null
      if (stopped) return
      if (document.visibilityState !== 'visible') return
      const left = expiresMs - Date.now()
      setRemainingMs(left)
      if (left <= 0) {
        // Última comprobación por si confirmó en los últimos segundos.
        if (!inFlight) poll()
        stop()
        return
      }
      if (!inFlight && Date.now() - lastPoll >= POLL_MS) poll()
      timer = setTimeout(tick, TICK_MS)
    }

    const onVisibility = () => {
      if (document.visibilityState === 'visible') {
        if (!timer && !stopped) tick()
      } else if (timer) {
        clearTimeout(timer)
        timer = null
      }
    }

    timer = setTimeout(tick, TICK_MS)
    document.addEventListener('visibilitychange', onVisibility)
    return () => {
      cancelled = true
      stop()
      document.removeEventListener('visibilitychange', onVisibility)
    }
  }, [link])

  function handleConnect() {
    setError(null); setNotice(null)
    startLink(async () => {
      const r = await createTelegramLink()
      if (!r.ok) { setError(r.error); return }
      setRemainingMs(Date.parse(r.expiresAt) - Date.now())
      setLink({ url: r.url, expiresAt: r.expiresAt })
      // Tras un await el navegador puede bloquear la pestaña nueva: por eso el
      // enlace también queda visible en la tarjeta.
      window.open(r.url, '_blank', 'noopener')
    })
  }

  function handleTest() {
    setError(null); setNotice(null)
    startTest(async () => {
      const r = await sendTelegramTest()
      if (r.ok) { setNotice('Aviso enviado. Revisa Telegram.'); return }
      setError(r.error)
      // Si Telegram bloqueó el bot, la acción ya desconectó el perfil.
      const next = await getTelegramStatus().catch(() => null)
      if (next && !next.connected) setStatus(next)
    })
  }

  function handleDisconnect() {
    setError(null); setNotice(null)
    startDisconnect(async () => {
      const r = await disconnectTelegram()
      if (!r.ok) { setError(r.error); return }
      setStatus(s => ({ ...s, connected: false, linkedAt: null }))
      setLink(null)
      setNotice('Telegram desconectado.')
    })
  }

  const isSuper = status.role === 'super_admin'
  const showPreferences = status.configured && status.connected && !isSuper

  return (
    <div className="settings-stack">
      <SettingsCard
        title="Tu conexión"
        action={status.connected
          ? <span className="pill pill-dot" data-tone="green">Conectado</span>
          : <span className="pill" data-tone="mute">Sin conectar</span>}
      >
        <div className="settings-stack settings-stack-tight">
          {!status.configured ? (
            <p className="settings-note">Telegram no está configurado en este entorno.</p>
          ) : (
            <>
              {!status.isProductionEnv && (
                <p className="settings-note">Este entorno usa el bot de pruebas.</p>
              )}
              {isSuper && <p className="settings-note">Aquí recibes las alertas de la plataforma.</p>}
            </>
          )}

          {status.connected ? (
            <>
              <p className="settings-confirm-text">
                {status.linkedAt
                  ? <>Conectado desde <FechaLocal fecha={status.linkedAt} locale="es" opciones={FECHA} />.</>
                  : 'Conectado.'}
              </p>
              <div className="settings-actions">
                {status.configured && (
                  <button type="button" className="btn btn-primary" onClick={handleTest} disabled={testPending}>
                    {testPending ? 'Enviando…' : 'Enviar aviso de prueba'}
                  </button>
                )}
                <button type="button" className="btn btn-ghost" onClick={handleDisconnect} disabled={disconnectPending}>
                  {disconnectPending ? 'Desconectando…' : 'Desconectar'}
                </button>
              </div>
            </>
          ) : status.configured && (
            link === null ? (
              <>
                <p className="settings-confirm-text">Recibe los avisos del CRM en Telegram al momento.</p>
                <div className="settings-actions">
                  <button type="button" className="btn btn-primary" onClick={handleConnect} disabled={linkPending}>
                    {linkPending ? 'Generando enlace…' : 'Conectar Telegram'}
                  </button>
                </div>
              </>
            ) : expired ? (
              <div className="settings-panel">
                <p className="settings-confirm-text">El enlace venció.</p>
                <div className="settings-actions">
                  <button type="button" className="btn btn-primary" onClick={handleConnect} disabled={linkPending}>
                    {linkPending ? 'Generando enlace…' : 'Generar otro enlace'}
                  </button>
                </div>
              </div>
            ) : (
              <div className="settings-panel">
                <p className="settings-inline settings-inline-tight settings-confirm-text" role="status">
                  <span aria-hidden className="loading-spinner" />
                  Esperando confirmación en Telegram…
                </p>
                <p className="settings-note">
                  Si no se abrió,{' '}
                  <a className="settings-link-gold" href={link.url} target="_blank" rel="noopener noreferrer">
                    abre el enlace en Telegram
                  </a>{' '}
                  y pulsa Iniciar. Vence en {cuentaAtras(remainingMs)}.
                </p>
                <div>
                  <button type="button" className="settings-link-btn" onClick={handleConnect} disabled={linkPending}>
                    {linkPending ? 'Generando enlace…' : 'Generar otro enlace'}
                  </button>
                </div>
              </div>
            )
          )}

          {error && (
            <p className="settings-alert" role="alert">
              <AlertCircle size={13} aria-hidden="true" /> {error}
            </p>
          )}
          {notice && !error && (
            <span className="settings-success" role="status">
              <Check size={13} aria-hidden="true" /> {notice}
            </span>
          )}
        </div>
      </SettingsCard>

      {showPreferences && (
        <TelegramPreferences
          status={status}
          onChange={next => setStatus(s => ({ ...s, ...next }))}
        />
      )}
    </div>
  )
}

// ─── Preferencias: grupos silenciados y alcance (sólo owner) ──────────────────

type Preferences = Pick<TelegramStatus, 'muted' | 'scope'>

function TelegramPreferences({
  status, onChange,
}: {
  status: TelegramStatus
  onChange: (next: Preferences) => void
}) {
  const [pending, startTransition] = useTransition()
  const [error, setError] = useState<string | null>(null)
  const isOwner = status.role === 'agent_owner'

  // Guarda al cambiar: se aplica al momento y se revierte si la acción falla.
  function save(next: Preferences) {
    const prev: Preferences = { muted: status.muted, scope: status.scope }
    setError(null)
    onChange(next)
    startTransition(async () => {
      const r = await updateTelegramPreferences(isOwner ? next : { muted: next.muted })
      if (!r.ok) { onChange(prev); setError(r.error) }
    })
  }

  function toggleGroup(group: MutableTelegramGroup, on: boolean) {
    const muted = on ? status.muted.filter(g => g !== group) : [...status.muted, group]
    save({ muted, scope: status.scope })
  }

  return (
    <SettingsCard title="Qué avisos recibes" hint="Los avisos de cuenta y facturación siempre llegan.">
      <div>
        {MUTABLE_TELEGRAM_GROUPS.map(group => (
          <SettingsRow key={group} label={TELEGRAM_GROUP_LABELS[group]}>
            <Switch
              checked={!status.muted.includes(group)}
              onChange={on => toggleGroup(group, on)}
              disabled={pending}
              aria-label={TELEGRAM_GROUP_LABELS[group]}
            />
          </SettingsRow>
        ))}
        <SettingsRow label={TELEGRAM_GROUP_LABELS.account}>
          <div className="settings-inline">
            <Switch checked onChange={() => {}} disabled aria-label={TELEGRAM_GROUP_LABELS.account} />
            <span className="settings-note">Siempre se envía.</span>
          </div>
        </SettingsRow>
        {isOwner && (
          <SettingsRow label="Leads de">
            <div className="settings-actions" role="radiogroup" aria-label="Leads de los que recibes avisos">
              {([['team', 'Todo el equipo'], ['mine', 'Sólo mis leads']] as const).map(([value, label]) => (
                <label key={value} className="settings-option settings-option-radio" data-selected={status.scope === value}>
                  <input
                    type="radio"
                    name="telegram-scope"
                    value={value}
                    checked={status.scope === value}
                    disabled={pending}
                    onChange={() => save({ muted: status.muted, scope: value })}
                  />
                  <span className="settings-option-name">{label}</span>
                </label>
              ))}
            </div>
          </SettingsRow>
        )}
      </div>
      {pending && <p className="settings-note settings-note-gap" role="status">Guardando…</p>}
      {error && (
        <p className="settings-alert settings-alert-gap" role="alert">
          <AlertCircle size={13} aria-hidden="true" /> {error}
        </p>
      )}
    </SettingsCard>
  )
}
