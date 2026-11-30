import { describe, it, expect, vi, beforeEach } from 'vitest'

const send = vi.fn()
const clear = vi.fn()
vi.mock('@/lib/services/telegram', () => ({ sendTelegramMessage: (...a: unknown[]) => send(...a) }))
vi.mock('@/lib/services/telegram-link', () => ({ clearTelegramChat: (...a: unknown[]) => clear(...a) }))

type Query = 'agent' | 'agent_profile' | 'owners' | 'owner_agents'
interface Fixture {
  notif: Record<string, unknown> | null
  profiles: Record<string, unknown>[]                          // user_profiles
  agents: { id: string; user_id: string | null; tenant_id: string }[]
  failing: Query[]                                             // lecturas que devuelven error
}
let fx: Fixture
const updates: { table: string; values: unknown }[] = []
const ownerQueryMethods: string[] = []
const inCalls: { table: string; column: string; values: unknown[] }[] = []

function builder(table: string) {
  const state = {
    filters: {} as Record<string, unknown>, single: false, upd: undefined as unknown,
    inFilter: null as { column: string; values: unknown[] } | null,
  }
  const fail = (q: Query) => fx.failing.includes(q) ? { data: null, error: { message: `boom-${q}` } } : null
  const result = () => {
    if (state.upd) { updates.push({ table, values: state.upd }); return { data: null, error: null } }
    if (table === 'notifications') return { data: fx.notif, error: null }
    if (table === 'agents') {
      if (state.inFilter) {
        // Respeta los ids pasados a .in() y el tenant, como PostgREST.
        const { column, values } = state.inFilter
        const rows = fx.agents.filter(a =>
          values.includes((a as Record<string, unknown>)[column]) &&
          (state.filters.tenant_id === undefined || a.tenant_id === state.filters.tenant_id))
        return fail('owner_agents') ?? { data: rows, error: null }
      }
      const row = fx.agents.find(a => a.id === state.filters.id)
      return fail('agent') ?? { data: row ? { user_id: row.user_id } : null, error: null }
    }
    if (table === 'user_profiles') {
      if (state.filters.role === 'agent_owner') {
        ownerQueryMethods.push(state.single ? 'single' : 'list')
        const owners = fx.profiles.filter(p => p.role === 'agent_owner')
        return fail('owners') ?? { data: state.single ? (owners[0] ?? null) : owners, error: null }
      }
      return fail('agent_profile') ?? { data: fx.profiles.find(p => p.id === state.filters.id) ?? null, error: null }
    }
    return { data: null, error: null }
  }
  const b: Record<string, unknown> = {}
  b.select = () => b
  b.update = (v: unknown) => { state.upd = v; return b }
  b.eq = (c: string, v: unknown) => { state.filters[c] = v; return b }
  b.in = (c: string, v: unknown[]) => {
    state.inFilter = { column: c, values: v }
    inCalls.push({ table, column: c, values: v })
    return b
  }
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
const owner = (id: string, chat: string | null, scope: 'team' | 'mine' = 'team') => ({
  id, telegram_chat_id: chat, telegram_muted: [], telegram_scope: scope, role: 'agent_owner',
})

beforeEach(() => {
  process.env.NOTIFICATIONS_WEBHOOK_SECRET = 's3'
  send.mockReset(); clear.mockReset(); updates.length = 0; ownerQueryMethods.length = 0; inCalls.length = 0
  fx = {
    notif: { id: 'n1', type: 'event_added', lead_id: null, agent_id: null, message: 'm', tenant_id: 't1', telegram_sent: false },
    profiles: [], agents: [], failing: [],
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

  it('owner con scope mine recibe el lead de su propio agente y no el de otro agente', async () => {
    // Dos owners con alcance "mine", cada uno con su ficha de agente, y un
    // tercero con alcance "team". La ficha de otro tenant con el mismo user_id
    // comprueba que también se respeta el filtro de tenant.
    fx.profiles = [owner('o1', '111', 'mine'), owner('o2', '222', 'mine'), owner('o3', '333', 'team')]
    fx.agents = [
      { id: 'a-o1', user_id: 'o1', tenant_id: 't1' },
      { id: 'a-o2', user_id: 'o2', tenant_id: 't1' },
      { id: 'a-ajeno', user_id: 'o1', tenant_id: 't2' },
      { id: 'a-sin-owner', user_id: 'u9', tenant_id: 't1' },
    ]
    send.mockResolvedValue({ ok: true })

    fx.notif = { ...fx.notif!, type: 'hot_lead', agent_id: 'a-o2' }
    await POST(req())
    expect(send.mock.calls.map(c => c[0]).sort()).toEqual(['222', '333'])
    // .in() recibe exactamente los ids de los owners del tenant.
    expect(inCalls).toEqual([{ table: 'agents', column: 'user_id', values: ['o1', 'o2', 'o3'] }])

    send.mockClear()
    fx.notif = { ...fx.notif!, agent_id: 'a-sin-owner' }
    await POST(req())
    // Ningún owner "mine" recibe el lead de un agente que no es suyo.
    expect(send.mock.calls.map(c => c[0])).toEqual(['333'])
  })

  it('loguea las lecturas de destinatarios que fallan y conserva el marcado', async () => {
    const errors = vi.spyOn(console, 'error').mockImplementation(() => {})
    const logged = () => errors.mock.calls.map(c => JSON.parse(String(c[0])) as unknown)
    try {
      fx.notif = { ...fx.notif!, agent_id: 'a1' }
      fx.agents = [{ id: 'a1', user_id: 'u1', tenant_id: 't1' }]
      fx.profiles = [owner('o1', '111')]
      fx.failing = ['agent', 'owners']
      await POST(req())
      expect(logged()).toEqual(expect.arrayContaining([
        { service: 'notifications-dispatch', path: 'recipients_read_failed', query: 'agent', error: 'boom-agent' },
        { service: 'notifications-dispatch', path: 'recipients_read_failed', query: 'owners', error: 'boom-owners' },
      ]))
      // Igual que antes: sin destinatarios legibles, se marca como enviada.
      expect(send).not.toHaveBeenCalled()
      expect(updates.some(u => u.table === 'notifications' && (u.values as { telegram_sent?: boolean }).telegram_sent === true)).toBe(true)

      errors.mockClear()
      fx.failing = ['agent_profile', 'owner_agents']
      fx.profiles = [
        { id: 'u1', telegram_chat_id: '999', telegram_muted: [], telegram_scope: 'team', role: 'agent' },
        owner('o1', '111'),
      ]
      send.mockResolvedValue({ ok: true })
      await POST(req())
      expect(logged()).toEqual(expect.arrayContaining([
        { service: 'notifications-dispatch', path: 'recipients_read_failed', query: 'agent_profile', error: 'boom-agent_profile' },
        { service: 'notifications-dispatch', path: 'recipients_read_failed', query: 'owner_agents', error: 'boom-owner_agents' },
      ]))
      // El owner sigue recibiendo: sin su ficha de agente resuelta, alcance team.
      expect(send.mock.calls.map(c => c[0])).toEqual(['111'])
    } finally {
      errors.mockRestore()
    }
  })
})
