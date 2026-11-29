import { describe, expect, it } from 'vitest'
import {
  AI_BALANCE_LOW_DAYS, AI_BALANCE_LOW_USD,
  averageDailyDrop, averageDailySpend, daysLeft, isBalanceLow,
} from '@/lib/ops/ai-balance'

describe('umbrales de saldo bajo', () => {
  it('son $5 y 3 días', () => {
    expect(AI_BALANCE_LOW_USD).toBe(5)
    expect(AI_BALANCE_LOW_DAYS).toBe(3)
  })
})

describe('averageDailySpend', () => {
  it('promedia el costo de los días', () => {
    expect(averageDailySpend([
      { day: '2026-11-01', cost_usd: 1 },
      { day: '2026-11-02', cost_usd: 2 },
      { day: '2026-11-03', cost_usd: 3 },
    ])).toBe(2)
  })
  it('cuenta los días sin gasto como cero', () => {
    expect(averageDailySpend([
      { day: '2026-11-01', cost_usd: 4 },
      { day: '2026-11-02', cost_usd: 0 },
    ])).toBe(2)
  })
  it('lista vacía es null', () => {
    expect(averageDailySpend([])).toBeNull()
  })
})

describe('averageDailyDrop', () => {
  it('promedia las bajadas entre fotos', () => {
    expect(averageDailyDrop([
      { captured_at: '2026-11-01T00:00:00Z', balance_usd: 20 },
      { captured_at: '2026-11-02T00:00:00Z', balance_usd: 18 },
      { captured_at: '2026-11-03T00:00:00Z', balance_usd: 16 },
    ])).toBe(2)
  })
  it('ignora subidas por recarga (no cuentan como cero)', () => {
    expect(averageDailyDrop([
      { captured_at: '2026-11-01T00:00:00Z', balance_usd: 20 },
      { captured_at: '2026-11-02T00:00:00Z', balance_usd: 18 },
      { captured_at: '2026-11-03T00:00:00Z', balance_usd: 25 },
      { captured_at: '2026-11-04T00:00:00Z', balance_usd: 23 },
    ])).toBe(2)
  })
  it('ordena por captured_at antes de calcular', () => {
    expect(averageDailyDrop([
      { captured_at: '2026-11-02T00:00:00Z', balance_usd: 18 },
      { captured_at: '2026-11-01T00:00:00Z', balance_usd: 20 },
    ])).toBe(2)
  })
  it('con menos de 2 fotos es null', () => {
    expect(averageDailyDrop([])).toBeNull()
    expect(averageDailyDrop([{ captured_at: '2026-11-01T00:00:00Z', balance_usd: 20 }])).toBeNull()
  })
  it('sólo subidas no deja pares válidos: null', () => {
    expect(averageDailyDrop([
      { captured_at: '2026-11-01T00:00:00Z', balance_usd: 10 },
      { captured_at: '2026-11-02T00:00:00Z', balance_usd: 30 },
    ])).toBeNull()
  })
})

describe('daysLeft', () => {
  it('saldo entre ritmo diario', () => {
    expect(daysLeft(6, 2)).toBe(3)
  })
  it('sin ritmo o ritmo cero es null', () => {
    expect(daysLeft(6, null)).toBeNull()
    expect(daysLeft(6, 0)).toBeNull()
  })
  it('saldo negativo no da días negativos', () => {
    expect(daysLeft(-1, 2)).toBe(0)
  })
})

describe('isBalanceLow', () => {
  it('alerta por monto bajo aunque no haya ritmo', () => {
    expect(isBalanceLow(4.99, null)).toBe(true)
  })
  it('alerta por pocos días restantes', () => {
    expect(isBalanceLow(10, 2.9)).toBe(true)
  })
  it('3 días exactos no alerta', () => {
    expect(isBalanceLow(10, 3)).toBe(false)
  })
  it('sin ritmo sólo alerta por monto', () => {
    expect(isBalanceLow(6, null)).toBe(false)
  })
  it('exactamente $5 no es bajo', () => {
    expect(isBalanceLow(5, null)).toBe(false)
  })
})
