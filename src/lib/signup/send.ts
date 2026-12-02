import 'server-only'
import { resendForAccount } from '@/lib/resend'
import { authEmailFrom } from '@/lib/auth/send-email-hook'
import { quotaErrorKind } from '@/lib/email/quota'
import type { SignupEmail } from './request'

// Envío de los correos del registro: salen de la cuenta de Resend de ITMANO con
// el remitente de los Magic Links, cuentan en su cuota (resend_usage_daily) y
// pasan por el guard que, fuera de producción, simula los envíos. No van a
// auth_email_sends (no son correos de Supabase Auth): se registran en el log.
//
// Sin cuota de plan: se envían antes de que exista un tenant. Los frena el rate
// limit de handleSignupRequest. Este archivo está en la lista blanca de
// tests/billing/entitlement-gates.test.ts; no metas aquí otros envíos.
export async function sendSignupEmail(email: SignupEmail): Promise<{ ok: boolean }> {
  try {
    const { data, error } = await resendForAccount('itmano').emails.send({
      from:    authEmailFrom(),
      to:      email.to,
      subject: email.subject,
      html:    email.html,
      text:    email.text,
    })
    if (error || !data?.id) {
      console.error(JSON.stringify({
        service: 'signup', error: 'send_failed', kind: email.kind,
        quota: quotaErrorKind(error), detail: error?.message ?? 'Resend no devolvió id',
      }))
      return { ok: false }
    }
    console.info(JSON.stringify({ service: 'signup', result: 'email_sent', kind: email.kind, resend_email_id: data.id }))
    return { ok: true }
  } catch (e) {
    console.error(JSON.stringify({ service: 'signup', error: 'send_threw', kind: email.kind, detail: e instanceof Error ? e.message : 'unknown' }))
    return { ok: false }
  }
}
