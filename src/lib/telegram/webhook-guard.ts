// Guarda del registro del webhook de Telegram (spec fase 7, §7). El bot es uno
// solo para toda la plataforma y setWebhook reemplaza el anterior: registrarlo
// desde un preview o desde local dejaría al bot de producción apuntando a una
// URL que desaparece. Sólo se permite desde el despliegue de producción.
//
// Dominio: NEXT_PUBLIC_APP_URL si está definida; si no, VERCEL_PROJECT_PRODUCTION_URL.
// Esta última es el dominio propio MÁS CORTO del proyecto, y en `itmano-crm` ese
// es lm.itmano.com (landings alojadas), no app.itmano.com. Un host de páginas
// alojadas se rechaza: el webhook debe vivir en el dominio de la app.

import { HOSTED_SUBDOMAIN_REWRITE } from '@/lib/hosted-page'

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

  let host: string | undefined
  const appUrl = val('NEXT_PUBLIC_APP_URL')
  if (appUrl) {
    let parsed: URL
    try {
      parsed = new URL(appUrl)
    } catch {
      return { allowed: false, reason: 'NEXT_PUBLIC_APP_URL no es una URL válida.' }
    }
    if (parsed.protocol !== 'https:') return { allowed: false, reason: 'NEXT_PUBLIC_APP_URL debe usar https.' }
    host = parsed.host
  } else {
    host = val('VERCEL_PROJECT_PRODUCTION_URL')
  }
  if (!host) return { allowed: false, reason: 'Falta NEXT_PUBLIC_APP_URL o VERCEL_PROJECT_PRODUCTION_URL.' }

  const lower = host.toLowerCase()
  if (HOSTED_SUBDOMAIN_REWRITE[lower.split('.')[0]]) {
    return {
      allowed: false,
      reason: `${lower} es un dominio de páginas alojadas, no el de la app. Define NEXT_PUBLIC_APP_URL con el dominio de la app (por ejemplo https://app.itmano.com).`,
    }
  }
  return { allowed: true, url: `https://${lower}/api/webhooks/telegram` }
}
