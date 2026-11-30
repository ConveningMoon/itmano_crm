import 'server-only'
import {
  clearTelegramChat, consumeLinkToken, hashLinkToken, isLinkTokenFormat, type AdminDb,
} from '@/lib/services/telegram-link'
import { checkKeyedRateLimit } from '@/lib/security/public-rate-limit'
import { columns } from '@/lib/supabase/columns'

// Lógica del webhook del bot (spec fase 7 §4). La ruta responde con el
// `TelegramReply` en el cuerpo HTTP: no llamamos a la API de Telegram.

export type TelegramReply = { method: 'sendMessage'; chat_id: number; text: string }

export const TELEGRAM_COPY = {
  linked: (team: string) => `Listo, recibirás aquí los avisos de ${team}.`,
  linkedPlatform: 'Listo, recibirás aquí las alertas de la plataforma ITMANO.',
  alreadyLinked: 'Tu Telegram ya está conectado.',
  invalidLink: 'Este enlace ya no es válido. Genera uno nuevo en ITMANO → Configuración → Telegram.',
  welcome: 'Hola. Para recibir aquí tus avisos de ITMANO, entra en Configuración → Telegram y pulsa "Conectar Telegram".',
  stopped: 'Listo, dejarás de recibir avisos. Puedes volver a conectar desde Configuración → Telegram.',
  help: 'Comandos: /stop para dejar de recibir avisos. Para conectar, usa el enlace de ITMANO → Configuración → Telegram.',
} as const

interface PrivateChat { id: number }

function privateChat(v: unknown): PrivateChat | null {
  if (!v || typeof v !== 'object') return null
  const c = v as { id?: unknown; type?: unknown }
  return c.type === 'private' && typeof c.id === 'number' ? { id: c.id } : null
}

function reply(chatId: number, text: string): TelegramReply {
  return { method: 'sendMessage', chat_id: chatId, text }
}

async function linkChat(db: AdminDb, chat: PrivateChat, token: string): Promise<TelegramReply> {
  const chatId = String(chat.id)
  const tokenHash = hashLinkToken(token)
  const consumed = await consumeLinkToken(db, tokenHash)

  if (consumed) {
    // El propio UPDATE devuelve tenant_id: sin lectura extra en serie. Sólo un
    // tenant_id null explícito es "plataforma"; cualquier fallo o fila ausente
    // cae a "tu equipo" para no tratar a un agente como super_admin.
    const { data: profile, error } = await db
      .from('user_profiles')
      .update({ telegram_chat_id: chatId, telegram_linked_at: new Date().toISOString() })
      .eq('id', consumed.userId)
      .select(columns('user_profiles', ['tenant_id']))
      .maybeSingle()
    if (error) {
      console.error(JSON.stringify({ service: 'telegram-webhook', op: 'link_profile', error: error.message }))
      return reply(chat.id, TELEGRAM_COPY.invalidLink)
    }
    if (!profile) return reply(chat.id, TELEGRAM_COPY.linked('tu equipo'))
    const tenantId = (profile as unknown as { tenant_id: string | null }).tenant_id
    if (!tenantId) return reply(chat.id, TELEGRAM_COPY.linkedPlatform)
    const { data: tenant } = await db
      .from('tenants')
      .select(columns('tenants', ['name']))
      .eq('id', tenantId)
      .maybeSingle()
    const name = (tenant as { name: string } | null)?.name
    return reply(chat.id, TELEGRAM_COPY.linked(name || 'tu equipo'))
  }

  // Reentrega de Telegram: el token ya se consumió desde este mismo chat.
  const { data: row } = await db
    .from('telegram_link_tokens')
    .select(columns('telegram_link_tokens', ['user_id', 'used_at']))
    .eq('token_hash', tokenHash)
    .maybeSingle()
  const t = row as { user_id: string; used_at: string | null } | null
  if (t && t.used_at) {
    const { data: owner } = await db
      .from('user_profiles')
      .select(columns('user_profiles', ['telegram_chat_id']))
      .eq('id', t.user_id)
      .maybeSingle()
    if ((owner as { telegram_chat_id: string | null } | null)?.telegram_chat_id === chatId) {
      return reply(chat.id, TELEGRAM_COPY.alreadyLinked)
    }
  }
  return reply(chat.id, TELEGRAM_COPY.invalidLink)
}

export async function handleTelegramUpdate(db: AdminDb, update: unknown): Promise<TelegramReply | null> {
  if (!update || typeof update !== 'object') return null
  const u = update as {
    message?: { text?: unknown; chat?: unknown }
    my_chat_member?: { chat?: unknown; new_chat_member?: { status?: unknown } }
  }

  // El usuario bloqueó el bot: desconecta el chat sin responder.
  if (u.my_chat_member) {
    const chat = privateChat(u.my_chat_member.chat)
    if (chat && u.my_chat_member.new_chat_member?.status === 'kicked') {
      await clearTelegramChat(db, String(chat.id))
    }
    return null
  }

  const chat = privateChat(u.message?.chat)
  const text = u.message?.text
  if (!chat || typeof text !== 'string') return null

  if (!(await checkKeyedRateLimit(String(chat.id), 'telegram-chat', 20, 60))) return null

  const [cmd, arg] = text.trim().split(/\s+/, 2)
  const command = cmd.toLowerCase().replace(/@\w+$/, '')

  if (command === '/start') {
    if (!arg) return reply(chat.id, TELEGRAM_COPY.welcome)
    if (!isLinkTokenFormat(arg)) return reply(chat.id, TELEGRAM_COPY.invalidLink)
    return linkChat(db, chat, arg)
  }
  if (command === '/stop') {
    await clearTelegramChat(db, String(chat.id))
    return reply(chat.id, TELEGRAM_COPY.stopped)
  }
  return reply(chat.id, TELEGRAM_COPY.help)
}
