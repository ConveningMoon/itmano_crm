import 'server-only'
import type { createAdminClient } from '@/lib/supabase/admin'
import type { AlertCandidate } from '@/lib/ops/alerts'
import { sendTelegramMessage } from '@/lib/services/telegram'
import { columns } from '@/lib/supabase/columns'
import { superAdminChatIds } from '@/lib/services/platform-requests'

// Entrega de alertas de plataforma: upsert deduplicado en `platform_alerts`
// (clave + periodo) y envío por Telegram a los super_admin sólo de las filas
// nuevas. Lo usan el cron diario de operación y la alerta inmediata de crédito.

const APP_URL = process.env.NEXT_PUBLIC_APP_URL ?? 'https://app.itmano.com'

const RETURN_COLUMNS = columns('platform_alerts', ['id', 'severity', 'message'])

type AdminDb = ReturnType<typeof createAdminClient>

export interface DeliverResult {
  new:       number
  delivered: boolean | null
  error?:    string
}

/**
 * Etiqueta del entorno cuando NO es producción, para que una alerta de sandbox,
 * preview o local no se confunda con una de producción. En Vercel manda
 * VERCEL_ENV; sin él (local, scripts) el entorno es local.
 */
const SANDBOX_REF = 'xpaixcowvyksgluazwzn'

export function envPrefix(env: NodeJS.ProcessEnv = process.env): string {
  // Un despliegue apuntando al proyecto sandbox de Supabase no es producción.
  if ((env.NEXT_PUBLIC_SUPABASE_URL ?? '').includes(SANDBOX_REF)) return '[sandbox] '
  const v = env.VERCEL_ENV
  if (v === 'production') return ''
  if (v === 'preview') return '[preview] '
  return '[local] '
}

function esc(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
}

export function alertsTelegramText(alerts: Pick<AlertCandidate, 'severity' | 'message'>[]): string {
  const critical = alerts.filter(a => a.severity === 'critical')
  const warn = alerts.filter(a => a.severity === 'warn')
  const lines = ['<b>Operación ITMANO</b>']
  if (critical.length) lines.push('', '<b>Urgente</b>', ...critical.map(a => `• ${esc(a.message)}`))
  if (warn.length) lines.push('', '<b>Atención</b>', ...warn.map(a => `• ${esc(a.message)}`))
  lines.push('', `${APP_URL}/admin/operacion`)
  return lines.join('\n')
}

function errorMessage(err: unknown): string {
  if (err && typeof err === 'object' && 'message' in err) return String((err as { message: unknown }).message)
  return String(err)
}

export async function deliverPlatformAlerts(db: AdminDb, candidates: AlertCandidate[]): Promise<DeliverResult> {
  if (candidates.length === 0) return { new: 0, delivered: null }
  try {
    const { data: inserted, error } = await db
      .from('platform_alerts')
      .upsert(
        candidates.map(c => ({ alert_key: c.key, period: c.period, severity: c.severity, message: `${envPrefix()}${c.message}` })),
        { onConflict: 'alert_key,period', ignoreDuplicates: true },
      )
      .select(RETURN_COLUMNS)
    if (error) throw error
    const fresh = (inserted ?? []) as unknown as { id: string; severity: 'warn' | 'critical'; message: string }[]
    if (fresh.length === 0) return { new: 0, delivered: null }

    const chatIds = await superAdminChatIds(db)
    if (chatIds.length === 0) {
      return { new: fresh.length, delivered: false, error: 'ningún super_admin tiene telegram_chat_id' }
    }
    const text = alertsTelegramText(fresh)
    const results = await Promise.all(chatIds.map(id => sendTelegramMessage(id, text)))
    const delivered = results.some(r => r.ok)
    if (delivered) {
      await db.from('platform_alerts').update({ delivered: true }).in('id', fresh.map(f => f.id))
    }
    return { new: fresh.length, delivered }
  } catch (err) {
    return { new: 0, delivered: null, error: errorMessage(err) }
  }
}
