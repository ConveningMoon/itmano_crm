import 'server-only'
import { reportAiCreditError } from '@/lib/services/ai-credit-alert'
import { isLocalAiSpendBlocked, LOCAL_AI_SPEND_MESSAGE } from '@/lib/services/ai-guard'
import { wavespeedImageCostUsd } from '@/lib/services/ai-usage'

// Cliente de WaveSpeed para generar las escenas del Estudio con Nano Banana.
// Reemplaza al cliente de Google AI (fase 9): WaveSpeed expone el saldo real de
// la cuenta y Dylan ya lo usa en otros proyectos. REST directo, sin SDK.
//
// Flujo (https://wavespeed.ai/docs/submit-task y /docs/get-result):
//   1. Si hay referencias, se suben a WaveSpeed (`/media/upload/binary`) porque
//      los modelos de edición sólo documentan URLs como entrada, no base64.
//   2. POST /api/v3/<familia>/edit (con referencias) o /text-to-image (sin ellas)
//      devuelve `data.id`.
//   3. GET /api/v3/predictions/<id>/result hasta `completed` | `failed` | ...
//   4. `data.outputs[0]` es una URL: se descarga aquí y se devuelve el buffer.
//
// `WAVESPEED_IMAGE_MODEL` es una FAMILIA de modelos (p. ej. `google/nano-banana`
// o `google/nano-banana-pro`), no un endpoint completo: el sufijo `/edit` o
// `/text-to-image` lo decide la presencia de referencias. Por compatibilidad se
// acepta también con ese sufijo y se normaliza. Default: `google/nano-banana`.

const BASE = 'https://api.wavespeed.ai/api/v3'
const DEFAULT_FAMILY = 'google/nano-banana'
const DEFAULT_POLL_TIMEOUT_MS = 120_000
const MAX_TRANSIENT_RETRIES = 2

let lastModel: string | null = null

/** Último modelo (con prefijo `wavespeed/`) que sirvió una imagen en este proceso. */
export function lastImageModel(): string | null { return lastModel }

export class WaveSpeedError extends Error {}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

function apiKey(): string {
  const k = process.env.WAVESPEED_API_KEY
  if (!k) throw new WaveSpeedError('Falta WAVESPEED_API_KEY')
  return k
}

function family(): string {
  const raw = (process.env.WAVESPEED_IMAGE_MODEL ?? '').trim()
  const f = raw.replace(/^\/+|\/+$/g, '').replace(/\/(edit|text-to-image)$/, '')
  return f || DEFAULT_FAMILY
}

/**
 * ¿WaveSpeed rechazó la llamada por saldo? Código 1407 (`insufficient_credits`,
 * https://wavespeed.ai/docs/error-codes), HTTP 402, o el texto equivalente.
 */
export function isWaveSpeedCreditError(status: number, body: string): boolean {
  if (status === 402) return true
  if (/"code"\s*:\s*1407\b/.test(body)) return true
  return /insufficient[_\s-]*(credits?|balance|funds)|not enough credits?/i.test(body)
}

function friendlyError(status: number, body: string): string {
  if (status === 401) return 'La API key de WaveSpeed no es válida (revisa WAVESPEED_API_KEY en Vercel).'
  if (status === 403) return 'WaveSpeed rechazó la solicitud (403): revisa los permisos de la cuenta o la lista de IPs permitidas.'
  if (status === 429) return 'Se alcanzó el límite de solicitudes de WaveSpeed (429). Intenta más tarde.'
  if (status === 400) return `WaveSpeed rechazó la solicitud (400): ${body}`
  return `WaveSpeed falló (${status}): ${body}`
}

function creditFailure(detail: string): WaveSpeedError {
  // `resolveBackground` degrada al fondo procedural y se traga el error: la
  // alerta tiene que salir aquí, antes de lanzar.
  reportAiCreditError('wavespeed', detail)
  return new WaveSpeedError('WaveSpeed se quedó sin saldo. Recarga la cuenta de WaveSpeed para seguir generando imágenes.')
}

/** Las respuestas vienen envueltas en `data` (a veces no): se aceptan ambas formas. */
function unwrap(json: unknown): Record<string, unknown> {
  const j = (json && typeof json === 'object' ? json : {}) as { data?: unknown }
  return (j.data && typeof j.data === 'object' ? j.data : j) as Record<string, unknown>
}

