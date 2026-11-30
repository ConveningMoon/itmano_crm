import 'server-only'
import { createAdminClient } from '@/lib/supabase/admin'
import { columns } from '@/lib/supabase/columns'
import type { TenantRole } from '@/lib/auth/tenant-context'
import { isMutableGroup, type MutableTelegramGroup } from '@/lib/notifications/telegram-groups'

// Estado de la conexión de Telegram del usuario (spec fase 7, §5-§6).

export interface TelegramStatus {
  configured:      boolean
  connected:       boolean
  linkedAt:        string | null
  muted:           MutableTelegramGroup[]
  scope:           'team' | 'mine'
  role:            TenantRole
  isProductionEnv: boolean
}

const PROFILE_COLUMNS = columns('user_profiles', [
  'telegram_chat_id', 'telegram_linked_at', 'telegram_muted', 'telegram_scope',
])

export async function getTelegramStatusFor(userId: string, role: TenantRole): Promise<TelegramStatus> {
  const db = createAdminClient()
  // La clave de user_profiles es `id` (= auth.users.id); no tiene `user_id`.
  const { data, error } = await db
    .from('user_profiles')
    .select(PROFILE_COLUMNS)
    .eq('id', userId)
    .maybeSingle()
  if (error) {
    // Sin PII: ni el id del usuario ni el chat. La UI cae a "desconectado".
    console.error(JSON.stringify({ service: 'telegram-status', error: error.message }))
  }

  const row = data as {
    telegram_chat_id: string | null
    telegram_linked_at: string | null
    telegram_muted: string[] | null
    telegram_scope: string | null
  } | null

  return {
    configured:      !!process.env.TELEGRAM_BOT_TOKEN,
    connected:       !!row?.telegram_chat_id,
    linkedAt:        row?.telegram_linked_at ?? null,
    // Defensivo: sólo grupos silenciables conocidos.
    muted:           (row?.telegram_muted ?? []).filter(isMutableGroup),
    scope:           row?.telegram_scope === 'mine' ? 'mine' : 'team',
    role,
    isProductionEnv: process.env.VERCEL_ENV === 'production',
  }
}
