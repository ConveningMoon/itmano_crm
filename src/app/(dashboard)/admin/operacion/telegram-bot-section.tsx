import { getBotUsername, getTelegramWebhookInfo } from '@/lib/services/telegram'
import { getTelegramStatusFor } from '@/lib/data/telegram'
import { SettingsCard, SettingsRow } from '@/components/ui/settings-row'
import { FechaLocal } from '@/components/ui/local-date'
import { TelegramSection } from '../../settings/telegram-section'
import { RegisterWebhookButton } from './register-webhook-button'

// Bot de Telegram de la plataforma (spec fase 7, §7): estado del bot y del
// webhook, registro guardado y la conexión personal del super_admin. Lee en
// paralelo; la guarda se calcula aquí y al cliente sólo baja { allowed, reason }.

const FECHA_HORA = { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' } as const

interface Guard { allowed: boolean; reason: string | null; url: string | null }

export async function TelegramBotSection({ userId, role, guard }: {
  userId: string
  role: 'super_admin'
  guard: Guard
}) {
  const [username, info, status] = await Promise.all([
    getBotUsername(),
    getTelegramWebhookInfo(),
    getTelegramStatusFor(userId, role),
  ])

  const registered = info.ok ? info.url : ''
  const match = guard.allowed && registered
    ? (registered === guard.url ? 'coincide' : 'no coincide')
    : null

  return (
    <div className="settings-stack">
      <SettingsCard title="Bot de Telegram" action={<RegisterWebhookButton allowed={guard.allowed} reason={guard.reason} />}>
        <SettingsRow label="Bot">
          <span>{username ? `@${username}` : 'No disponible (revisa TELEGRAM_BOT_TOKEN)'}</span>
        </SettingsRow>
        <SettingsRow label="Entorno">
          <span>{process.env.VERCEL_ENV ?? 'local'}</span>
        </SettingsRow>
        {info.ok ? (
          <>
            <SettingsRow label="URL registrada">
              <span>
                {registered || 'Sin webhook registrado'}
                {match && <> · {match === 'coincide' ? 'URL registrada coincide' : 'URL registrada no coincide'} con la esperada</>}
              </span>
            </SettingsRow>
            <SettingsRow label="Updates pendientes">
              <span>{info.pendingUpdateCount}</span>
            </SettingsRow>
            <SettingsRow label="Último error">
              <span>
                {info.lastErrorMessage
                  ? <>{info.lastErrorMessage}{info.lastErrorDate && <> (<FechaLocal fecha={info.lastErrorDate} opciones={FECHA_HORA} />)</>}</>
                  : 'Ninguno'}
              </span>
            </SettingsRow>
          </>
        ) : (
          <SettingsRow label="Webhook">
            <span>No se pudo leer: {info.error}</span>
          </SettingsRow>
        )}
      </SettingsCard>

      <TelegramSection initialStatus={status} />
    </div>
  )
}
