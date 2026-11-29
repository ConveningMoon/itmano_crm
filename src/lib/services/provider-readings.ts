import 'server-only'
import { sanitize } from '@/lib/services/ai-credit-alert'

// Lecturas externas del cron diario de operación (fase 9):
//   - saldo real de WaveSpeed (GET /api/v3/balance → data.balance, USD),
//     https://wavespeed.ai/docs/docs-common-api/balance
//   - costo facturado por Anthropic en un día UTC (Admin API, cost_report),
//     https://platform.claude.com/docs/en/manage-claude/usage-cost-api
// Se usa fetch directo con la llave Admin: src/lib/ai/anthropic.ts es el único
// sitio que construye el SDK y es para la llave normal. Ningún mensaje de error
// contiene una llave (todo pasa por `sanitize`).

export type Reading<T> = ({ ok: true } & T) | { ok: false; reason: string }

const TIMEOUT_MS = 15_000
const WAVESPEED_BALANCE_URL = 'https://api.wavespeed.ai/api/v3/balance'
const ANTHROPIC_COST_URL = 'https://api.anthropic.com/v1/organizations/cost_report'
const ANTHROPIC_VERSION = '2023-06-01'
const MAX_PAGES = 10

const fail = (reason: string): { ok: false; reason: string } => ({ ok: false, reason: sanitize(reason) })

// Se sanea el texto COMPLETO antes de recortarlo: un corte en medio de una llave
// la dejaría sin el patrón que `sanitize` reconoce.
const clip = (text: string, max: number) => sanitize(text).slice(0, max)

async function getJson(url: string, headers: Record<string, string>): Promise<{ ok: true; body: unknown } | { ok: false; reason: string }> {
  const ctrl = new AbortController()
  const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS)
  try {
    const res = await fetch(url, { method: 'GET', headers, signal: ctrl.signal, cache: 'no-store' })
    if (!res.ok) {
      const text = clip(await res.text().catch(() => ''), 150)
      return fail(`HTTP ${res.status}${text ? `: ${text}` : ''}`)
    }
    return { ok: true, body: await res.json().catch(() => null) }
  } catch (err) {
    const aborted = err instanceof Error && err.name === 'AbortError'
    return fail(aborted ? 'sin respuesta a tiempo' : `error de red: ${err instanceof Error ? err.message : String(err)}`)
  } finally {
    clearTimeout(timer)
  }
}

export async function readWaveSpeedBalance(): Promise<Reading<{ balanceUsd: number }>> {
  const key = process.env.WAVESPEED_API_KEY
  if (!key) return { ok: false, reason: 'sin_llave' }
  const r = await getJson(WAVESPEED_BALANCE_URL, { Authorization: `Bearer ${key}` })
  if (!r.ok) return r
  const data = (r.body as { data?: { balance?: unknown } } | null)?.data
  const balance = data?.balance
  if (typeof balance !== 'number' || !Number.isFinite(balance)) return fail('respuesta sin data.balance numérico')
  return { ok: true, balanceUsd: balance }
}

/**
 * Costo facturado por Anthropic en `days` días UTC consecutivos desde
 * `firstDayUtc` (YYYY-MM-DD, inclusive), en USD por día. Una sola petición con
 * `bucket_width=1d` y `limit=days` (máx. 31), paginada con `page`/`next_page`.
 * Todos los días del rango aparecen en el resultado: los que la API no devuelve
 * valen 0. La llave Admin sólo viaja en la cabecera `x-api-key`, nunca en la URL.
 * Doc: https://platform.claude.com/docs/en/manage-claude/usage-cost-api
 */
export async function readAnthropicBilledDays(firstDayUtc: string, days: number): Promise<Reading<{ byDay: Record<string, number> }>> {
  const key = process.env.ANTHROPIC_ADMIN_API_KEY
  if (!key) return { ok: false, reason: 'sin_llave' }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(firstDayUtc) || !Number.isInteger(days) || days < 1 || days > 31) return fail('rango inválido')
  const start = new Date(`${firstDayUtc}T00:00:00Z`)
  if (Number.isNaN(start.getTime())) return fail('rango inválido')
  const end = new Date(start.getTime() + days * 86_400_000)
  const iso = (d: Date) => d.toISOString().slice(0, 19) + 'Z'

  const cents: Record<string, number> = {}
  for (let i = 0; i < days; i++) cents[new Date(start.getTime() + i * 86_400_000).toISOString().slice(0, 10)] = 0

  let page: string | null = null
  for (let i = 0; i < MAX_PAGES; i++) {
    const params = new URLSearchParams({ starting_at: iso(start), ending_at: iso(end), bucket_width: '1d', limit: String(days) })
    if (page) params.set('page', page)
    const r = await getJson(`${ANTHROPIC_COST_URL}?${params}`, { 'x-api-key': key, 'anthropic-version': ANTHROPIC_VERSION })
    if (!r.ok) return r
    const body = r.body as { data?: { starting_at?: string; results?: { amount?: unknown }[] }[]; has_more?: boolean; next_page?: string | null } | null
    if (!body || !Array.isArray(body.data)) return fail('respuesta sin data')
    for (const bucket of body.data) {
      const day = String(bucket.starting_at ?? '').slice(0, 10)
      if (!(day in cents)) continue
      for (const item of bucket.results ?? []) {
        const n = Number(item.amount)
        if (Number.isFinite(n)) cents[day] += n
      }
    }
    if (!body.has_more || !body.next_page) {
      const byDay: Record<string, number> = {}
      for (const [d, c] of Object.entries(cents)) byDay[d] = Math.round(c * 10_000) / 1_000_000
      return { ok: true, byDay }
    }
    page = body.next_page
  }
  return fail('demasiadas páginas')
}
