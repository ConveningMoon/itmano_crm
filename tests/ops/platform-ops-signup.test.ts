import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

// El cron vigila que el registro público de Supabase Auth siga cerrado. Es un
// ajuste del proyecto: si alguien lo reabre, la única señal es esta.

const fetchMock = vi.fn()
const deliver = vi.fn()

vi.mock('@/lib/supabase/admin', () => ({
  createAdminClient: () => ({
    from: () => ({
      insert: async () => ({ error: null }),
      delete: () => ({ lt: async () => ({ error: null }), neq: () => ({ lt: async () => ({ error: null }) }) }),
    }),
    rpc: async () => ({ data: [], error: null }),
  }),
}))
vi.mock('@/lib/data/platform-ops', () => ({
  getPlatformOpsInput: async () => ({
    usage: [], totals: { db_bytes: 0, storage: {}, emails: {}, domains: {}, ai_month: {} },
    settings: [], tenants: [], heartbeats: [], aiSpendSinceBalance: {}, recentAlerts: [],
    aiDailySpend: { anthropic: [] }, waveSpeedBalances: [], anthropicReconcile: [],
  }),
}))
vi.mock('@/lib/services/platform-alerts', () => ({
  deliverPlatformAlerts: (...a: unknown[]) => deliver(...a),
  alertsTelegramText: () => '',
}))
vi.mock('@/lib/services/provider-readings', () => ({
  readWaveSpeedBalance: async () => ({ ok: true, balanceUsd: 1 }),
  readAnthropicBilledDays: async () => ({ ok: true, byDay: {} }),
}))

import { runPlatformOps } from '@/lib/services/platform-ops'

const NOW = new Date('2026-12-02T06:00:00Z')
const settings = (body: unknown, status = 200) => fetchMock.mockResolvedValue(new Response(JSON.stringify(body), { status }))
const authAlerts = () => deliver.mock.calls.flatMap(c => c[1] as { key: string }[]).filter(a => a.key.startsWith('auth.'))

beforeEach(() => {
  fetchMock.mockReset(); deliver.mockReset()
  deliver.mockResolvedValue({ new: 1, delivered: true })
  vi.stubGlobal('fetch', fetchMock)
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'https://ref.supabase.co')
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_ANON_KEY', 'anon-key')
})
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs() })

describe('runPlatformOps · registro público de Auth', () => {
  it('lee /auth/v1/settings con la llave anon y con tiempo límite; cerrado → sin aviso', async () => {
    settings({ disable_signup: true })
    const r = await runPlatformOps(NOW)
    expect(fetchMock).toHaveBeenCalledTimes(1)
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit]
    expect(url).toBe('https://ref.supabase.co/auth/v1/settings')
    expect(init.headers).toEqual({ apikey: 'anon-key' })
    expect(init.signal).toBeInstanceOf(AbortSignal)
    expect(r.warnings).toEqual([])
    expect(authAlerts()).toEqual([])
  })

  it.each([[{ disable_signup: false }], [{}], [null], [{ disable_signup: 'true' }]])(
    '%j → aviso y alerta crítica por Telegram, una al día', async body => {
      settings(body)
      const r = await runPlatformOps(NOW)
      expect(r.errors).toEqual([])
      expect(r.warnings).toEqual([expect.stringContaining('registro público está abierto')])
      expect(authAlerts()).toEqual([expect.objectContaining({ key: 'auth.signup_open', period: '2026-12-02', severity: 'critical' })])
    })

  it.each([
    ['HTTP 500', () => settings({}, 500)],
    ['error de red', () => fetchMock.mockRejectedValue(new Error('fetch failed'))],
    ['respuesta que no es JSON', () => fetchMock.mockResolvedValue(new Response('<html>'))],
    ['sin configuración', () => vi.stubEnv('NEXT_PUBLIC_SUPABASE_ANON_KEY', '')],
  ])('%s → aviso y alerta, sin romper el cron', async (_n, arrange) => {
    arrange()
    const r = await runPlatformOps(NOW)
    expect(r.errors).toEqual([])
    expect(r.purged).toBe(true)
    expect(r.warnings).toEqual([expect.stringContaining('no se pudo comprobar el registro público')])
    expect(authAlerts()).toEqual([expect.objectContaining({ key: 'auth.signup_check_failed', period: '2026-12-02', severity: 'warn' })])
  })
})
