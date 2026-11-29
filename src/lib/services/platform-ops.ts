import 'server-only'
import { createAdminClient } from '@/lib/supabase/admin'
import { getPlatformOpsInput } from '@/lib/data/platform-ops'
import { buildOpsModel, type OpsModel } from '@/lib/ops/model'
import { buildAlerts } from '@/lib/ops/alerts'
import { readAnthropicBilledDay, readWaveSpeedBalance } from '@/lib/services/provider-readings'
import { alertsTelegramText, deliverPlatformAlerts } from '@/lib/services/platform-alerts'

// La pasada diaria del panel de operación (cron /api/cron/platform-ops):
//   1. foto de métricas en platform_metrics (tendencia, no sólo el hoy),
//   2. alertas nuevas por Telegram a los super_admin (deduplicadas),
//   3. purga de lo que tiene más de RETENTION_DAYS.
// Cada paso corre aislado: uno que falla no impide los otros.

const RETENTION_DAYS = 400

export interface PlatformOpsReport {
  metrics:  number
  alerts:   { candidates: number; new: number; delivered: boolean | null }
  purged:   boolean
  errors:   string[]
  /** Lecturas externas que fallaron (saldo, facturación): no ponen 500 en el cron. */
  warnings: string[]
}

export function snapshotRows(model: OpsModel) {
  const rows: {
    provider: string; metric: string; account: string | null; tenant_id: string | null
    value: number; limit_value: number | null; unit: string
  }[] = []
  for (const p of model.providers) {
    for (const g of p.gauges) {
      rows.push({ provider: g.provider, metric: g.id, account: g.account ?? null, tenant_id: null, value: g.value, limit_value: g.limit, unit: g.unit })
    }
  }
  for (const t of model.tenants) {
    for (const g of t.gauges) {
      rows.push({ provider: 'tenant', metric: g.id, account: null, tenant_id: t.id, value: g.value, limit_value: g.limit, unit: g.unit })
    }
    rows.push({ provider: 'tenant', metric: 'storage_bytes', account: null, tenant_id: t.id, value: t.storageBytes, limit_value: null, unit: 'bytes' })
  }
  return rows
}

export { alertsTelegramText }

type Db = ReturnType<typeof createAdminClient>
type MetricRow = {
  provider: string; metric: string; account: string | null; tenant_id: null
  value: number; limit_value: null; unit: string
}

// Saldo real de WaveSpeed y conciliación del día UTC anterior de Anthropic
// (facturado por la Admin API vs registrado en ai_usage_events). El día va en
// `account` ('YYYY-MM-DD'). Sin el lado facturado no se guarda el registrado:
// la conciliación necesita ambos.
async function readProviders(db: Db, now: Date, report: PlatformOpsReport): Promise<void> {
  const day = new Date(now.getTime() - 86_400_000).toISOString().slice(0, 10)
  const fromErr = (e: unknown) => ({ ok: false as const, reason: e instanceof Error ? e.message : String(e) })
  const [ws, billed, recorded] = await Promise.all([
    readWaveSpeedBalance().catch(fromErr),
    readAnthropicBilledDay(day).catch(fromErr),
    (async () => {
      const { data, error } = await db.rpc('ai_daily_spend', { p_provider: 'anthropic', p_days: 1 })
      if (error) throw new Error(error.message)
      const row = ((data ?? []) as { day: string; cost_usd: number }[]).find(r => String(r.day).slice(0, 10) === day)
      return { ok: true as const, value: Number(row?.cost_usd ?? 0) }
    })().catch(fromErr),
  ])

  const rows: MetricRow[] = []
  if (ws.ok) {
    rows.push({ provider: 'wavespeed', metric: 'balance_usd', account: null, tenant_id: null, value: ws.balanceUsd, limit_value: null, unit: 'usd' })
  } else {
    report.warnings.push(`wavespeed: saldo no disponible (${ws.reason})`)
  }

  if (billed.ok && recorded.ok) {
    rows.push({ provider: 'anthropic', metric: 'billed_usd_day', account: day, tenant_id: null, value: billed.costUsd, limit_value: null, unit: 'usd' })
    rows.push({ provider: 'anthropic', metric: 'recorded_usd_day', account: day, tenant_id: null, value: recorded.value, limit_value: null, unit: 'usd' })
  } else if (!billed.ok) {
    report.warnings.push(billed.reason === 'sin_llave'
      ? 'anthropic: conciliación omitida (falta ANTHROPIC_ADMIN_API_KEY)'
      : `anthropic: facturación no disponible (${billed.reason})`)
  } else if (!recorded.ok) {
    report.warnings.push(`anthropic: gasto registrado no disponible (${recorded.reason})`)
  }

  if (rows.length === 0) return
  try {
    const { error } = await db.from('platform_metrics').insert(rows)
    if (error) throw error
  } catch (err) {
    report.errors.push(`readings: ${err instanceof Error ? err.message : String(err)}`)
  }
}

export async function runPlatformOps(now: Date = new Date()): Promise<PlatformOpsReport> {
  const db = createAdminClient()
  const report: PlatformOpsReport = { metrics: 0, alerts: { candidates: 0, new: 0, delivered: null }, purged: false, errors: [], warnings: [] }

  // 0. Lecturas externas en paralelo, ANTES de armar el modelo para que vea el
  //    saldo de hoy. Sus fallos son avisos, no errores.
  await readProviders(db, now, report)

  const model = buildOpsModel(await getPlatformOpsInput(), now)

  // 1. Foto.
  try {
    const rows = snapshotRows(model)
    const { error } = await db.from('platform_metrics').insert(rows)
    if (error) throw error
    report.metrics = rows.length
  } catch (err) {
    report.errors.push(`snapshot: ${err instanceof Error ? err.message : String(err)}`)
  }

  // 2. Alertas: sólo las que no existían para su periodo se envían.
  try {
    const candidates = buildAlerts(model, now)
    report.alerts.candidates = candidates.length
    if (candidates.length > 0) {
      const r = await deliverPlatformAlerts(db, candidates)
      report.alerts.new = r.new
      report.alerts.delivered = r.delivered
      if (r.error) report.errors.push(`alerts: ${r.error}`)
    }
  } catch (err) {
    report.errors.push(`alerts: ${err instanceof Error ? err.message : String(err)}`)
  }

  // 3. Purga.
  try {
    const cutoff = new Date(now.getTime() - RETENTION_DAYS * 86_400_000).toISOString()
    const [m, a, u, e] = await Promise.all([
      db.from('platform_metrics').delete().lt('captured_at', cutoff),
      db.from('platform_alerts').delete().lt('sent_at', cutoff),
      db.from('resend_usage_daily').delete().lt('day', cutoff.slice(0, 10)),
      db.from('auth_email_sends').delete().lt('created_at', cutoff),
    ])
    for (const r of [m, a, u, e]) if (r.error) throw r.error
    report.purged = true
  } catch (err) {
    report.errors.push(`purge: ${err instanceof Error ? err.message : String(err)}`)
  }

  return report
}
