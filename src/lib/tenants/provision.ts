import type { createAdminClient } from '@/lib/supabase/admin'
import { TRIAL } from '@/lib/plans'
import { initialAiBudgetUsd } from '@/lib/services/ai-budget'
import type { SubscriptionPlan } from '@/lib/subscriptions'
import { DEFAULT_TENANT_PRIMARY_COLOR } from '@/lib/tenants/defaults'

type AdminDb = ReturnType<typeof createAdminClient>

export interface ProvisionTenantInput {
  name: string
  slug: string
  primaryColor?: string
  plan: SubscriptionPlan
  startTrial: boolean
  ownerUserId?: string
  signupRequestId?: string
}

export type ProvisionTenantResult =
  | { ok: true; tenantId: string }
  | {
      ok: false
      error: 'slug_taken' | 'unknown'
      message: string
      /** La base respondió que falló: no se creó nada. false = no se sabe. */
      definite: boolean
    }

// Un SQLSTATE es respuesta de Postgres: la transacción abortó. Se exige su forma
// porque un corte de red también trae `code` (ECONNRESET, EPIPE).
const SQLSTATE = /^(?:[0-9][0-9A-Z]|F0|HV|P0|XX)[0-9A-Z]{3}$/
// Conexión caída, servidor apagándose o commit sin confirmar: pudo aplicarse.
const AMBIGUOUS_SQLSTATE = /^(?:08|57P|40003)/

function isDefiniteFailure(code: string | undefined): boolean {
  return !!code && SQLSTATE.test(code) && !AMBIGUOUS_SQLSTATE.test(code)
}

/**
 * Alta atómica de un tenant (tenant, suscripción, etiquetas y, si se indica,
 * dueño y cierre de la solicitud de registro) en una sola transacción de
 * Postgres. La comparten el Centro de control y el registro autoservicio.
 */
export async function provisionTenant(db: AdminDb, input: ProvisionTenantInput): Promise<ProvisionTenantResult> {
  // La función SQL escribe `p_plan` tal cual en subscriptions, y ahí no existe
  // el plan 'trial': la prueba corre sobre el plan de TRIAL.
  const plan = input.startTrial ? TRIAL.plan : input.plan
  const { data, error } = await db.rpc('provision_tenant', {
    p_id: `tenant-${input.slug}`,
    p_name: input.name,
    p_slug: input.slug,
    p_color: input.primaryColor ?? DEFAULT_TENANT_PRIMARY_COLOR,
    p_plan: plan,
    p_trial: input.startTrial,
    p_ai_budget: initialAiBudgetUsd(input.plan, input.startTrial),
    p_owner_user_id: input.ownerUserId ?? null,
    p_signup_request_id: input.signupRequestId ?? null,
  })
  if (error) {
    return {
      ok: false,
      error: error.message.includes('slug_taken') ? 'slug_taken' : 'unknown',
      message: error.message,
      definite: isDefiniteFailure(error.code),
    }
  }
  return { ok: true, tenantId: data as string }
}
