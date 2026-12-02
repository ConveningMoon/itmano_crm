import { describe, it, expect } from 'vitest'
import { effectiveChoice, INITIAL_FORM, presetKey, signupFormReducer } from '@/app/(marketing)/registro/form-state'
import { signupPreset } from '@/lib/signup/preset'

// Con cacheComponents la página se oculta con <Activity> en vez de desmontarse:
// el estado sobrevive a la navegación. Estas reglas evitan enviar un plan viejo.

const growth = signupPreset('growth', 'anual')
const partner = signupPreset('partner', 'mensual')

describe('effectiveChoice', () => {
  it('sin elección manual manda la URL', () => {
    expect(effectiveChoice(growth, null)).toEqual({ plan: 'growth', cycle: 'year' })
  })

  it('/planes → Growth → atrás → Partner: cambia aunque hubiera elección manual', () => {
    const override = { key: presetKey(growth), plan: 'esencial' as const, cycle: 'month' as const }
    expect(effectiveChoice(growth, override)).toEqual({ plan: 'esencial', cycle: 'month' })
    expect(effectiveChoice(partner, override)).toEqual({ plan: 'partner', cycle: 'month' })
  })

  it('un cambio sólo de ciclo también manda', () => {
    const override = { key: presetKey(growth), plan: 'growth' as const, cycle: 'year' as const }
    expect(effectiveChoice(signupPreset('growth', 'mensual'), override)).toEqual({ plan: 'growth', cycle: 'month' })
  })
})

describe('signupFormReducer', () => {
  const draft = { ...INITIAL_FORM, businessName: 'Sol', email: 'a@example.com', acceptTerms: true }

  it('al ocultarse sin enviar conserva el borrador y olvida la elección manual', () => {
    const state = { ...draft, override: { key: presetKey(growth), plan: 'esencial' as const, cycle: 'month' as const } }
    const next = signupFormReducer(state, { type: 'hidden' })
    expect(next).toEqual({ ...draft, override: null })
    // Volver a pulsar "Elegir Growth" (misma URL) vuelve a Growth.
    expect(effectiveChoice(growth, next.override)).toEqual({ plan: 'growth', cycle: 'year' })
  })

  it('al ocultarse tras el éxito vuelve al formulario vacío', () => {
    expect(signupFormReducer({ ...draft, sentTo: 'a@example.com' }, { type: 'hidden' })).toEqual(INITIAL_FORM)
  })

  it('al ocultarse limpia errores viejos', () => {
    const next = signupFormReducer({ ...draft, formError: 'x', errors: { slug: 'y' } }, { type: 'hidden' })
    expect(next).toEqual(draft)
  })

  it('patch cambia sólo lo indicado', () => {
    expect(signupFormReducer(draft, { type: 'patch', patch: { slug: 'sol' } })).toEqual({ ...draft, slug: 'sol' })
  })
})
