import { beforeEach, describe, expect, it, vi } from 'vitest'

// Mock del admin client: cada consulta registra sus filtros y devuelve lo que
// toca según su forma (conteo head vs lista).
type Q = { head: boolean; filters: [string, ...unknown[]][]; limit?: number; select: string }
const queries: Q[] = []
let counts: Record<string, number> = {}
let rows: Record<string, unknown>[] = []
let failWith: string | null = null

function builder() {
  const q: Q = { head: false, filters: [], select: '' }
  queries.push(q)
  const b: Record<string, unknown> = {
    select: (cols: string, opts?: { head?: boolean }) => { q.select = cols; q.head = !!opts?.head; return b },
    gte: (...a: unknown[]) => { q.filters.push(['gte', ...a]); return b },
    eq: (...a: unknown[]) => { q.filters.push(['eq', ...a]); return b },
    in: (...a: unknown[]) => { q.filters.push(['in', ...a]); return b },
    is: (...a: unknown[]) => { q.filters.push(['is', ...a]); return b },
    order: () => b,
    limit: (n: number) => { q.limit = n; return b },
    then: (res: (v: unknown) => unknown) => {
      if (failWith) return res({ data: null, count: null, error: { message: failWith } })
      if (q.head) {
        const key = q.filters.find(f => f[0] === 'eq')?.[2] as string ?? (q.filters.some(f => f[0] === 'in') ? 'pending' : '')
        return res({ data: null, count: counts[key] ?? 0, error: null })
      }
      return res({ data: rows, count: null, error: null })
    },
  }
  return b
}
vi.mock('@/lib/supabase/admin', () => ({ createAdminClient: () => ({ from: () => builder() }) }))

import { getSignupSummary } from '@/lib/data/signups'

const NOW = new Date('2026-12-02T12:00:00Z')
const row = (over: Record<string, unknown> = {}) => ({
  business_name: 'Casa', email: 'a@example.com', created_at: '2026-12-02T10:00:00Z',
  expires_at: '2026-12-03T10:00:00Z', status: 'pending', error: null, ...over,
})

beforeEach(() => { queries.length = 0; counts = {}; rows = []; failWith = null })

describe('getSignupSummary', () => {
  it('cuenta con head:true en la ventana de 30 días y deja fuera los señuelos de pendientes', async () => {
    counts = { consumed: 4, pending: 2, failed: 1 }
    const s = await getSignupSummary(NOW)
    expect([s.consumed, s.pending, s.failed]).toEqual([4, 2, 1])
    const heads = queries.filter(q => q.head)
    expect(heads).toHaveLength(3)
    for (const q of heads) expect(q.filters).toContainEqual(['gte', 'created_at', '2026-11-02T12:00:00.000Z'])
    const pending = heads.find(q => q.filters.some(f => f[0] === 'in'))!
    expect(pending.filters).toContainEqual(['in', 'status', ['pending', 'processing']])
    expect(pending.filters).toContainEqual(['is', 'error', null])
  })

  it('la lista pide las 50 más recientes, sin consumidas, con columns()', async () => {
    await getSignupSummary(NOW)
    const list = queries.find(q => !q.head)!
    expect(list.limit).toBe(50)
    expect(list.filters).toContainEqual(['in', 'status', ['pending', 'processing', 'failed']])
    expect(list.select).toBe('business_name, email, created_at, expires_at, status, error')
  })

  it('marca caducada sólo lo pendiente o en proceso ya vencido; el señuelo no caduca', async () => {
    rows = [
      row({ expires_at: '2026-12-02T11:00:00Z' }),
      row({ email: 'b@example.com', status: 'processing', expires_at: '2026-12-02T11:59:00Z' }),
      row({ email: 'c@example.com' }),
      row({ email: 'd@example.com', error: 'account_exists', expires_at: '2026-12-01T00:00:00Z' }),
      row({ email: 'e@example.com', status: 'failed', error: 'account_exists', expires_at: '2026-12-01T00:00:00Z' }),
    ]
    const { open } = await getSignupSummary(NOW)
    expect(open.map(o => o.expired)).toEqual([true, true, false, false, false])
    expect(open[3].reason).toBe('Ya tenía cuenta')
    expect(open[4]).toMatchObject({ status: 'failed', reason: 'Ya tenía cuenta' })
  })

  it('traduce códigos conocidos y nunca muestra un error crudo', async () => {
    rows = [
      row({ status: 'failed', error: 'provision_failed' }),
      row({ status: 'failed', error: 'slug_taken' }),
      row({ status: 'failed', error: 'duplicate key value violates constraint "tenants_pkey"' }),
    ]
    const { open } = await getSignupSummary(NOW)
    expect(open.map(o => o.reason)).toEqual(['Falló la creación', 'Dirección ocupada', 'Error'])
  })

  it('un error de la base lanza', async () => {
    failWith = 'boom'
    await expect(getSignupSummary(NOW)).rejects.toThrow('signup_requests: boom')
  })
})
