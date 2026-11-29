import { describe, it, expect, vi, beforeEach } from 'vitest'

const send = vi.fn()
const clear = vi.fn()
vi.mock('@/lib/services/telegram', () => ({ sendTelegramMessage: (...a: unknown[]) => send(...a) }))
vi.mock('@/lib/services/telegram-link', () => ({ clearTelegramChat: (...a: unknown[]) => clear(...a) }))

interface Fixture {
  notif: Record<string, unknown> | null
  agentUserId: string | null
  profiles: Record<string, unknown>[]       // user_profiles
  ownerAgents: Record<string, unknown>[]    // agents con user_id
}
let fx: Fixture
const updates: { table: string; values: unknown }[] = []
const ownerQueryMethods: string[] = []

function builder(table: string) {
  const state = { filters: {} as Record<string, unknown>, single: false, upd: undefined as unknown, inCol: false }
  const result = () => {
    if (state.upd) { updates.push({ table, values: state.upd }); return { data: null, error: null } }
    if (table === 'notifications') return { data: fx.notif, error: null }
    if (table === 'agents') {
      if (state.inCol) return { data: fx.ownerAgents, error: null }
      return { data: fx.agentUserId ? { user_id: fx.agentUserId } : null, error: null }
    }
    if (table === 'user_profiles') {
      if (state.filters.role === 'agent_owner') {
        ownerQueryMethods.push(state.single ? 'single' : 'list')
        return { data: state.single ? (fx.profiles[0] ?? null) : fx.profiles, error: null }
      }
      return { data: fx.profiles.find(p => p.id === state.filters.id) ?? null, error: null }
    }
    return { data: null, error: null }
  }
  const b: Record<string, unknown> = {}
  b.select = () => b
  b.update = (v: unknown) => { state.upd = v; return b }
  b.eq = (c: string, v: unknown) => { state.filters[c] = v; return b }
  b.in = () => { state.inCol = true; return b }
  b.maybeSingle = () => { state.single = true; return Promise.resolve(result()) }
  b.then = (res: (v: unknown) => unknown, rej?: (e: unknown) => unknown) => Promise.resolve(result()).then(res, rej)
  return b
}
vi.mock('@/lib/supabase/admin', () => ({ createAdminClient: () => ({ from: builder }) }))

import { POST } from '@/app/api/notifications/dispatch/route'

function req() {
  return new Request('http://x/api/notifications/dispatch', {
    method: 'POST',
    headers: { authorization: 'Bearer s3', 'content-type': 'application/json' },
    body: JSON.stringify({ notification_id: 'n1' }),
  }) as never
}
const owner = (id: string, chat: string | null) => ({
  id, telegram_chat_id: chat, telegram_muted: [], telegram_scope: 'team', role: 'agent_owner',
})

beforeEach(() => {
  process.env.NOTIFICATIONS_WEBHOOK_SECRET = 's3'
  send.mockReset(); clear.mockReset(); updates.length = 0; ownerQueryMethods.length = 0
  fx = {
    notif: { id: 'n1', type: 'event_added', lead_id: null, agent_id: null, message: 'm', tenant_id: 't1', telegram_sent: false },
    agentUserId: null, profiles: [], ownerAgents: [],
  }
})

describe('dispatch route', () => {
  it('lee todos los owners del tenant, no maybeSingle', async () => {
    fx.profiles = [owner('o1', '111'), owner('o2', '222')]
    send.mockResolvedValue({ ok: true })
    await POST(req())
    expect(ownerQueryMethods).toEqual(['list'])
    expect(send.mock.calls.map(c => c[0]).sort()).toEqual(['111', '222'])
  })

  it('con blocked limpia ese chat con clearTelegramChat y no los demás', async () => {
    fx.profiles = [owner('o1', '111'), owner('o2', '222')]
    send.mockImplementation(async (chat: string) =>
      chat === '111' ? { ok: false, error: 'x', blocked: true } : { ok: true })
    await POST(req())
    expect(clear).toHaveBeenCalledTimes(1)
    expect(clear.mock.calls[0][1]).toBe('111')
  })

  it('con 400 chat not found no limpia nada', async () => {
    fx.profiles = [owner('o1', '111')]
    send.mockResolvedValue({ ok: false, error: 'Bad Request: chat not found' })
    await POST(req())
    expect(clear).not.toHaveBeenCalled()
  })

  it('sin destinatarios marca telegram_sent', async () => {
    fx.profiles = [owner('o1', null)]
    await POST(req())
    expect(send).not.toHaveBeenCalled()
    expect(updates.some(u => u.table === 'notifications' && (u.values as { telegram_sent?: boolean }).telegram_sent === true)).toBe(true)
  })
})
