import { describe, it, expect, vi, beforeEach } from 'vitest'

vi.mock('@/lib/auth/tenant-context', () => ({ getCurrentTenantContext: vi.fn() }))
vi.mock('@/lib/supabase/admin', () => ({ createAdminClient: vi.fn() }))
vi.mock('@/lib/security/public-rate-limit', () => ({ checkKeyedRateLimit: vi.fn() }))
vi.mock('@/lib/services/telegram', () => ({ getBotUsername: vi.fn(), sendTelegramMessage: vi.fn() }))
vi.mock('@/lib/services/telegram-link', async (orig) => ({
  ...(await orig<typeof import('@/lib/services/telegram-link')>()),
  clearTelegramChat: vi.fn(),
}))

import { getCurrentTenantContext } from '@/lib/auth/tenant-context'
import { createAdminClient } from '@/lib/supabase/admin'
import { checkKeyedRateLimit } from '@/lib/security/public-rate-limit'
import { getBotUsername, sendTelegramMessage } from '@/lib/services/telegram'
import { clearTelegramChat, hashLinkToken } from '@/lib/services/telegram-link'
import {
  createTelegramLink, sendTelegramTest, updateTelegramPreferences, getTelegramStatus, disconnectTelegram,
} from '@/app/(dashboard)/settings/telegram-actions'

const ctxMock = getCurrentTenantContext as unknown as ReturnType<typeof vi.fn>
const adminMock = createAdminClient as unknown as ReturnType<typeof vi.fn>
const rlMock = checkKeyedRateLimit as unknown as ReturnType<typeof vi.fn>
const usernameMock = getBotUsername as unknown as ReturnType<typeof vi.fn>
const sendMock = sendTelegramMessage as unknown as ReturnType<typeof vi.fn>
const clearMock = clearTelegramChat as unknown as ReturnType<typeof vi.fn>

interface Call { table: string; op: string; payload?: unknown; filters: Array<[string, unknown]> }

// Cliente falso: registra cada operación con sus filtros; las lecturas devuelven
// `profile` (o `readError` si se pasa).
function fakeDb(profile: unknown = null, readError: { message: string } | null = null) {
  const calls: Call[] = []
  const db = {
    from(table: string) {
      const call: Call = { table, op: 'select', filters: [] }
      calls.push(call)
      const chain: Record<string, unknown> = {
        select: () => chain,
        insert: (p: unknown) => { call.op = 'insert'; call.payload = p; return chain },
        update: (p: unknown) => { call.op = 'update'; call.payload = p; return chain },
        delete: () => { call.op = 'delete'; return chain },
        eq: (c: string, v: unknown) => { call.filters.push([c, v]); return chain },
        maybeSingle: async () => (readError ? { data: null, error: readError } : { data: profile, error: null }),
        then: (res: (v: unknown) => unknown) => res({ data: null, error: null }),
      }
      return chain
    },
  }
  adminMock.mockReturnValue(db)
  return calls
}

beforeEach(() => {
  vi.clearAllMocks()
  ctxMock.mockResolvedValue({ user_id: 'u1', role: 'agent_owner', tenant_id: 't1' })
  rlMock.mockResolvedValue(true)
  usernameMock.mockResolvedValue('itmano_bot')
  process.env.TELEGRAM_BOT_TOKEN = 'tok'
})

describe('createTelegramLink', () => {
  it('borra los tokens previos e inserta sólo el hash', async () => {
    const calls = fakeDb()
    const r = await createTelegramLink()
    expect(r.ok).toBe(true)
    if (!r.ok) return
    const token = r.url.split('?start=')[1]
    expect(calls.map((c) => c.op)).toEqual(['delete', 'insert'])
    const inserted = calls[1].payload as { token_hash: string; user_id: string }
    expect(inserted.token_hash).not.toBe(token)
    expect(inserted.token_hash).toBe(hashLinkToken(token))
    expect(inserted.user_id).toBe('u1')
  })

  it('la URL usa el username de getMe y vence en 10 minutos', async () => {
    const calls = fakeDb()
    const before = Date.now()
    const r = await createTelegramLink()
    if (!r.ok) throw new Error('esperaba ok')
    expect(r.url.startsWith('https://t.me/itmano_bot?start=')).toBe(true)
    const exp = new Date(r.expiresAt).getTime()
    expect(exp - before).toBeGreaterThanOrEqual(10 * 60_000 - 50)
    expect(exp - before).toBeLessThan(10 * 60_000 + 5_000)
    expect((calls[1].payload as { expires_at: string }).expires_at).toBe(r.expiresAt)
  })

  it('respeta el rate limit', async () => {
    const calls = fakeDb()
    rlMock.mockResolvedValue(false)
    const r = await createTelegramLink()
    expect(r.ok).toBe(false)
    expect(rlMock).toHaveBeenCalledWith('u1', 'telegram-link', 5, 600)
    expect(calls).toHaveLength(0)
  })

  it('falla sin token de bot o sin username', async () => {
    fakeDb()
    usernameMock.mockResolvedValue(null)
    expect((await createTelegramLink()).ok).toBe(false)
    delete process.env.TELEGRAM_BOT_TOKEN
    expect((await createTelegramLink()).ok).toBe(false)
  })
})

