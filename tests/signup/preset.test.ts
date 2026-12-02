import { describe, it, expect } from 'vitest'
import { signupPreset } from '@/lib/signup/preset'

describe('signupPreset (?plan=&ciclo= de /registro)', () => {
  it('sin parámetros: prueba y mensual', () => {
    expect(signupPreset(null, null)).toEqual({ plan: 'trial', cycle: 'month' })
  })

  it('plan de pago con ciclo en español', () => {
    expect(signupPreset('growth', 'anual')).toEqual({ plan: 'growth', cycle: 'year' })
    expect(signupPreset('esencial', 'mensual')).toEqual({ plan: 'esencial', cycle: 'month' })
  })

  it('acepta también month/year', () => {
    expect(signupPreset('partner', 'year')).toEqual({ plan: 'partner', cycle: 'year' })
    expect(signupPreset('partner', 'month')).toEqual({ plan: 'partner', cycle: 'month' })
  })

  it('ignora valores desconocidos', () => {
    expect(signupPreset('enterprise', 'semanal')).toEqual({ plan: 'trial', cycle: 'month' })
    expect(signupPreset('GROWTH', 'ANUAL')).toEqual({ plan: 'growth', cycle: 'year' })
  })
})
