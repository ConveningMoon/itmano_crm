import 'server-only'
import { after } from 'next/server'
import { createAdminClient } from '@/lib/supabase/admin'
import type { AlertCandidate } from '@/lib/ops/alerts'
import { deliverPlatformAlerts } from '@/lib/services/platform-alerts'

// Alerta inmediata cuando un proveedor de IA rechaza una llamada por falta de
// crédito. Máximo una por hora y proveedor (el periodo es la hora UTC). Se envía
// con `after()`: el error que ve el usuario no cambia ni tarda más.

export type AiProvider = 'anthropic' | 'wavespeed'

const PROVIDER_LABEL: Record<AiProvider, string> = { anthropic: 'Anthropic', wavespeed: 'WaveSpeed' }
const MAX_DETAIL = 200

// Defensa: aunque el proveedor eco una llave en su error, nunca llega al mensaje.
// Además de patrones genéricos se redactan los valores EXACTOS de las llaves del
// entorno (una llave de WaveSpeed no tiene prefijo reconocible).
const SECRET_ENV = ['WAVESPEED_API_KEY', 'ANTHROPIC_API_KEY', 'ANTHROPIC_ADMIN_API_KEY'] as const

export function sanitize(detail: string): string {
  let out = detail
  for (const name of SECRET_ENV) {
    const v = process.env[name]
    if (v && v.length >= 8) out = out.split(v).join('[redactado]')
  }
  return out
    .replace(/\bsk-[A-Za-z0-9_-]+/g, '[redactado]')
    .replace(/Bearer\s+[A-Za-z0-9._~+/=-]+/gi, 'Bearer [redactado]')
    .replace(/\b(api[-_ ]?key|token)(\s*[:=]\s*)["']?[^\s"',;]+/gi, '$1$2[redactado]')
    .slice(0, MAX_DETAIL)
}

export function creditAlertCandidate(provider: AiProvider, detail: string, now: Date): AlertCandidate {
  return {
    key:      `ai_credit_error.${provider}`,
    period:   now.toISOString().slice(0, 13),
    severity: 'critical',
    message:  `${PROVIDER_LABEL[provider]} rechazó una llamada por falta de crédito: ${sanitize(detail)}`,
  }
}

export function reportAiCreditError(provider: AiProvider, detail: string): void {
  try {
    const run = async () => {
      try {
        await deliverPlatformAlerts(createAdminClient(), [creditAlertCandidate(provider, detail, new Date())])
      } catch (err) {
        console.error(JSON.stringify({ service: 'ai-credit-alert', provider, error: String(err) }))
      }
    }
    try {
      after(run)
    } catch {
      // Fuera de un request de Next (scripts, tests) no hay `after`: se lanza sin esperar.
      void run()
    }
  } catch (err) {
    console.error(JSON.stringify({ service: 'ai-credit-alert', provider, error: String(err) }))
  }
}
