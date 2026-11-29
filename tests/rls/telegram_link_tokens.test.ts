import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { createClient } from '@supabase/supabase-js'
import {
  adminClient,
  asUser,
  USER_A_EMAIL,
  TEST_PASSWORD,
  createFixtures,
  cleanupFixtures,
} from './setup'

const HASH_A = 'rls-telegram-token-a'
const HASH_B = 'rls-telegram-token-b'

describe('RLS: telegram_link_tokens', () => {
  let userAId = ''
  let userBId = ''

  beforeAll(async () => {
    const ids = await createFixtures()
    userAId = ids.userAId
    userBId = ids.userBId
    const expires_at = new Date(Date.now() + 600_000).toISOString()
    const { error } = await adminClient.from('telegram_link_tokens').upsert(
      [
        { token_hash: HASH_A, user_id: userAId, expires_at },
        { token_hash: HASH_B, user_id: userBId, expires_at },
      ],
      { onConflict: 'token_hash' }
    )
    expect(error?.message).toBeUndefined()
  })

  afterAll(async () => {
    await adminClient.from('telegram_link_tokens').delete().in('token_hash', [HASH_A, HASH_B])
    await cleanupFixtures()
  })

  it('usuario A ve sólo sus tokens', async () => {
    const client = await asUser(USER_A_EMAIL, TEST_PASSWORD)
    const { data, error } = await client.from('telegram_link_tokens').select('token_hash, user_id')
    expect(error).toBeNull()
    expect(data!.every((r) => r.user_id === userAId)).toBe(true)
    expect(data!.some((r) => r.token_hash === HASH_A)).toBe(true)
    expect(data!.some((r) => r.token_hash === HASH_B)).toBe(false)
  })

  it('authenticated no puede insertar, actualizar ni borrar', async () => {
    const client = await asUser(USER_A_EMAIL, TEST_PASSWORD)

    const ins = await client.from('telegram_link_tokens').insert({
      token_hash: 'rls-telegram-token-intruso',
      user_id: userAId,
      expires_at: new Date(Date.now() + 600_000).toISOString(),
    })
    expect(ins.error).not.toBeNull()

    const upd = await client.from('telegram_link_tokens')
      .update({ used_at: new Date().toISOString() }).eq('token_hash', HASH_A).select('token_hash')
    expect(upd.error !== null || upd.data!.length === 0).toBe(true)

    const del = await client.from('telegram_link_tokens')
      .delete().eq('token_hash', HASH_A).select('token_hash')
    expect(del.error !== null || del.data!.length === 0).toBe(true)

    // El token de A sigue intacto.
    const { data } = await adminClient.from('telegram_link_tokens')
      .select('used_at').eq('token_hash', HASH_A).single()
    expect(data?.used_at).toBeNull()
  })

  it('anon no lee nada', async () => {
    const anon = createClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
      { auth: { autoRefreshToken: false, persistSession: false } }
    )
    const { data, error } = await anon.from('telegram_link_tokens').select('token_hash')
    expect(error !== null || (data ?? []).length === 0).toBe(true)
  })
})