describe('sendTelegramTest', () => {
  it('sin chat devuelve error sin llamar a Telegram', async () => {
    fakeDb({ telegram_chat_id: null })
    const r = await sendTelegramTest()
    expect(r.ok).toBe(false)
    expect(sendMock).not.toHaveBeenCalled()
  })

  it('envía el aviso de prueba al chat del usuario', async () => {
    fakeDb({ telegram_chat_id: '99' })
    sendMock.mockResolvedValue({ ok: true })
    expect(await sendTelegramTest()).toEqual({ ok: true })
    expect(sendMock).toHaveBeenCalledWith('99', '✅ Aviso de prueba de ITMANO. Así te llegarán los avisos.')
    expect(rlMock).toHaveBeenCalledWith('u1', 'telegram-test', 3, 60)
  })

  it('lee el chat de user_profiles por id (la tabla no tiene user_id)', async () => {
    const calls = fakeDb({ telegram_chat_id: '99' })
    sendMock.mockResolvedValue({ ok: true })
    await sendTelegramTest()
    const read = calls.find((c) => c.table === 'user_profiles')
    expect(read?.filters).toEqual([['id', 'u1']])
  })

  it('un fallo de lectura no se confunde con "no conectado"', async () => {
    fakeDb(null, { message: 'boom' })
    const r = await sendTelegramTest()
    expect(r).toEqual({ ok: false, error: 'No se pudo leer tu conexión de Telegram.' })
    expect(sendMock).not.toHaveBeenCalled()
  })

  it('con blocked desconecta', async () => {
    fakeDb({ telegram_chat_id: '99' })
    sendMock.mockResolvedValue({ ok: false, blocked: true })
    const r = await sendTelegramTest()
    expect(r).toEqual({ ok: false, error: 'Telegram bloqueó el bot; vuelve a conectar.' })
    expect(clearMock).toHaveBeenCalledWith(expect.anything(), '99')
  })
})

describe('updateTelegramPreferences', () => {
  it('rechaza account, grupos desconocidos y duplicados', async () => {
    const calls = fakeDb()
    for (const muted of [['account'], ['nope'], ['hot', 'hot']]) {
      const r = await updateTelegramPreferences({ muted: muted as never })
      expect(r.ok).toBe(false)
    }
    expect(calls).toHaveLength(0)
  })

  it('un agente no puede cambiar scope (se ignora)', async () => {
    ctxMock.mockResolvedValue({ user_id: 'u1', role: 'agent', tenant_id: 't1' })
    const calls = fakeDb()
    expect(await updateTelegramPreferences({ muted: ['hot'], scope: 'mine' })).toEqual({ ok: true })
    expect(calls[0].payload).toEqual({ telegram_muted: ['hot'] })
  })

  it('el dueño sí cambia scope', async () => {
    const calls = fakeDb()
    await updateTelegramPreferences({ muted: [], scope: 'mine' })
    expect(calls[0].payload).toEqual({ telegram_muted: [], telegram_scope: 'mine' })
  })
})

describe('aislamiento y contexto', () => {
  it('todas las operaciones filtran por el usuario de la sesión, con la columna de cada tabla', async () => {
    const calls = fakeDb({ telegram_chat_id: '99' })
    sendMock.mockResolvedValue({ ok: true })
    await createTelegramLink()
    await updateTelegramPreferences({ muted: ['hot'] })
    await disconnectTelegram()
    await sendTelegramTest()
    const writes = calls.filter((c) => c.op !== 'insert')
    expect(writes.length).toBeGreaterThan(0)
    // user_profiles se identifica por `id` (= auth.users.id); los tokens, por `user_id`.
    const key: Record<string, string> = { user_profiles: 'id', telegram_link_tokens: 'user_id' }
    for (const c of writes) {
      expect(key[c.table]).toBeDefined()
      expect(c.filters).toContainEqual([key[c.table], 'u1'])
    }
    expect(writes.some((c) => c.table === 'user_profiles')).toBe(true)
    expect(calls.filter((c) => c.op === 'insert').every((c) => (c.payload as { user_id: string }).user_id === 'u1')).toBe(true)
  })

  it('getTelegramStatus loguea un fallo de lectura sin PII y devuelve desconectado', async () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {})
    try {
      fakeDb(null, { message: 'boom' })
      const s = await getTelegramStatus()
      expect(s).toMatchObject({ connected: false, linkedAt: null, muted: [], scope: 'team' })
      expect(spy).toHaveBeenCalledTimes(1)
      const logged = String(spy.mock.calls[0][0])
      expect(JSON.parse(logged)).toEqual({ service: 'telegram-status', error: 'boom' })
      expect(logged).not.toContain('u1')
    } finally {
      spy.mockRestore()
    }
  })

  it('getTelegramStatus funciona para super_admin sin tenant', async () => {
    ctxMock.mockResolvedValue({ user_id: 'su', role: 'super_admin', tenant_id: null })
    fakeDb({ telegram_chat_id: '5', telegram_linked_at: 'x', telegram_muted: ['hot', 'account', 'zzz'], telegram_scope: 'team' })
    const s = await getTelegramStatus()
    expect(s).toMatchObject({ configured: true, connected: true, muted: ['hot'], scope: 'team', role: 'super_admin' })
  })
})
