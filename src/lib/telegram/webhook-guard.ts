// Guarda del registro del webhook de Telegram (spec fase 7, §7). El bot es uno
// solo para toda la plataforma y setWebhook reemplaza el anterior: registrarlo
// desde un preview o desde local dejaría al bot de producción apuntando a una
// URL que desaparece. Sólo se permite desde el despliegue de producción.

export type WebhookRegistration =
  | { allowed: true; url: string }
  | { allowed: false; reason: string }

export function webhookRegistration(env: Record<string, string | undefined>): WebhookRegistration {
  const val = (k: string) => env[k]?.trim() || undefined
  if (val('VERCEL_ENV') !== 'production') {
    return { allowed: false, reason: 'Sólo se registra desde el despliegue de producción de este proyecto (no en previews ni en local).' }
  }
  if (!val('TELEGRAM_BOT_TOKEN')) return { allowed: false, reason: 'Falta TELEGRAM_BOT_TOKEN.' }
  if (!val('TELEGRAM_WEBHOOK_SECRET')) return { allowed: false, reason: 'Falta TELEGRAM_WEBHOOK_SECRET.' }
  const host = val('VERCEL_PROJECT_PRODUCTION_URL')
  if (!host) return { allowed: false, reason: 'Falta VERCEL_PROJECT_PRODUCTION_URL.' }
  return { allowed: true, url: `https://${host}/api/webhooks/telegram` }
}
