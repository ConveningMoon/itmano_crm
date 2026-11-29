import 'server-only'
import { NextRequest } from 'next/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { sendTelegramMessage } from '@/lib/services/telegram'
import { clearTelegramChat, type AdminDb } from '@/lib/services/telegram-link'
import { selectTelegramRecipients, type RecipientProfile } from '@/lib/notifications/telegram-recipients'
import { columns } from '@/lib/supabase/columns'

const APP_URL = process.env.NEXT_PUBLIC_APP_URL ?? 'https://app.itmano.com'

// ── Message formatting ────────────────────────────────────────────────────────

function buildMessage(
  type: string,
  firstName: string,
  lastName: string,
  leadId: string,
  opts: { score?: number | null; channelName?: string; question?: string; message?: string }
): string {
  const name = `${firstName} ${lastName}`.trim() || 'Lead'
  const url  = `${APP_URL}/leads/${leadId}`
  const body = opts.message?.trim() || ''

  // Lead-linked notifications (have a live lead → include a "Ver lead" link)
  if (type === 'hot_lead') {
    const score       = opts.score ?? '?'
    const channelLine = opts.channelName ? `\nFuente: ${opts.channelName}` : ''
    return `🔥 <b>Lead caliente</b>\n${name} alcanzó score ${score}/100${channelLine}\n<a href="${url}">Ver lead</a>`
  }

  if (type === 'contact_form_question') {
    const excerpt = opts.question?.trim() || 'Sin mensaje adicional'
    return `📬 <b>Nuevo contacto con pregunta</b>\n${name}\n"${excerpt}"\n<a href="${url}">Ver lead</a>`
  }

  if (type === 'contact_us') {
    // message already reads "Nueva pregunta de <nombre>: <texto>"
    return `📬 <b>Contact Us</b>\n${body || name}\n<a href="${url}">Ver lead</a>`
  }

  if (type === 'email_replied') {
    return `💬 <b>Email respondido</b>\n${name}\n${body || 'Sin contenido'}\n<a href="${url}">Ver lead</a>`
  }

  // Self-contained notifications (no live lead → message body carries everything)
  if (type === 'lead_deleted') {
    return `🗑️ <b>Lead eliminado</b>\n${body || name}`
  }
  if (type === 'event_added') {
    return `📅 <b>Nuevo evento</b>\n${body}`
  }
  if (type === 'event_deleted') {
    return `🗑️ <b>Evento archivado</b>\n${body}`
  }
  if (type === 'lm_added') {
    return `📄 <b>Nuevo lead magnet</b>\n${body}`
  }
  if (type === 'lm_deleted') {
    return `🗑️ <b>Lead magnet archivado</b>\n${body}`
  }

  return `📋 <b>Nueva notificación</b>\n${body || name}`
}

// ── Recipient resolution ──────────────────────────────────────────────────────
// Lee el perfil del agente asignado, todos los owners del tenant y los
// `agents.id` de esos owners, y delega la decisión (grupos silenciados, alcance,
// dedupe) en `selectTelegramRecipients`.

const PROFILE_COLUMNS = columns('user_profiles', ['id', 'telegram_chat_id', 'telegram_muted', 'telegram_scope'])

type ProfileRow = {
  id: string
  telegram_chat_id: string | null
  telegram_muted: string[] | null
  telegram_scope: string | null
}

function toRecipient(row: ProfileRow, ownAgentId: string | null): RecipientProfile {
  return {
    userId:     row.id,
    chatId:     row.telegram_chat_id,
    muted:      row.telegram_muted ?? [],
    scope:      row.telegram_scope === 'mine' ? 'mine' : 'team',
    ownAgentId,
  }
}

// Un fallo de lectura se registra pero no cambia el reparto: ese destinatario
// queda fuera y, si no queda ninguno, la notificación se marca como hoy.
type RecipientQuery = 'agent' | 'agent_profile' | 'owners' | 'owner_agents'

function logReadFailure(query: RecipientQuery, error: { message: string } | null): void {
  if (!error) return
  console.error(JSON.stringify({
    service: 'notifications-dispatch', path: 'recipients_read_failed', query, error: error.message,
  }))
}

async function resolveChatIds(
  db: AdminDb,
  tenantId: string,
  agentId: string | null,
  type: string,
): Promise<string[]> {
  const [agentUser, owners] = await Promise.all([
    resolveAgentUser(db, agentId),
    resolveOwners(db, tenantId),
  ])
  return selectTelegramRecipients({ type, agentId, agentUser, owners })
}

async function resolveAgentUser(db: AdminDb, agentId: string | null): Promise<RecipientProfile | null> {
  if (!agentId) return null
  const { data: agentRow, error: agentError } = await db
    .from('agents')
    .select(columns('agents', ['user_id']))
    .eq('id', agentId)
    .maybeSingle()
  logReadFailure('agent', agentError)
  const userId = (agentRow as { user_id: string | null } | null)?.user_id
  if (!userId) return null
  const { data: profile, error: profileError } = await db
    .from('user_profiles')
    .select(PROFILE_COLUMNS)
    .eq('id', userId)
    .maybeSingle()
  logReadFailure('agent_profile', profileError)
  return profile ? toRecipient(profile as unknown as ProfileRow, agentId) : null
}