async function fetchWithTimeout(url: string, init: RequestInit, timeoutMs: number): Promise<Response> {
  const ctrl = new AbortController()
  const timer = setTimeout(() => ctrl.abort(), timeoutMs)
  try {
    return await fetch(url, { ...init, signal: ctrl.signal })
  } catch (e) {
    if (e instanceof Error && e.name === 'AbortError') {
      throw new WaveSpeedError(`WaveSpeed no respondió a tiempo (${Math.round(timeoutMs / 1000)}s)`)
    }
    throw new WaveSpeedError(`No se pudo contactar a WaveSpeed: ${e instanceof Error ? e.message : 'error de red'}`)
  } finally {
    clearTimeout(timer)
  }
}

interface RetryPolicy {
  /** Reintentos ante 429 (throttle: la petición no se procesó). */
  on429: number
  /** Reintentos ante 5xx. En el ENVÍO es 0: WaveSpeed pide no reenviar una
   *  petición sin id de tarea, porque pudo crearse (y cobrarse) igualmente. */
  on5xx: number
}
const RETRY_ALL: RetryPolicy = { on429: MAX_TRANSIENT_RETRIES, on5xx: MAX_TRANSIENT_RETRIES }
const RETRY_NONE: RetryPolicy = { on429: 0, on5xx: 0 }

// Petición autenticada con reintento ante transitorios del mismo endpoint según
// `retry`. Los errores de saldo y el resto de 4xx se propagan de inmediato.
async function request(url: string, init: RequestInit, timeoutMs = 30_000, retry: RetryPolicy = RETRY_ALL): Promise<Response> {
  for (let attempt = 0; ; attempt++) {
    const res = await fetchWithTimeout(url, {
      ...init,
      headers: { Authorization: `Bearer ${apiKey()}`, ...(init.headers as Record<string, string> | undefined) },
    }, timeoutMs)
    if (res.ok) return res
    const body = (await res.text()).slice(0, 300)
    if (isWaveSpeedCreditError(res.status, body)) throw creditFailure(body)
    const allowed = res.status === 429 ? retry.on429 : res.status >= 500 ? retry.on5xx : 0
    if (attempt < allowed) {
      await sleep(1500 * (attempt + 1))
      continue
    }
    throw new WaveSpeedError(friendlyError(res.status, body))
  }
}

// Se usa el endpoint de subida "legacy" (multipart, una sola petición, 100 MB)
// y no `/media/uploads` (dos pasos, 200 MB, el recomendado para integraciones
// nuevas) porque las referencias del Estudio son PNG de pocos MB y así no hay
// URL prefirmada que expire entre pasos. Migrar si WaveSpeed retira el legacy.
async function uploadReference(ref: { data: Buffer; mimeType: string }, i: number): Promise<string> {
  const ext = ref.mimeType.split('/')[1]?.replace(/[^a-z0-9]/gi, '') || 'png'
  const form = new FormData()
  form.append('file', new Blob([new Uint8Array(ref.data)], { type: ref.mimeType }), `ref-${i}.${ext}`)
  const res = await request(`${BASE}/media/upload/binary`, { method: 'POST', body: form }, 45_000)
  const url = unwrap(await res.json().catch(() => null)).download_url
  if (typeof url !== 'string' || !url) throw new WaveSpeedError('WaveSpeed no devolvió la URL de la imagen de referencia')
  return url
}

export interface GenerateImageOptions {
  /** Tiempo total del sondeo. Default: WAVESPEED_POLL_TIMEOUT_MS o 120 s. */
  timeoutMs?: number
  /** Intervalo inicial del sondeo (crece con backoff hasta 5 s). Default 1.5 s. */
  pollIntervalMs?: number
}

