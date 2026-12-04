import 'server-only'
import { createAdminClient } from '@/lib/supabase/admin'
import { getPlatformOpsInput } from '@/lib/data/platform-ops'
import { buildOpsModel, type OpsModel } from '@/lib/ops/model'
import { buildAlerts, type AlertCandidate } from '@/lib/ops/alerts'
import { readSignupSetting } from '@/lib/services/auth-settings'
import { readAnthropicBilledDays, readWaveSpeedBalance } from '@/lib/services/provider-readings'
import { alertsTelegramText, deliverPlatformAlerts } from '@/lib/services/platform-alerts'

// La pasada diaria del panel de operación (cron /api/cron/platform-ops):
//   1. foto de métricas en platform_metrics (tendencia, no sólo el hoy),
//   2. alertas nuevas por Telegram a los super_admin (deduplicadas),
//   3. purga de lo que tiene más de RETENTION_DAYS,
//   4. detección de archivos huérfanos de Storage (storage_orphans),
//   5. purga de solicitudes de registro sin confirmar (signup_requests).
// Antes de las alertas comprueba que el registro público de Supabase Auth siga
// cerrado.
// Cada paso corre aislado: uno que falla no impide los otros.

const RETENTION_DAYS = 400
/** Las solicitudes de registro no confirmadas (incluye señuelos) viven 30 días. */
const SIGNUP_RETENTION_DAYS = 30

export interface PlatformOpsReport {
  metrics:  number
  alerts:   { candidates: number; new: number; delivered: boolean | null }
  purged:   boolean
  /** Última detección de huérfanos de Storage. null si el paso falló. */
  orphans:  { count: number; bytes: number } | null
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

// Saldo real de WaveSpeed y conciliación de Anthropic (facturado por la Admin
// API vs registrado en ai_usage_events). Cada corrida relee los últimos 7 días
// UTC completos (D-7..D-1): el cost_report tarda de 4 a 24 h en completarse y un
// día leído a medias se corrige en la corrida siguiente. Se inserta una fila
// facturada y una registrada por día (el día va en `account`, 'YYYY-MM-DD'); el
// cargador conserva la última fila de cada día, así que la relectura sobrescribe.
// Sin el lado facturado no se guarda el registrado: la conciliación necesita ambos.
const RECONCILE_DAYS = 7

async function readProviders(db: Db, now: Date, report: PlatformOpsReport): Promise<void> {
  const firstDay = new Date(now.getTime() - RECONCILE_DAYS * 86_400_000).toISOString().slice(0, 10)
  const fromErr = (e: unknown) => ({ ok: false as const, reason: e instanceof Error ? e.message : String(e) })
  const [ws, billed, recorded] = await Promise.all([
    readWaveSpeedBalance().catch(fromErr),
    readAnthropicBilledDays(firstDay, RECONCILE_DAYS).catch(fromErr),
    (async () => {
      const { data, error } = await db.rpc('ai_daily_spend', { p_provider: 'anthropic', p_days: RECONCILE_DAYS })
      if (error) throw new Error(error.message)
      const byDay: Record<string, number> = {}
      for (const r of (data ?? []) as { day: string; cost_usd: number }[]) byDay[String(r.day).slice(0, 10)] = Number(r.cost_usd ?? 0)
      return { ok: true as const, byDay }
    })().catch(fromErr),
  ])

  const rows: MetricRow[] = []
  if (ws.ok) {
    rows.push({ provider: 'wavespeed', metric: 'balance_usd', account: null, tenant_id: null, value: ws.balanceUsd, limit_value: null, unit: 'usd' })
  } else {
    report.warnings.push(`wavespeed: saldo no disponible (${ws.reason})`)
  }

  if (billed.ok && recorded.ok) {
    for (const day of Object.keys(billed.byDay).sort()) {
      rows.push({ provider: 'anthropic', metric: 'billed_usd_day', account: day, tenant_id: null, value: billed.byDay[day], limit_value: null, unit: 'usd' })
      rows.push({ provider: 'anthropic', metric: 'recorded_usd_day', account: day, tenant_id: null, value: recorded.byDay[day] ?? 0, limit_value: null, unit: 'usd' })
    }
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

// Registro público de Supabase Auth. Los warnings sólo quedan en el log, que nadie
// mira: además es una alerta por Telegram, una al día mientras dure. Que no se
// pueda comprobar también lo es. Nunca rompe el cron.
async function checkSignupClosed(now: Date, report: PlatformOpsReport): Promise<AlertCandidate[]> {
  const setting = await readSignupSetting()
    .catch((e: unknown) => ({ ok: false as const, reason: e instanceof Error ? e.message : String(e) }))
  if (setting.ok && setting.disabled) return []

  const period = now.toISOString().slice(0, 10)
  if (!setting.ok) {
    report.warnings.push(`auth: no se pudo comprobar el registro público (${setting.reason})`)
    return [{
      key: 'auth.signup_check_failed', period, severity: 'warn',
      message: `Supabase Auth · no se pudo comprobar si el registro público está cerrado (${setting.reason}).`,
    }]
  }
  report.warnings.push('auth: el registro público está abierto (disable_signup no es true)')
  return [{
    key: 'auth.signup_open', period, severity: 'critical',
    message: 'Supabase Auth · el registro público está abierto: cualquiera puede crear usuarios con el correo de otra persona. Ciérralo en Authentication → Sign In / Providers → Allow new users to sign up.',
  }]
}

export async function runPlatformOps(now: Date = new Date()): Promise<PlatformOpsReport> {
  const db = createAdminClient()
  const report: PlatformOpsReport = { metrics: 0, alerts: { candidates: 0, new: 0, delivered: null }, purged: false, orphans: null, errors: [], warnings: [] }

  // 0. Lecturas externas en paralelo, ANTES de armar el modelo para que vea el
  //    saldo de hoy. Sus fallos son avisos, no errores.
  const [, signupAlerts] = await Promise.all([readProviders(db, now, report), checkSignupClosed(now, report)])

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
    const candidates = [...buildAlerts(model, now), ...signupAlerts]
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

  // 4. Huérfanos de Storage: reemplaza storage_orphans con los objetos de más
  //    de 7 días que nada en la base referencia. Nada se borra aquí: el borrado
  //    es manual desde /admin/operacion. Un fallo es aviso, no error: no pone
  //    el latido en rojo.
  try {
    const { data, error } = await db.rpc('refresh_storage_orphans')
    if (error) throw new Error(error.message)
    const row = (Array.isArray(data) ? data[0] : data) as { orphans?: number | string; bytes?: number | string } | null | undefined
    report.orphans = { count: Number(row?.orphans ?? 0), bytes: Number(row?.bytes ?? 0) }
  } catch (err) {
    report.warnings.push(`storage_orphans: detección no disponible (${err instanceof Error ? err.message : String(err)})`)
  }

  // 5. Solicitudes de registro sin confirmar: todo lo que no es 'consumed'
  //    (pending, processing, failed y señuelos) de más de 30 días. Las
  //    consumidas son el historial del alta y se conservan. Fallo = aviso.
  try {
    const cutoff = new Date(now.getTime() - SIGNUP_RETENTION_DAYS * 86_400_000).toISOString()
    const { error } = await db.from('signup_requests').delete().neq('status', 'consumed').lt('created_at', cutoff)
    if (error) throw new Error(error.message)
  } catch (err) {
    report.warnings.push(`signup_requests: purga no disponible (${err instanceof Error ? err.message : String(err)})`)
  }

  return report
}
