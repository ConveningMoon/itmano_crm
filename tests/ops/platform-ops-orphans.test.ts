import { beforeEach, describe, expect, it, vi } from 'vitest'

// El paso de huérfanos de runPlatformOps: registra conteo y bytes, y si falla
// es aviso (warnings), nunca error: el latido del cron no se pone en rojo.

const insert = vi.fn()
const rpc = vi.fn()
const neq = vi.fn()
const purgeSignups = vi.fn()

vi.mock('@/lib/supabase/admin', () => ({
  createAdminClient: () => ({
    from: () => ({
      insert: (r: unknown) => insert(r),
      delete: () => ({
        lt: async () => ({ error: null }),
        neq: (...a: unknown[]) => { neq(...a); return { lt: (...b: unknown[]) => purgeSignups(...b) } },
      }),
    }),
    rpc: (...a: unknown[]) => rpc(...a),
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
  deliverPlatformAlerts: async () => ({ new: 0, delivered: null }),
  alertsTelegramText: () => '',
}))
// Lecturas externas fuera de juego: sus avisos no son los de este test.
vi.mock('@/lib/services/provider-readings', () => ({
  readWaveSpeedBalance: async () => ({ ok: true, balanceUsd: 1 }),
  readAnthropicBilledDays: async () => ({ ok: true, byDay: {} }),
}))

vi.mock('@/lib/services/auth-settings', () => ({ readSignupSetting: async () => ({ ok: true, disabled: true }) }))

import { runPlatformOps } from '@/lib/services/platform-ops'

const orphanRpc = (impl: () => unknown) => rpc.mockImplementation(async (fn: string) =>
  fn === 'refresh_storage_orphans' ? impl() : { data: [], error: null })

beforeEach(() => {
  insert.mockReset(); rpc.mockReset(); neq.mockReset(); purgeSignups.mockReset()
  purgeSignups.mockResolvedValue({ error: null })
  insert.mockResolvedValue({ error: null })
})

describe('runPlatformOps · huérfanos', () => {
  it('registra conteo y bytes de refresh_storage_orphans', async () => {
    orphanRpc(() => ({ data: [{ orphans: 61, bytes: '25165824' }], error: null }))
    const r = await runPlatformOps(new Date('2026-12-01T06:00:00Z'))
    expect(rpc).toHaveBeenCalledWith('refresh_storage_orphans')
    expect(r.orphans).toEqual({ count: 61, bytes: 25165824 })
    expect(r.errors).toEqual([])
    expect(r.warnings).toEqual([])
  })

  it('un error de la RPC es aviso, no error', async () => {
    orphanRpc(() => ({ data: null, error: { message: 'statement timeout' } }))
    const r = await runPlatformOps(new Date('2026-12-01T06:00:00Z'))
    expect(r.orphans).toBeNull()
    expect(r.errors).toEqual([])
    expect(r.warnings).toEqual(['storage_orphans: detección no disponible (statement timeout)'])
    expect(r.purged).toBe(true)
  })

  it('una excepción también es aviso', async () => {
    orphanRpc(() => { throw new Error('fetch failed') })
    const r = await runPlatformOps(new Date('2026-12-01T06:00:00Z'))
    expect(r.errors).toEqual([])
    expect(r.warnings).toHaveLength(1)
    expect(r.warnings[0]).toContain('fetch failed')
  })
})

describe('runPlatformOps · purga de registros', () => {
  it('borra lo no consumido con más de 30 días y un fallo es aviso', async () => {
    orphanRpc(() => ({ data: [{ orphans: 0, bytes: 0 }], error: null }))
    const ok = await runPlatformOps(new Date('2026-12-01T06:00:00Z'))
    expect(neq).toHaveBeenCalledWith('status', 'consumed')
    expect(purgeSignups).toHaveBeenCalledWith('created_at', '2026-11-01T06:00:00.000Z')
    expect(ok.warnings).toEqual([])

    purgeSignups.mockResolvedValue({ error: { message: 'permission denied' } })
    const bad = await runPlatformOps(new Date('2026-12-01T06:00:00Z'))
    expect(bad.errors).toEqual([])
    expect(bad.warnings).toEqual(['signup_requests: purga no disponible (permission denied)'])
    expect(bad.purged).toBe(true)
  })
})
