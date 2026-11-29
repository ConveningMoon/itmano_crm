import 'server-only'
import { createHash, randomBytes } from 'node:crypto'
import type { createAdminClient } from '@/lib/supabase/admin'

// Tokens de enlace de un solo uso para conectar Telegram (spec fase 7). El
// token en claro viaja sólo en el deep link; en base de datos vive su sha256.

export type AdminDb = ReturnType<typeof createAdminClient>

export const LINK_TTL_MINUTES = 10

// 32 bytes en base64url = 43 caracteres, sin relleno.
const TOKEN_FORMAT = /^[A-Za-z0-9_-]{43}$/

export function generateLinkToken(): string {
  return randomBytes(32).toString('base64url')
}

export function isLinkTokenFormat(s: string): boolean {
  return TOKEN_FORMAT.test(s)
}

export function hashLinkToken(token: string): string {
  return createHash('sha256').update(token).digest('hex')
}

/**
 * Consume el token de forma atómica: un solo UPDATE condicionado a que no esté
 * usado ni vencido. Dos webhooks concurrentes con el mismo token no pueden
 * ganar ambos.
 */
export async function consumeLinkToken(db: AdminDb, tokenHash: string): Promise<{ userId: string } | null> {
  const now = new Date().toISOString()
  const { data, error } = await db
    .from('telegram_link_tokens')
    .update({ used_at: now })
    .eq('token_hash', tokenHash)
    .is('used_at', null)
    .gt('expires_at', now)
    .select('user_id')
  if (error || !data || data.length === 0) return null
  return { userId: data[0].user_id }
}

/** Desconecta ese chat de todos los perfiles que lo usan (bloqueo del bot o `/stop`). */
export async function clearTelegramChat(db: AdminDb, chatId: string): Promise<void> {
  const { error } = await db
    .from('user_profiles')
    .update({ telegram_chat_id: null, telegram_linked_at: null })
    .eq('telegram_chat_id', chatId)
  if (error) {
    console.error(JSON.stringify({ service: 'telegram-link', op: 'clear_chat', error: error.message }))
  }
}
