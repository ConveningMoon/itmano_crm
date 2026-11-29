import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { createClient } from '@supabase/supabase-js'

// Node < 22 no trae WebSocket global y createClient lo exige al construirse.
// eslint-disable-next-line @typescript-eslint/no-require-imports
const ws = require('ws') as typeof WebSocket

// Fase 7: la migración 20261129130000_fase07_telegram añade la tabla de tokens
// del deep link y las preferencias de Telegram en user_profiles.

const URL = process.env.NEXT_PUBLIC_SUPABASE_URL
const KEY = process.env.SUPABASE_SERVICE_ROLE_KEY

describe.skipIf(!URL || !KEY)('fase 7: Telegram', () => {
  const client = createClient(URL ?? 'http://localhost', KEY ?? 'x', {
    auth: { autoRefreshToken: false, persistSession: false },
    realtime: { transport: ws },
  })

  let userId = ''
  let original: { telegram_muted: string[]; telegram_scope: string } | null = null

  beforeAll(async () => {
    // Perfil de las fixtures de RLS; nunca se tocan perfiles reales. Import
    // dinámico: setup.ts crea su cliente al cargarse y fallaría sin variables.
    const { createFixtures } = await import('../rls/setup')
    userId = (await createFixtures()).userAId
    const { data, error } = await client.from('user_profiles')
      .select('telegram_muted, telegram_scope').eq('id', userId).single()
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
})
