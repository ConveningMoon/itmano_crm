import 'server-only'
import { createAdminClient } from '@/lib/supabase/admin'
import { getPlatformOpsInput } from '@/lib/data/platform-ops'
import { buildOpsModel, type OpsModel } from '@/lib/ops/model'
import { buildAlerts } from '@/lib/ops/alerts'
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

export async function runPlatformOps(now: Date = new Date()): Promise<PlatformOpsReport> {
  const db = createAdminClient()
  const report: PlatformOpsReport = { metrics: 0, alerts: { candidates: 0, new: 0, delivered: null }, purged: false, errors: [] }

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