async function resolveOwners(db: AdminDb, tenantId: string): Promise<RecipientProfile[]> {
  const { data: ownerRows, error: ownersError } = await db
    .from('user_profiles')
    .select(PROFILE_COLUMNS)
    .eq('tenant_id', tenantId)
    .eq('role', 'agent_owner')
  logReadFailure('owners', ownersError)
  const owners = (ownerRows ?? []) as unknown as ProfileRow[]
  if (owners.length === 0) return []

  const { data: agentRows, error: ownerAgentsError } = await db
    .from('agents')
    .select(columns('agents', ['id', 'user_id']))
    .eq('tenant_id', tenantId)
    .in('user_id', owners.map(o => o.id))
  logReadFailure('owner_agents', ownerAgentsError)
  const agentByUser = new Map<string, string>()
  for (const a of (agentRows ?? []) as unknown as { id: string; user_id: string | null }[]) {
    if (a.user_id) agentByUser.set(a.user_id, a.id)
  }
  return owners.map(o => toRecipient(o, agentByUser.get(o.id) ?? null))
}

// ── Handler ───────────────────────────────────────────────────────────────────
// Called by the pg_net webhook trigger (notify_telegram_on_insert) after every
// notifications INSERT. Always returns 200 so the pg_net queue stays clean.

export async function POST(request: NextRequest) {
  // Verify webhook secret — trim guards against copy-paste whitespace in env/Vault
  const secret = process.env.NOTIFICATIONS_WEBHOOK_SECRET?.trim()
  if (!secret) {
    console.error(JSON.stringify({ service: 'notifications-dispatch', path: 'no_secret' }))
    return new Response(null, { status: 200 })
  }
  const received = request.headers.get('authorization')?.trim()
  const expected = `Bearer ${secret}`
  if (received !== expected) {
    // Sin longitudes en el log: la del secreto esperado ayuda a adivinarlo.
    console.warn(JSON.stringify({ service: 'notifications-dispatch', path: 'secret_mismatch' }))
    return new Response(null, { status: 200 })
  }

  // Parse body
  let notificationId: string
  try {
    const body = await request.json()
    if (typeof body.notification_id !== 'string' || !body.notification_id) throw new Error()
    notificationId = body.notification_id
  } catch {
    console.warn(JSON.stringify({ service: 'notifications-dispatch', path: 'invalid_body' }))
    return new Response(null, { status: 200 })
  }

  const db = createAdminClient()

  // Fetch notification — only process undelivered rows (idempotent); include agent_id
  const { data: notif } = await db
    .from('notifications')
    .select(columns('notifications', ['id', 'type', 'lead_id', 'agent_id', 'message', 'tenant_id', 'telegram_sent']))
    .eq('id', notificationId)
    .eq('telegram_sent', false)
    .maybeSingle()

  if (!notif) {
    console.log(JSON.stringify({ service: 'notifications-dispatch', path: 'not_found_or_sent', notification_id: notificationId }))
    return new Response(null, { status: 200 })
  }

  const n = notif as unknown as {
    id: string; type: string; lead_id: string | null; agent_id: string | null
    message: string | null; tenant_id: string
  }

  // Fetch lead + resolve chat_ids in parallel
  const [leadResult, chatIds] = await Promise.all([
    n.lead_id
      ? db
          .from('leads')
          .select(columns('leads', ['first_name', 'last_name', 'current_score', 'acquisition_channel_id']))
          .eq('id', n.lead_id)
          .maybeSingle()
      : Promise.resolve({ data: null }),
    resolveChatIds(db, n.tenant_id, n.agent_id ?? null, n.type),
  ])

  const lead = (leadResult as { data: unknown }).data as {
    first_name: string | null; last_name: string | null
    current_score: number | null; acquisition_channel_id: string | null
  } | null

  // No chat_ids — mark sent=true to prevent infinite pending state
  if (chatIds.length === 0) {
    console.log(JSON.stringify({
      service:         'notifications-dispatch',
      path:            'no_chat_ids',
      notification_id: n.id,
      tenant_id:       n.tenant_id,
      agent_id:        n.agent_id ?? null,
    }))
    await db
      .from('notifications')
      .update({ telegram_sent: true, telegram_sent_at: new Date().toISOString() })
      .eq('id', n.id)
    return new Response(null, { status: 200 })
  }

  // Resolve channel name for hot_lead (extra query only when needed)
  let channelName = ''
  if (n.type === 'hot_lead' && lead?.acquisition_channel_id) {
    const { data: channel } = await db
      .from('acquisition_channels')
      .select('name')
      .eq('id', lead.acquisition_channel_id)
      .maybeSingle()
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    channelName = (channel as any)?.name ?? ''
  }

  const text = buildMessage(
    n.type,
    lead?.first_name ?? '',
    lead?.last_name  ?? '',
    n.lead_id        ?? n.id,
    {
      score:       lead?.current_score,
      channelName,
      question:    n.message ?? undefined,
      message:     n.message ?? undefined,
    }
  )

  // Send to all recipients; mark sent if at least one delivery succeeded.
  // Partial failure logs the error but doesn't block the other recipient.
  let anySuccess = false
  for (const chatId of chatIds) {
    const result = await sendTelegramMessage(chatId, text)
    if (result.ok) {
      anySuccess = true
      console.log(JSON.stringify({
        service:         'notifications-dispatch',
        path:            'sent',
        notification_id: n.id,
        type:            n.type,
        chat_id_suffix:  chatId.slice(-4),
      }))
    } else {
      console.error(JSON.stringify({
        service:         'notifications-dispatch',
        path:            'telegram_failed',
        notification_id: n.id,
        type:            n.type,
        chat_id_suffix:  chatId.slice(-4),
        error:           result.error,
      }))
      // El usuario bloqueó al bot o borró el chat: se desconecta ese chat.
      if (result.blocked) await clearTelegramChat(db, chatId)
    }
  }

  if (anySuccess) {
    await db
      .from('notifications')
      .update({ telegram_sent: true, telegram_sent_at: new Date().toISOString() })
      .eq('id', n.id)
  }
  // If all sends failed: leave telegram_sent=false for future retry sweep (Phase 5)

  return new Response(null, { status: 200 })
}
