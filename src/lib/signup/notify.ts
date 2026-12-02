import 'server-only'
import { PLANS } from '@/lib/plans'
import { envPrefix } from '@/lib/services/platform-alerts'
import { superAdminChatIds } from '@/lib/services/platform-requests'
import { sendTelegramMessage } from '@/lib/services/telegram'
import { createAdminClient } from '@/lib/supabase/admin'
import { BILLING_CYCLE_LABELS, type BillingCycle } from '@/lib/subscriptions'
import type { SignupPlan } from './preset'

// Aviso de cada alta a los super_admin.

function esc(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
}

export function signupTelegramText(r: {
  businessName: string
  slug:         string
  email:        string
  plan:         SignupPlan
  cycle:        BillingCycle | null
}): string {
  const choice = r.plan === 'trial'
    ? 'Prueba'
    : [PLANS[r.plan].label, r.cycle && BILLING_CYCLE_LABELS[r.cycle].toLowerCase()].filter(Boolean).join(' ')
  return `${envPrefix()}Nueva alta: ${esc(r.businessName)} (${esc(r.slug)}) · eligió ${choice} · ${esc(r.email)}`
}

/** Best-effort: nunca lanza. */
export async function notifySignup(text: string): Promise<void> {
  try {
    const chatIds = await superAdminChatIds(createAdminClient())
    await Promise.all(chatIds.map(chatId => sendTelegramMessage(chatId, text)))
  } catch (e) {
    console.error(JSON.stringify({ service: 'signup', error: 'telegram_failed', detail: e instanceof Error ? e.message : 'unknown' }))
  }
}
