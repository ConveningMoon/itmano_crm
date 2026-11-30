import { describe, it, expect } from 'vitest'
import {
  generateLinkToken, isLinkTokenFormat, hashLinkToken, consumeLinkToken, clearTelegramChat, LINK_TTL_MINUTES,
  type AdminDb,
} from '@/lib/services/telegram-link'

// Cliente encadenable que registra cada llamada y resuelve con `result`.
function cadena(result: unknown) {
  const calls: [string, unknown[]][] = []
  const chain: Record<string, unknown> = {}
  for (const m of ['from', 'update', 'eq', 'is', 'gt', 'select']) {
    chain[m] = (...args: unknown[]) => { calls.push([m, args]); return chain }
  }
  chain.then = (res: (v: unknown) => unknown) => res(result)
  return { db: chain as unknown as AdminDb, calls }
}

describe('tokens de enlace de Telegram', () => {
  it('generateLinkToken produce 43 caracteres base64url', () => {
    const vistos = new Set<string>()
    for (let i = 0; i < 100; i++) {
      const t = generateLinkToken()
      expect(t).toHaveLength(43)
      expect(isLinkTokenFormat(t)).toBe(true)
      vistos.add(t)
    }
    expect(vistos.size).toBe(100)
    expect(LINK_TTL_MINUTES).toBe(10)
  })

  it('isLinkTokenFormat rechaza 42/44 caracteres y caracteres fuera de base64url', () => {
    expect(isLinkTokenFormat('a'.repeat(43))).toBe(true)
    expect(isLinkTokenFormat('a'.repeat(42))).toBe(false)
    expect(isLinkTokenFormat('a'.repeat(44))).toBe(false)
    expect(isLinkTokenFormat('a'.repeat(42) + '+')).toBe(false)
    expect(isLinkTokenFormat('a'.repeat(42) + '/')).toBe(false)
    expect(isLinkTokenFormat('a'.repeat(42) + '=')).toBe(false)
    expect(isLinkTokenFormat('a'.repeat(42) + ' ')).toBe(false)
  })

  it('hashLinkToken es sha256 hex de 64 caracteres y determinista', () => {
    const h = hashLinkToken('abc')
    expect(h).toMatch(/^[0-9a-f]{64}$/)
    expect(h).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad')
    expect(hashLinkToken('abc')).toBe(h)
  })

  it('consumeLinkToken usa used_at is null y expires_at > now', async () => {
    const { db, calls } = cadena({ data: [{ user_id: 'u1' }], error: null })
    const r = await consumeLinkToken(db, 'hash1')
    expect(r).toEqual({ userId: 'u1' })
    expect(calls.map(c => c[0])).toEqual(['from', 'update', 'eq', 'is', 'gt', 'select'])
    expect(calls[0][1]).toEqual(['telegram_link_tokens'])
    expect(calls[2][1]).toEqual(['token_hash', 'hash1'])
    expect(calls[3][1]).toEqual(['used_at', null])
    expect(calls[4][1][0]).toBe('expires_at')
    expect(calls[5][1]).toEqual(['user_id'])
    const upd = calls[1][1][0] as { used_at: string }
    expect(calls[4][1][1]).toBe(upd.used_at)
  })

  it('consumeLinkToken devuelve null si no hay fila o hay error', async () => {
    expect(await consumeLinkToken(cadena({ data: [], error: null }).db, 'h')).toBeNull()
    expect(await consumeLinkToken(cadena({ data: null, error: { message: 'x' } }).db, 'h')).toBeNull()
  })

  it('clearTelegramChat limpia chat y linked_at de los perfiles con ese chat', async () => {
    const { db, calls } = cadena({ error: null })
    await clearTelegramChat(db, '123')
    expect(calls[0][1]).toEqual(['user_profiles'])
    expect(calls[1][1]).toEqual([{ telegram_chat_id: null, telegram_linked_at: null }])
    expect(calls[2][1]).toEqual(['telegram_chat_id', '123'])
  })
})
