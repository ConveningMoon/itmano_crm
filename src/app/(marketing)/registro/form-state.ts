// Estado del formulario de /registro, puro para probarlo sin navegador.
//
// Con cacheComponents, Next oculta la página con <Activity> al navegar y la
// vuelve a mostrar con el mismo estado aunque cambien los search params
// (node_modules/next/dist/docs/01-app/02-guides/preserving-ui-state.md). Por
// eso el plan de la URL no se copia al estado: se deriva en cada render, y la
// elección manual sólo vale para la URL en la que se hizo.

import type { BillingCycle } from '@/lib/subscriptions'
import type { SignupPlan } from '@/lib/signup/preset'
import type { SignupResult } from '@/lib/signup/request'

export type FieldErrors = NonNullable<Extract<SignupResult, { ok: false }>['fieldErrors']>

export interface PlanChoice {
  plan:  SignupPlan
  cycle: BillingCycle
}

export interface SignupFormState {
  businessName: string
  email:        string
  slug:         string
  slugTouched:  boolean
  acceptTerms:  boolean
  /** Elección manual y la URL (presetKey) para la que se hizo. */
  override:     (PlanChoice & { key: string }) | null
  errors:       FieldErrors
  formError:    string | null
  sentTo:       string | null
}

export const INITIAL_FORM: SignupFormState = {
  businessName: '',
  email:        '',
  slug:         '',
  slugTouched:  false,
  acceptTerms:  false,
  override:     null,
  errors:       {},
  formError:    null,
  sentTo:       null,
}

export function presetKey(preset: PlanChoice): string {
  return `${preset.plan}|${preset.cycle}`
}

export function effectiveChoice(preset: PlanChoice, override: SignupFormState['override']): PlanChoice {
  return override && override.key === presetKey(preset)
    ? { plan: override.plan, cycle: override.cycle }
    : { plan: preset.plan, cycle: preset.cycle }
}

type Action =
  | { type: 'patch'; patch: Partial<SignupFormState> }
  | { type: 'clearErrors'; fields: (keyof FieldErrors)[] }
  | { type: 'hidden' }

export function signupFormReducer(state: SignupFormState, action: Action): SignupFormState {
  switch (action.type) {
    case 'patch':
      return { ...state, ...action.patch }
    case 'clearErrors': {
      const errors = { ...state.errors }
      for (const field of action.fields) delete errors[field]
      return { ...state, errors }
    }
    // La página se ocultó: tras el éxito se empieza de cero; si no, se conserva
    // lo escrito pero no el plan elegido a mano ni los mensajes de error.
    case 'hidden':
      return state.sentTo ? INITIAL_FORM : { ...state, override: null, errors: {}, formError: null }
  }
}
