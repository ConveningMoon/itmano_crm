import 'server-only'
import Anthropic from '@anthropic-ai/sdk'
import type { AiFeature } from '@/lib/services/ai-feature-labels'
import { reportAiCreditError } from '@/lib/services/ai-credit-alert'

// Único lugar que construye el cliente de Anthropic (lo exige
// tests/ai/anthropic-static.test.ts). Así todo rechazo por falta de crédito
// pasa por el mismo clasificador y dispara la alerta inmediata.

/** Lazy: igual que el `new Anthropic()` en el punto de uso que reemplaza. */
export function getAnthropic(): Anthropic {
  return new Anthropic()
}

const CREDIT_MESSAGE = /credit balance is too low/i

/**
 * ¿Anthropic rechazó la llamada por falta de crédito? La API lo devuelve como
 * 400 `invalid_request_error` con "credit balance is too low", o como 402 /
 * `billing_error`. 401/403/429/5xx jamás cuentan: son otros problemas.
 */
export function isAnthropicCreditError(err: unknown): boolean {
  if (!(err instanceof Anthropic.APIError)) return false
  if (err.status === 402 || err.type === 'billing_error') return true
  return err.status === 400 && CREDIT_MESSAGE.test(err.message ?? '')
}

/**
 * Ejecuta `fn` con el cliente. Si falla por crédito, avisa (fire-and-forget) y
 * re-lanza el MISMO error: el comportamiento de cada feature no cambia. Para
 * streams, `fn` debe consumirlo entero (`.finalMessage()`), así los errores
 * del stream también pasan por aquí.
 */
export async function withAnthropicErrors<T>(
  feature: AiFeature,
  fn: (client: Anthropic) => Promise<T>,
): Promise<T> {
  try {
    return await fn(getAnthropic())
  } catch (err) {
    if (isAnthropicCreditError(err)) {
      reportAiCreditError('anthropic', `${feature}: ${err instanceof Error ? err.message : 'sin detalle'}`)
    }
    throw err
  }
}
