import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest'
import { createClient } from '@supabase/supabase-js'

// Las acciones leen la sesión con getCurrentTenantContext (cookies de Next);
// aquí se fija al usuario de fixture. Todo lo demás —createAdminClient y las
// consultas— es real: un mock no detecta una columna inexistente.
vi.mock('@/lib/auth/tenant-context', () => ({ getCurrentTenantContext: vi.fn() }))
import { getCurrentTenantContext } from '@/lib/auth/tenant-context'
import { getTelegramStatusFor } from '@/lib/data/telegram'
import { disconnectTelegram, updateTelegramPreferences } from '@/app/(dashboard)/settings/telegram-actions'

const ctxMock = getCurrentTenantContext as unknown as ReturnType<typeof vi.fn>

// Node < 22 no trae WebSocket global y createClient lo exige al construirse.
// eslint-disable-next-line @typescript-eslint/no-require-imports
const ws = require('ws') as typeof WebSocket

// Fase 7: la migración 20261129130000_fase07_telegram añade la tabla de tokens
// del deep link y las preferencias de Telegram en user_profiles.

const URL = process.env.NEXT_PUBLIC_SUPABASE_URL
const KEY = process.env.SUPABASE_SERVICE_ROLE_KEY

describe.skipIf(!URL || !KEY)('fase 7: Telegram', () => {
  const client = createClient(URL || 'http://localhost', KEY || 'x', {
    auth: { autoRefreshToken: false, persistSession: false },
    realtime: { transport: ws },
  })

  let userId = ''
  type TelegramProfile = {
    telegram_chat_id: string | null
    telegram_linked_at: string | null
    telegram_muted: string[]
    telegram_scope: string
  }
  let original: TelegramProfile | null = null

  beforeAll(async () => {
    // Perfil de las fixtures de RLS; nunca se tocan perfiles reales. Import
    // dinámico: setup.ts crea su cliente al cargarse y fallaría sin variables.
    const { createFixtures } = await import('../rls/setup')
    userId = (await createFixtures()).userAId
    const { data, error } = await client.from('user_profiles')
      .select('telegram_chat_id, telegram_linked_at, telegram_muted, telegram_scope').eq('id', userId).single()
    expect(error?.message).toBeUndefined()
    original = data
  })

  afterAll(async () => {
    if (original) {
      await client.from('user_profiles').update(original).eq('id', userId)
    }
    const { cleanupFixtures } = await import('../rls/setup')
    await cleanupFixtures()
  })

  it('inserta y lee un token', async () => {
    const hash = 'fase07-test-' + Date.now().toString(16)
    const { error: errIns } = await client.from('telegram_link_tokens').insert({
      token_hash: hash,
      user_id: userId,
      expires_at: new Date(Date.now() + 600_000).toISOString(),
    })
    expect(errIns?.message).toBeUndefined()
    try {
      const { data, error } = await client.from('telegram_link_tokens')
        .select('token_hash, user_id, used_at, created_at').eq('token_hash', hash).single()
      expect(error?.message).toBeUndefined()
      expect(data?.user_id).toBe(userId)
      expect(data?.used_at).toBeNull()
      expect(data?.created_at).toBeTruthy()
    } finally {
      await client.from('telegram_link_tokens').delete().eq('token_hash', hash)
    }
  })

  it('rechaza un grupo desconocido en telegram_muted', async () => {
    const { error } = await client.from('user_profiles')
      .update({ telegram_muted: ['hot', 'nope'] }).eq('id', userId)
    expect(error?.message).toContain('user_profiles_telegram_muted_check')
  })

  it('rechaza account en telegram_muted (no es silenciable)', async () => {
    const { error } = await client.from('user_profiles')
      .update({ telegram_muted: ['account'] }).eq('id', userId)
    expect(error).not.toBeNull()
  })

  it('rechaza un alcance desconocido', async () => {
    const { error } = await client.from('user_profiles')
      .update({ telegram_scope: 'todos' }).eq('id', userId)
    expect(error?.message).toContain('user_profiles_telegram_scope_check')
  })

  it('acepta grupos y alcances válidos', async () => {
    const { error } = await client.from('user_profiles')
      .update({ telegram_muted: ['hot', 'team'], telegram_scope: 'mine' }).eq('id', userId)
    expect(error?.message).toBeUndefined()
  })

  // Funciones reales contra la base real (hallazgo crítico de la revisión
  // final: filtraban user_profiles por una columna `user_id` que no existe).
  // sendTelegramTest no se prueba aquí: enviaría un mensaje real a Telegram.
  describe('funciones reales sobre user_profiles', () => {
    // Chat ficticio: nunca se envía nada a él en esta suite.
    const FAKE_CHAT = 'fase07-test-chat'

    async function readProfile(): Promise<TelegramProfile> {
      const { data, error } = await client.from('user_profiles')
        .select('telegram_chat_id, telegram_linked_at, telegram_muted, telegram_scope')
        .eq('id', userId).single()
      expect(error?.message).toBeUndefined()
      return data as TelegramProfile
    }

    beforeAll(async () => {
      ctxMock.mockResolvedValue({ user_id: userId, role: 'agent_owner', tenant_id: 'tenant-rls-test-a' })
      const { error } = await client.from('user_profiles')
        .update({ telegram_chat_id: null, telegram_linked_at: null, telegram_muted: [], telegram_scope: 'team' })
        .eq('id', userId)
      expect(error?.message).toBeUndefined()
    })

    it('getTelegramStatusFor lee el perfil por id: desconectado y luego conectado', async () => {
      const errors = vi.spyOn(console, 'error')
      try {
        const before = await getTelegramStatusFor(userId, 'agent_owner')
        expect(before).toMatchObject({ connected: false, linkedAt: null, muted: [], scope: 'team' })

        const { error } = await client.from('user_profiles')
          .update({
            telegram_chat_id: FAKE_CHAT, telegram_linked_at: new Date().toISOString(),
            telegram_muted: ['hot'], telegram_scope: 'mine',
          })
          .eq('id', userId)
        expect(error?.message).toBeUndefined()

        const after = await getTelegramStatusFor(userId, 'agent_owner')
        expect(after).toMatchObject({ connected: true, muted: ['hot'], scope: 'mine', role: 'agent_owner' })
        expect(after.linkedAt).toBeTruthy()
        // Una consulta inválida también devolvería "desconectado"; el log lo delata.
        expect(errors).not.toHaveBeenCalled()
      } finally {
        errors.mockRestore()
      }
    })

    it('updateTelegramPreferences escribe en el perfil de la sesión', async () => {
      expect(await updateTelegramPreferences({ muted: ['replies', 'events'], scope: 'team' })).toEqual({ ok: true })
      const row = await readProfile()
      expect([...row.telegram_muted].sort()).toEqual(['events', 'replies'])
      expect(row.telegram_scope).toBe('team')
    })

    it('disconnectTelegram limpia el chat del perfil y borra los enlaces pendientes', async () => {
      // Precondición: perfil conectado y un token pendiente.
      const { error: e1 } = await client.from('user_profiles')
        .update({ telegram_chat_id: FAKE_CHAT, telegram_linked_at: new Date().toISOString() })
        .eq('id', userId)
      expect(e1?.message).toBeUndefined()
      const hash = 'fase07-disconnect-' + Date.now().toString(16)
      const { error: e2 } = await client.from('telegram_link_tokens').insert({
        token_hash: hash, user_id: userId, expires_at: new Date(Date.now() + 600_000).toISOString(),
      })
      expect(e2?.message).toBeUndefined()

      try {
        expect(await disconnectTelegram()).toEqual({ ok: true })
        const row = await readProfile()
        expect(row.telegram_chat_id).toBeNull()
        expect(row.telegram_linked_at).toBeNull()
        const { data: tokens } = await client.from('telegram_link_tokens')
          .select('token_hash').eq('user_id', userId)
        expect(tokens).toEqual([])
      } finally {
        await client.from('telegram_link_tokens').delete().eq('token_hash', hash)
      }
    })
  })
})
