import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const fetchMock = vi.fn()
const insert = vi.fn()
const rpc = vi.fn()
const deliver = vi.fn()
const getInput = vi.fn()

vi.mock('@/lib/supabase/admin', () => ({
  createAdminClient: () => ({
    from: () => ({ insert: (r: unknown) => insert(r), delete: () => ({ lt: async () => ({ error: null }) }) }),
    rpc: (...a: unknown[]) => rpc(...a),
  }),
}))
vi.mock('@/lib/data/platform-ops', () => ({ getPlatformOpsInput: () => getInput() }))
vi.mock('@/lib/services/platform-alerts', () => ({
  deliverPlatformAlerts: (...a: unknown[]) => deliver(...a),
  alertsTelegramText: () => '',
}))
vi.mock('next/server', () => ({ after: (cb: () => unknown) => { void cb() } }))

import { readWaveSpeedBalance, readAnthropicBilledDay } from '@/lib/services/provider-readings'
import { runPlatformOps } from '@/lib/services/platform-ops'

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status })
const ADMIN = 'sk-ant-admin01-SECRETSECRET123'
const WS = 'ws_SECRETSECRET456'

beforeEach(() => {
  fetchMock.mockReset(); insert.mockReset(); rpc.mockReset(); deliver.mockReset(); getInput.mockReset()
  vi.stubGlobal('fetch', fetchMock)
  vi.stubEnv('ANTHROPIC_ADMIN_API_KEY', ADMIN)
  vi.stubEnv('WAVESPEED_API_KEY', WS)
  insert.mockResolvedValue({ error: null })
  deliver.mockResolvedValue({ new: 0, delivered: null })
  getInput.mockResolvedValue({
    usage: [], totals: { db_bytes: 0, storage: {}, emails: {}, domains: {}, ai_month: {} },
    settings: [], tenants: [], heartbeats: [], aiSpendSinceBalance: {}, recentAlerts: [],
    aiDailySpend: { anthropic: [] }, waveSpeedBalances: [], anthropicReconcile: [],
  })
})
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs() })

describe('readWaveSpeedBalance', () => {
  it('lee data.balance', async () => {
    fetchMock.mockResolvedValue(json({ code: 200, data: { balance: 12.5 } }))
    expect(await readWaveSpeedBalance()).toEqual({ ok: true, balanceUsd: 12.5 })
    const [url, init] = fetchMock.mock.calls[0]
    expect(url).toBe('https://api.wavespeed.ai/api/v3/balance')
    expect(init.headers.Authorization).toBe(`Bearer ${WS}`)
  })
  it('sin llave', async () => {
    vi.stubEnv('WAVESPEED_API_KEY', '')
    expect(await readWaveSpeedBalance()).toEqual({ ok: false, reason: 'sin_llave' })
    expect(fetchMock).not.toHaveBeenCalled()
  })
  it('error HTTP y forma inesperada', async () => {
    fetchMock.mockResolvedValue(json({ message: 'boom' }, 500))
    expect((await readWaveSpeedBalance()).ok).toBe(false)
    fetchMock.mockResolvedValue(json({ data: { balance: 'x' } }))
    expect((await readWaveSpeedBalance()).ok).toBe(false)
  })
  it('la llave no aparece en errores aunque el proveedor la repita', async () => {
    fetchMock.mockResolvedValue(new Response(`bad key ${WS}`, { status: 401 }))
    expect(JSON.stringify(await readWaveSpeedBalance())).not.toContain(WS)
  })
})

