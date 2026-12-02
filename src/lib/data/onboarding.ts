import 'server-only'
import { createAdminClient } from '@/lib/supabase/admin'
import { columns } from '@/lib/supabase/columns'
import { getSubscription } from '@/lib/data/subscriptions'
import { getTagSequenceCoverageStrict } from '@/lib/data/tag-sequences'
import { getTenantRow } from '@/lib/data/tenants'
import { tagMatrix } from '@/lib/emails/tag-matrix'
import type { OnboardingData } from '@/lib/onboarding/steps'

const AGENT_COLUMNS   = columns('agents', ['id'])
const PROFILE_COLUMNS = columns('user_profiles', ['telegram_chat_id'])
const CHANNEL_COLUMNS = columns('acquisition_channels', ['id'])
const LEAD_COLUMNS    = columns('leads', ['id'])
// Los envíos se filtran por el canal con un join: así van en la misma ola que
// los canales, sin esperar sus ids.
const SUBMISSION_COLUMNS =
  `${columns('form_submissions', ['id'])}, acquisition_channels!inner(${CHANNEL_COLUMNS})`

// Las fuentes que son "tu web". El canal automático de newsletter no cuenta.
const WEB_CHANNEL_TYPES = ['lead_magnet', 'event', 'contact_form']

const COUNT = { count: 'exact', head: true } as const

/**
 * Lo que necesita el checklist "Configura tu cuenta", en una sola ola. La fila
 * del tenant y la suscripción salen de los getters con cache() que el shell ya
 * pide en el mismo request.
 *
 * Lanza si falla una lectura de la que sale un paso: marcarlo hecho o pendiente
 * por un error sería falso, y con todos hechos la tarjeta se oculta para
 * siempre. Quien la llama lo registra y no pinta nada. La suscripción es la
 * excepción: sólo cambia el texto del paso de equipo, y getSubscription devuelve
 * null tanto sin fila como ante un error, así que en los dos casos se usa el
 * texto de Esencial.
 */
export async function getOnboardingData(tenantId: string, userId: string): Promise<OnboardingData> {
  const db = createAdminClient()

  const [tenant, subscription, agents, profile, channels, submissions, leads, coverage] = await Promise.all([
    getTenantRow(tenantId),
    getSubscription(tenantId),
    db.from('agents').select(AGENT_COLUMNS, COUNT).eq('tenant_id', tenantId).eq('active', true),
    db.from('user_profiles').select(PROFILE_COLUMNS).eq('id', userId).eq('tenant_id', tenantId).maybeSingle(),
    db.from('acquisition_channels').select(CHANNEL_COLUMNS, COUNT)
      .eq('tenant_id', tenantId).in('channel_type', WEB_CHANNEL_TYPES).is('archived_at', null),
    db.from('form_submissions').select(SUBMISSION_COLUMNS, COUNT)
      .eq('tenant_id', tenantId)
      .in('acquisition_channels.channel_type', WEB_CHANNEL_TYPES)
      .is('acquisition_channels.archived_at', null),
    db.from('leads').select(LEAD_COLUMNS, COUNT).eq('tenant_id', tenantId),
    getTagSequenceCoverageStrict(tenantId),
  ])

  if (!tenant) throw new Error('tenant_row_missing')
  for (const res of [agents, profile, channels, submissions, leads]) {
    if (res.error) throw new Error(res.error.message)
  }
  // Un HEAD que falla sin cuerpo puede llegar sin error y sin número.
  for (const res of [agents, channels, submissions, leads]) {
    if (res.count === null) throw new Error('count_missing')
  }

  return {
    dismissed:        !!tenant.onboarding_dismissed_at,
    plan:             subscription?.plan ?? 'esencial',
    isTrial:          subscription?.status === 'trial',
    hasLogo:          !!tenant.logo_url,
    hasAreas:         (tenant.primary_areas ?? []).some(a => a.trim() !== ''),
    hasPostalAddress: !!tenant.postal_address?.trim(),
    activeAgents:     agents.count ?? 0,
    ownerTelegram:    !!(profile.data as unknown as { telegram_chat_id: string | null } | null)?.telegram_chat_id,
    webChannels:      channels.count ?? 0,
    webSubmissions:   submissions.count ?? 0,
    leads:            leads.count ?? 0,
    missingSequences: tagMatrix(coverage).missing,
  }
}

/**
 * Oculta la tarjeta del tenant, una sola vez: si ya tiene fecha se conserva.
 * Devuelve el mensaje del error (ya registrado) o null.
 */
export async function stampOnboardingDismissed(tenantId: string): Promise<string | null> {
  const { error } = await createAdminClient()
    .from('tenants')
    .update({ onboarding_dismissed_at: new Date().toISOString() })
    .eq('id', tenantId)
    .is('onboarding_dismissed_at', null)
  if (!error) return null
  console.error(JSON.stringify({ service: 'onboarding', step: 'dismiss', tenant_id: tenantId, error: error.message }))
  return error.message
}
