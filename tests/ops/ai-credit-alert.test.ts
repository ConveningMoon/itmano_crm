import { beforeEach, describe, expect, it, vi } from 'vitest'

const deliver = vi.fn()
vi.mock('@/lib/services/platform-alerts', () => ({ deliverPlatformAlerts: (...a: unknown[]) => deliver(...a) }))
vi.mock('@/lib/supabase/admin', () => ({ createAdminClient: () => ({}) }))
let afterImpl: (cb: () => unknown) => void = cb => { void cb() }
vi.mock('next/server', () => ({ after: (cb: () => unknown) => afterImpl(cb) }))

import { creditAlertCandidate, reportAiCreditError } from '@/lib/services/ai-credit-alert'

beforeEach(() => {
  deliver.mockReset()
  afterImpl = cb => { void cb() }
})
const flush = () => new Promise(r => setTimeout(r, 0))

describe('creditAlertCandidate', () => {
  it('clave, periodo y severidad exactos', () => {
    const c = creditAlertCandidate('anthropic', 'credit balance too low', new Date('2026-11-29T10:05:00Z'))
    expect(c.key).toBe('ai_credit_error.anthropic')
    expect(c.period).toBe('2026-11-29T10')
    expect(c.severity).toBe('critical')
    expect(c.message).toContain('credit balance too low')
  })
  it('dedupe por hora', () => {
    const a = creditAlertCandidate('wavespeed', 'x', new Date('2026-11-29T10:05:00Z')).period
    const b = creditAlertCandidate('wavespeed', 'x', new Date('2026-11-29T10:55:00Z')).period
    const c = creditAlertCandidate('wavespeed', 'x', new Date('2026-11-29T11:00:00Z')).period
    expect(a).toBe(b)
    expect(c).not.toBe(a)
  })
  it('recorta el detalle a 200 caracteres', () => {
    const c = creditAlertCandidate('anthropic', 'a'.repeat(500), new Date())
    expect(c.message).not.toContain('a'.repeat(201))
  })
  it('nunca incluye llaves ni tokens', () => {
    const c = creditAlertCandidate('anthropic', 'bad key sk-ant-api03-ABCdef123_456 and Bearer abc.def-123', new Date())
    expect(c.message).not.toMatch(/sk-ant|abc\.def/)
  })
  it('redacta el valor exacto de las llaves del entorno', () => {
    vi.stubEnv('WAVESPEED_API_KEY', 'wsk_live_ABCDEF123456')
    vi.stubEnv('ANTHROPIC_ADMIN_API_KEY', 'admin-key-98765432')
    const c = creditAlertCandidate('wavespeed', 'rejected wsk_live_ABCDEF123456 / admin-key-98765432', new Date())
    expect(c.message).not.toContain('wsk_live_ABCDEF123456')
    expect(c.message).not.toContain('admin-key-98765432')
    vi.unstubAllEnvs()
  })
  it('no redacta valores de entorno cortos (<8)', () => {
    vi.stubEnv('WAVESPEED_API_KEY', 'abc')
    const c = creditAlertCandidate('wavespeed', 'sin saldo abc', new Date())
    expect(c.message).toContain('sin saldo abc')
    vi.unstubAllEnvs()
  })
  it('redacta "api key: valor" y "token=valor"', () => {
    const c = creditAlertCandidate('wavespeed', 'bad api_key: zzz999 and token=qqq111 end', new Date())
    expect(c.message).not.toMatch(/zzz999|qqq111/)
    expect(c.message).toContain('end')
  })
})

describe('reportAiCreditError', () => {
  it('entrega la alerta crítica vía after()', async () => {
    deliver.mockResolvedValue({ new: 1, delivered: true })
    reportAiCreditError('anthropic', 'sin crédito')
    await flush()
    expect(deliver).toHaveBeenCalledTimes(1)
    expect(deliver.mock.calls[0][1][0]).toMatchObject({ key: 'ai_credit_error.anthropic', severity: 'critical' })
  })
  it('no lanza aunque el envío falle', async () => {
    deliver.mockRejectedValue(new Error('telegram caído'))
    expect(() => reportAiCreditError('wavespeed', 'x')).not.toThrow()
    await flush()
  })
  it('no lanza si after() lanza (fuera de un request)', async () => {
    afterImpl = () => { throw new Error('outside request scope') }
    deliver.mockResolvedValue({ new: 0, delivered: null })
    expect(() => reportAiCreditError('anthropic', 'x')).not.toThrow()
    await flush()
    expect(deliver).toHaveBeenCalledTimes(1)
  })
})
