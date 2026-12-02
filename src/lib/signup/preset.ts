// Preselección del formulario de /registro desde la URL. Client-safe: la lee
// el formulario con useSearchParams. Los botones de /planes emiten
// `?plan=<esencial|growth|partner>&ciclo=<mensual|anual>`; también se acepta
// month/year por si el enlace lo arma código que ya habla en BillingCycle.

import { PLAN_ORDER, type BillingCycle, type SubscriptionPlan } from '@/lib/subscriptions'

export type SignupPlan = 'trial' | SubscriptionPlan

const CYCLES: Record<string, BillingCycle> = {
  mensual: 'month',
  month:   'month',
  anual:   'year',
  year:    'year',
}

export function signupPreset(
  plan: string | null | undefined,
  ciclo: string | null | undefined,
): { plan: SignupPlan; cycle: BillingCycle } {
  const p = plan?.trim().toLowerCase() ?? ''
  const c = ciclo?.trim().toLowerCase() ?? ''
  return {
    plan:  (PLAN_ORDER as string[]).includes(p) ? (p as SubscriptionPlan) : 'trial',
    cycle: CYCLES[c] ?? 'month',
  }
}