describe('readAnthropicBilledDay', () => {
  it('suma amount (centavos) del día y lo pasa a USD', async () => {
    fetchMock.mockResolvedValue(json({
      data: [{ starting_at: '2026-11-28T00:00:00Z', ending_at: '2026-11-29T00:00:00Z',
        results: [{ amount: '150.5', currency: 'USD' }, { amount: '49.5', currency: 'USD' }] }],
      has_more: false,
    }))
    expect(await readAnthropicBilledDay('2026-11-28')).toEqual({ ok: true, costUsd: 2 })
    const [url, init] = fetchMock.mock.calls[0]
    expect(String(url)).toContain('/v1/organizations/cost_report')
    expect(String(url)).toContain('starting_at=2026-11-28T00%3A00%3A00Z')
    expect(String(url)).toContain('ending_at=2026-11-29T00%3A00%3A00Z')
    expect(init.headers['x-api-key']).toBe(ADMIN)
  })
  it('día sin resultados es 0', async () => {
    fetchMock.mockResolvedValue(json({ data: [], has_more: false }))
    expect(await readAnthropicBilledDay('2026-11-28')).toEqual({ ok: true, costUsd: 0 })
  })
  it('sin llave Admin', async () => {
    vi.stubEnv('ANTHROPIC_ADMIN_API_KEY', '')
    expect(await readAnthropicBilledDay('2026-11-28')).toEqual({ ok: false, reason: 'sin_llave' })
    expect(fetchMock).not.toHaveBeenCalled()
  })
  it('error HTTP sin filtrar la llave', async () => {
    fetchMock.mockResolvedValue(new Response(`invalid x-api-key ${ADMIN}`, { status: 401 }))
    const r = await readAnthropicBilledDay('2026-11-28')
    expect(r.ok).toBe(false)
    expect(JSON.stringify(r)).not.toContain(ADMIN)
  })
  it('fallo de red sin filtrar la llave', async () => {
    fetchMock.mockRejectedValue(new Error(`fetch failed ${ADMIN}`))
    const r = await readAnthropicBilledDay('2026-11-28')
    expect(r.ok).toBe(false)
    expect(JSON.stringify(r)).not.toContain(ADMIN)
  })
})

describe('runPlatformOps con lecturas', () => {
  const now = new Date('2026-11-29T06:00:00Z')
  it('guarda las filas y no marca errores', async () => {
    fetchMock.mockImplementation(async (url: string) =>
      String(url).includes('wavespeed') ? json({ data: { balance: 9 } })
        : json({ data: [{ results: [{ amount: '300' }] }], has_more: false }))
    rpc.mockResolvedValue({ data: [{ day: '2026-11-28', cost_usd: 2.5 }], error: null })
    const r = await runPlatformOps(now)
    expect(r.errors).toEqual([])
    expect(r.warnings).toEqual([])
    const rows = insert.mock.calls.flatMap(c => c[0] as { provider: string; metric: string; account: string | null; value: number }[])
    expect(rows).toContainEqual(expect.objectContaining({ provider: 'wavespeed', metric: 'balance_usd', value: 9, unit: 'usd' }))
    expect(rows).toContainEqual(expect.objectContaining({ provider: 'anthropic', metric: 'billed_usd_day', account: '2026-11-28', value: 3 }))
    expect(rows).toContainEqual(expect.objectContaining({ provider: 'anthropic', metric: 'recorded_usd_day', account: '2026-11-28', value: 2.5 }))
    expect(rpc).toHaveBeenCalledWith('ai_daily_spend', { p_provider: 'anthropic', p_days: 1 })
  })
  it('lectura fallida va a warnings, no a errors', async () => {
    fetchMock.mockResolvedValue(json({}, 500))
    rpc.mockResolvedValue({ data: [], error: null })
    const r = await runPlatformOps(now)
    expect(r.errors).toEqual([])
    expect(r.warnings.length).toBeGreaterThan(0)
    expect(r.warnings.join(' ')).not.toContain(ADMIN)
  })
  it('sin llave Admin sólo una línea de aviso', async () => {
    vi.stubEnv('ANTHROPIC_ADMIN_API_KEY', '')
    fetchMock.mockResolvedValue(json({ data: { balance: 1 } }))
    rpc.mockResolvedValue({ data: [], error: null })
    const r = await runPlatformOps(now)
    expect(r.warnings.filter(w => w.startsWith('anthropic'))).toHaveLength(1)
  })
})
