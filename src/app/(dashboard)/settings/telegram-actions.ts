'use server'

import { z } from 'zod'
import { createAdminClient } from '@/lib/supabase/admin'
import { getCurrentTenantContext } from '@/lib/auth/tenant-context'
import { getTelegramStatusFor, type TelegramStatus } from '@/lib/data/telegram'
import { checkKeyedRateLimit } from '@/lib/security/public-rate-limit'
import { getBotUsername, sendTelegramMessage } from '@/lib/services/telegram'
import {
  clearTelegramChat, generateLinkToken, hashLinkToken, LINK_TTL_MINUTES,
} from '@/lib/services/telegram-link'
import { MUTABLE_TELEGRAM_GROUPS, type MutableTelegramGroup } from '@/lib/notifications/telegram-groups'
import { columns } from '@/lib/supabase/columns'

type Result = { ok: true } | { ok: false; error: string }

const TEST_MESSAGE = '✅ Aviso de prueba de ITMANO. Así te llegarán los avisos.'

export async function getTelegramStatus(): Promise<TelegramStatus> {
  const ctx = await getCurrentTenantContext()
  return getTelegramStatusFor(ctx.user_id, ctx.role)
}

export async function createTelegramLink(): Promise<
  { ok: true; url: string; expiresAt: string } | { ok: false; error: string }
> {
  const ctx = await getCurrentTenantContext()

  const allowed = await checkKeyedRateLimit(ctx.user_id, 'telegram-link', 5, 600)
  if (!allowed) return { ok: false, error: 'Demasiados intentos. Espera unos minutos.' }

  if (!process.env.TELEGRAM_BOT_TOKEN) return { ok: false, error: 'Telegram no está configurado.' }
  const username = await getBotUsername()
  if (!username) return { ok: false, error: 'No se pudo contactar al bot de Telegram.' }

  const db = createAdminClient()
  const del = await db.from('telegram_link_tokens').delete().eq('user_id', ctx.user_id)
  if (del.error) return { ok: false, error: 'No se pudo crear el enlace.' }

  const token = generateLinkToken()
  const expires = new Date(Date.now() + LINK_TTL_MINUTES * 60_000)
  const ins = await db.from('telegram_link_tokens').insert({
    user_id:    ctx.user_id,
    token_hash: hashLinkToken(token),
    expires_at: expires.toISOString(),
  })
  if (ins.error) return { ok: false, error: 'No se pudo crear el enlace.' }

  return {
    ok: true,
    url: `https://t.me/${username}?start=${token}`,
    expiresAt: expires.toISOString(),
  }
}

export async function sendTelegramTest(): Promise<Result> {
  const ctx = await getCurrentTenantContext()

  const allowed = await checkKeyedRateLimit(ctx.user_id, 'telegram-test', 3, 60)
  if (!allowed) return { ok: false, error: 'Demasiados intentos. Espera un minuto.' }

  const db = createAdminClient()
  const { data, error } = await db
    .from('user_profiles')
    .select(columns('user_profiles', ['telegram_chat_id']))
    .eq('id', ctx.user_id)
    .maybeSingle()
  // Un fallo de lectura no es "no conectado": decirlo así haría reconectar en vano.
  if (error) return { ok: false, error: 'No se pudo leer tu conexión de Telegram.' }
  const chatId = (data as { telegram_chat_id: string | null } | null)?.telegram_chat_id
  if (!chatId) return { ok: false, error: 'Telegram no está conectado.' }

  const r = await sendTelegramMessage(chatId, TEST_MESSAGE)
  if (r.ok) return { ok: true }
  if (r.blocked) {
    await clearTelegramChat(db, chatId)
    return { ok: false, error: 'Telegram bloqueó el bot; vuelve a conectar.' }
  }
  return { ok: false, error: 'No se pudo enviar el aviso de prueba.' }
}

export async function disconnectTelegram(): Promise<Result> {
  const ctx = await getCurrentTenantContext()
  const db = createAdminClient()

  const upd = await db
    .from('user_profiles')
    .update({ telegram_chat_id: null, telegram_linked_at: null })
    .eq('id', ctx.user_id)
  if (upd.error) return { ok: false, error: 'No se pudo desconectar Telegram.' }

  // Un enlace pendiente no debe poder reconectar después de desconectar.
  await db.from('telegram_link_tokens').delete().eq('user_id', ctx.user_id)
  return { ok: true }
}

const PreferencesSchema = z.object({
  muted: z.array(z.enum(MUTABLE_TELEGRAM_GROUPS)).refine(
    (a) => new Set(a).size === a.length,
    'Grupos duplicados',
  ),
  scope: z.enum(['team', 'mine']).optional(),
})

export async function updateTelegramPreferences(
  input: { muted: MutableTelegramGroup[]; scope?: 'team' | 'mine' },
): Promise<Result> {
  const parsed = PreferencesSchema.safeParse(input)
  if (!parsed.success) return { ok: false, error: 'Preferencias no válidas.' }

  const ctx = await getCurrentTenantContext()
  const patch: { telegram_muted: string[]; telegram_scope?: string } = {
    telegram_muted: parsed.data.muted,
  }
  // Sólo el dueño decide el alcance; para los demás se ignora.
  if (ctx.role === 'agent_owner' && parsed.data.scope) patch.telegram_scope = parsed.data.scope

  const db = createAdminClient()
  const { error } = await db.from('user_profiles').update(patch).eq('id', ctx.user_id)
  if (error) return { ok: false, error: 'No se pudieron guardar las preferencias.' }
  return { ok: true }
}
