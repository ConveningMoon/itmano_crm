import 'server-only'

// Único punto de contacto con la API de Telegram (lo exige
// tests/security/telegram-calls.test.ts). La URL lleva el token del bot, así
// que ningún log debe incluirla: tampoco el mensaje de un error de red, porque
// fetch suele incrustar la URL en él.

const API = 'https://api.telegram.org'

type TelegramEnvelope = {
  ok?: boolean
  description?: string
  result?: unknown
}

type CallResult =
  | { ok: true; status: number; result: unknown }
  | { ok: false; status: number; error: string; description?: string }

/** Quita el token de cualquier texto antes de registrarlo. */
function scrub(text: string, token: string): string {
  return token ? text.split(token).join('[token]') : text
}

async function callTelegram(method: string, body?: unknown): Promise<CallResult> {
  const token = process.env.TELEGRAM_BOT_TOKEN
  if (!token) {
    console.error(JSON.stringify({ service: 'telegram', method, error: 'TELEGRAM_BOT_TOKEN not configured' }))
    return { ok: false, status: 0, error: 'no_token' }
  }
  try {
    const res = await fetch(`${API}/bot${token}/${method}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body ?? {}),
    })
    const text = await res.text()
    let json: TelegramEnvelope | null = null
    try { json = JSON.parse(text) as TelegramEnvelope } catch { /* cuerpo no JSON */ }
    if (!res.ok || json?.ok === false) {
      console.error(JSON.stringify({
        service: 'telegram', method, status: res.status, body: scrub(text, token).slice(0, 500),
      }))
      return { ok: false, status: res.status, error: `telegram_${res.status}`, description: json?.description }
    }
    // Un 2xx sólo es éxito con el sobre de la Bot API ({ ok: true }). Un cuerpo
    // no JSON (p. ej. un proxy) o sin `ok: true` no confirma nada.
    if (json?.ok !== true) {
      console.error(JSON.stringify({
        service: 'telegram', method, status: res.status, error: 'invalid_response',
        body: scrub(text, token).slice(0, 500),
      }))
      return { ok: false, status: res.status, error: 'telegram_invalid_response' }
    }
    return { ok: true, status: res.status, result: json.result }
  } catch (err) {
    console.error(JSON.stringify({ service: 'telegram', method, error: scrub(String(err), token) }))
    return { ok: false, status: 0, error: 'network_error' }
  }
}

/**
 * `true` sólo cuando el chat dejó de existir para el bot: el usuario lo
 * bloqueó o cerró su cuenta. Nunca por `chat not found` ni por otro 403: con el
 * token equivocado todos los envíos fallarían y se borrarían todos los chats.
 */
export function isBotBlockedError(status: number, description: string | undefined): boolean {
  if (status !== 403 || !description) return false
  const d = description.toLowerCase()
  return d.includes('bot was blocked by the user') || d.includes('user is deactivated')
}

export async function sendTelegramMessage(
  chatId: string,
  text: string
): Promise<{ ok: boolean; error?: string; description?: string; blocked?: boolean }> {
  const r = await callTelegram('sendMessage', {
    chat_id:                  chatId,
    text,
    parse_mode:               'HTML',
    disable_web_page_preview: false,
  })
  if (r.ok) return { ok: true }
  const out: { ok: false; error: string; description?: string; blocked?: boolean } = { ok: false, error: r.error }
  if (r.description) out.description = r.description
  if (isBotBlockedError(r.status, r.description)) out.blocked = true
  return out
}

// Memo por token: el username del bot no cambia mientras el token sea el mismo.
const usernameByToken = new Map<string, string>()

export async function getBotUsername(): Promise<string | null> {
  const token = process.env.TELEGRAM_BOT_TOKEN
  if (!token) return null
  const cached = usernameByToken.get(token)
  if (cached) return cached
  const r = await callTelegram('getMe')
  if (!r.ok) return null
  const username = (r.result as { username?: string } | null)?.username
  if (!username) return null
  usernameByToken.set(token, username)
  return username
}

export type TelegramWebhookInfo =
  | { ok: true; url: string; pendingUpdateCount: number; lastErrorDate: string | null; lastErrorMessage: string | null }
  | { ok: false; error: string }

export async function getTelegramWebhookInfo(): Promise<TelegramWebhookInfo> {
  const r = await callTelegram('getWebhookInfo')
  if (!r.ok) return { ok: false, error: r.error }
  const info = (r.result ?? {}) as {
    url?: string
    pending_update_count?: number
    last_error_date?: number
    last_error_message?: string
  }
  return {
    ok: true,
    url: info.url ?? '',
    pendingUpdateCount: info.pending_update_count ?? 0,
    lastErrorDate: info.last_error_date ? new Date(info.last_error_date * 1000).toISOString() : null,
    lastErrorMessage: info.last_error_message ?? null,
  }
}

export async function setTelegramWebhook(
  url: string,
  secret: string
): Promise<{ ok: true } | { ok: false; error: string }> {
  const r = await callTelegram('setWebhook', {
    url,
    secret_token:         secret,
    allowed_updates:      ['message', 'my_chat_member'],
    drop_pending_updates: false,
  })
  return r.ok ? { ok: true } : { ok: false, error: r.error }
}