// ── Generación de imagen (Nano Banana) ───────────────────────────────────────
// Devuelve el buffer, el modelo (`wavespeed/<id>`, que es lo que identifica al
// proveedor en el ledger) y el costo por imagen. Una generación que falla o
// agota el tiempo lanza: quien registra el gasto sólo lo hace tras un éxito.
export async function generateImage(
  prompt: string,
  references: Array<{ data: Buffer; mimeType: string }> = [],
  opts: GenerateImageOptions = {},
): Promise<{ data: Buffer; model: string; costUsd: number }> {
  // Defensa en profundidad: el guard ya corre en `assertAiWithinLimit`, pero
  // este cliente nunca debe gastar en local sin autorización explícita.
  if (isLocalAiSpendBlocked()) throw new WaveSpeedError(LOCAL_AI_SPEND_MESSAGE)
  apiKey()

  const modelId = `${family()}/${references.length > 0 ? 'edit' : 'text-to-image'}`
  const pollTimeout = opts.timeoutMs ?? (Number(process.env.WAVESPEED_POLL_TIMEOUT_MS) || DEFAULT_POLL_TIMEOUT_MS)
  const startedAt = Date.now()

  const body: Record<string, unknown> = { prompt, output_format: 'png' }
  if (references.length > 0) {
    body.images = await Promise.all(references.map((r, i) => uploadReference(r, i)))
  }

  const submit = await request(`${BASE}/${modelId}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  }, 30_000, { on429: MAX_TRANSIENT_RETRIES, on5xx: 0 })
  const id = unwrap(await submit.json().catch(() => null)).id
  if (typeof id !== 'string' || !id) throw new WaveSpeedError('WaveSpeed no devolvió el id de la tarea')

  let interval = opts.pollIntervalMs ?? 1500
  for (;;) {
    const timedOut = () => new WaveSpeedError(`WaveSpeed tardó más de ${Math.round(pollTimeout / 1000)}s en generar la imagen (tarea ${id}). Intenta de nuevo.`)
    if (Date.now() - startedAt >= pollTimeout) throw timedOut()
    await sleep(interval)
    interval = Math.min(Math.round(interval * 1.4), 5000)
    // Se revisa de nuevo tras dormir y cada sondeo no puede pasar del tiempo
    // que queda: el total nunca excede `pollTimeout` por mucho.
    const remaining = pollTimeout - (Date.now() - startedAt)
    if (remaining <= 0) throw timedOut()

    let res: Response
    try {
      res = await request(`${BASE}/predictions/${encodeURIComponent(id)}/result`, { method: 'GET' }, Math.min(20_000, remaining), RETRY_NONE)
    } catch (e) {
      // 429/5xx y cortes de red al sondear son temporales (no se reenvía la
      // tarea: ya existe y está cobrada): se sigue sondeando hasta el límite.
      // Los errores de saldo/auth sí cortan.
      if (e instanceof WaveSpeedError && /\((429|500|502|503|504)\)|no respondió a tiempo|No se pudo contactar/.test(e.message)) continue
      throw e
    }
    const task = unwrap(await res.json().catch(() => null))
    const status = typeof task.status === 'string' ? task.status : ''

    if (status === 'completed') {
      const out = Array.isArray(task.outputs) ? task.outputs[0] : null
      if (typeof out !== 'string' || !out) {
        throw new WaveSpeedError('La respuesta de imagen no contenía datos (posible bloqueo de seguridad del prompt)')
      }
      // Si la descarga falla, la tarea ya está cobrada por WaveSpeed pero no se
      // registra gasto (sólo se registra tras un éxito): sub-conteo aceptado.
      const img = await fetchWithTimeout(out, { method: 'GET' }, 30_000)
      if (!img.ok) throw new WaveSpeedError(`No se pudo descargar la imagen generada (${img.status})`)
      const model = `wavespeed/${modelId}`
      lastModel = model
      return { data: Buffer.from(await img.arrayBuffer()), model, costUsd: wavespeedImageCostUsd(modelId) }
    }
    if (status === 'failed' || status === 'cancelled' || status === 'timeout' || status === 'deleted') {
      const detail = typeof task.error === 'string' ? task.error : status
      if (task.code === 1407 || isWaveSpeedCreditError(0, detail)) throw creditFailure(detail)
      if (task.code === 1200) throw new WaveSpeedError('WaveSpeed bloqueó el prompt por moderación de contenido')
      throw new WaveSpeedError(`WaveSpeed no pudo generar la imagen (${status}): ${detail}`.slice(0, 300))
    }
    // created | processing | cualquier otro: sigue en curso.
  }
}
