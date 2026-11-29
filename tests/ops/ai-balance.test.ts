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
  it('descarta días con costo NaN', () => {
    expect(averageDailySpend([
      { day: '2026-11-01', cost_usd: 4 },
      { day: '2026-11-02', cost_usd: NaN },
    ])).toBe(4)
  })
  it('sólo NaN es null', () => {
    expect(averageDailySpend([{ day: '2026-11-01', cost_usd: NaN }])).toBeNull()
  })
})

describe('averageDailyDrop', () => {
  it('promedia la bajada por día entre fotos diarias', () => {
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
  it('fotos separadas 2 días: bajada 4 da 2 por día, no 4', () => {
    expect(averageDailyDrop([
      { captured_at: '2026-11-01T00:00:00Z', balance_usd: 20 },
      { captured_at: '2026-11-03T00:00:00Z', balance_usd: 16 },
    ])).toBe(2)
  })
  it('par con el mismo instante se descarta', () => {
    expect(averageDailyDrop([
      { captured_at: '2026-11-01T00:00:00Z', balance_usd: 20 },
      { captured_at: '2026-11-01T00:00:00Z', balance_usd: 15 },
      { captured_at: '2026-11-02T00:00:00Z', balance_usd: 13 },
    ])).toBe(2)
  })
  it('ordena por captured_at antes de calcular (varios pares desordenados)', () => {
    expect(averageDailyDrop([
      { captured_at: '2026-11-03T00:00:00Z', balance_usd: 16 },
      { captured_at: '2026-11-01T00:00:00Z', balance_usd: 20 },
      { captured_at: '2026-11-04T00:00:00Z', balance_usd: 25 },
      { captured_at: '2026-11-02T00:00:00Z', balance_usd: 18 },
    ])).toBe(2)
  })
  it('ignora fotos con saldo NaN o fecha no parseable', () => {
    expect(averageDailyDrop([
      { captured_at: '2026-11-01T00:00:00Z', balance_usd: 20 },
      { captured_at: '2026-11-02T00:00:00Z', balance_usd: NaN },
      { captured_at: '2026-11-03T00:00:00Z', balance_usd: 16 },
      { captured_at: 'no-es-fecha', balance_usd: 10 },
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
