'use server'

import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { createAdminClient } from '@/lib/supabase/admin'
import { getCurrentTenantContext } from '@/lib/auth/tenant-context'
import { setTelegramWebhook } from '@/lib/services/telegram'
import { webhookRegistration } from '@/lib/telegram/webhook-guard'
import { fetchStorageOrphanRows, type StorageOrphanRow } from '@/lib/data/storage-orphans'

// Edición de provider_settings (migración platform_ops): lo que ITMANO contrata
// y el sistema no puede leer de cada proveedor. Sólo super_admin.

const optionalNumber = z.preprocess(
  v => (v === '' || v === null || v === undefined ? null : Number(v)),
  z.number().finite().min(0).nullable(),
)
const optionalInt = z.preprocess(
  v => (v === '' || v === null || v === undefined ? null : Number(v)),
  z.number().int().min(0).nullable(),
)
const optionalDate = z.preprocess(
  v => (v === '' || v === null || v === undefined ? null : v),
  z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Fecha inválida').nullable(),
)
const optionalText = (max: number) => z.preprocess(
  v => (typeof v === 'string' && v.trim() !== '' ? v.trim() : null),
  z.string().max(max).nullable(),
)

const ProviderSettingSchema = z.object({
  key:                z.string().min(1).max(40),
  plan:               optionalText(60),
  monthly_cost_usd:   optionalNumber,
  monthly_budget_usd: optionalNumber,
  daily_quota:        optionalInt,
  monthly_quota:      optionalInt,
  domain_slots:       optionalInt,
  balance_usd:        optionalNumber,
  renews_on:          optionalDate,
  key_expires_on:     optionalDate,
  last_backup_on:     optionalDate,
  notes:              optionalText(500),
})

export type ProviderSettingInput = z.input<typeof ProviderSettingSchema>

export async function updateProviderSetting(
  input: ProviderSettingInput,
): Promise<{ ok: true } | { ok: false; error: string }> {
  const ctx = await getCurrentTenantContext()
  if (ctx.role !== 'super_admin') return { ok: false, error: 'Solo un administrador de ITMANO puede editar esto.' }

  const parsed = ProviderSettingSchema.safeParse(input)
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? 'Datos inválidos' }
  const d = parsed.data

  const db = createAdminClient()
  const { data: current, error: readError } = await db
    .from('provider_settings')
    .select('balance_usd, balance_recorded_at')
    .eq('key', d.key)
    .maybeSingle()
  if (readError) return { ok: false, error: readError.message }
  if (!current) return { ok: false, error: 'Proveedor desconocido.' }

  // El saldo estimado resta el gasto desde que se anotó el saldo: si el saldo
  // cambia, la fecha de referencia es ahora. Si no cambia, se conserva.
  const balanceChanged = (current.balance_usd === null ? null : Number(current.balance_usd)) !== d.balance_usd
  const balance_recorded_at = d.balance_usd === null
    ? null
    : balanceChanged ? new Date().toISOString() : current.balance_recorded_at

  const { error } = await db.from('provider_settings').update({
    plan:                d.plan,
    monthly_cost_usd:    d.monthly_cost_usd,
    monthly_budget_usd:  d.monthly_budget_usd,
    daily_quota:         d.daily_quota,
    monthly_quota:       d.monthly_quota,
    domain_slots:        d.domain_slots,
    balance_usd:         d.balance_usd,
    balance_recorded_at,
    renews_on:           d.renews_on,
    key_expires_on:      d.key_expires_on,
    last_backup_at:      d.last_backup_on ? `${d.last_backup_on}T12:00:00Z` : null,
    notes:               d.notes,
    updated_at:          new Date().toISOString(),
    updated_by:          ctx.user_id,
  }).eq('key', d.key)
  if (error) return { ok: false, error: error.message }

  revalidatePath('/admin/operacion')
  return { ok: true }
}

// Registra el webhook del bot de Telegram. Sólo super_admin y sólo desde el
// despliegue de producción (ver webhook-guard.ts).
export async function registerTelegramWebhook(): Promise<{ ok: true } | { ok: false; error: string }> {
  const ctx = await getCurrentTenantContext()
  if (ctx.role !== 'super_admin') return { ok: false, error: 'Solo un administrador de ITMANO puede registrar el webhook.' }

  const guard = webhookRegistration(process.env)
  if (!guard.allowed) return { ok: false, error: guard.reason }

  const res = await setTelegramWebhook(guard.url, process.env.TELEGRAM_WEBHOOK_SECRET!.trim())
  if (!res.ok) return { ok: false, error: res.error }

  revalidatePath('/admin/operacion')
  return { ok: true }
}

// ─── Archivos huérfanos de Storage (spec fase 4, §4) ─────────────────────────
//
// Borra lo que el super_admin revisó en el panel (storage_orphans) y que sigue
// huérfano ahora mismo: entre la detección y el clic alguien pudo volver a usar
// un archivo. Cada lote de 100 nombres revisados se recomprueba en la base con
// storage_objects_still_orphaned (mismo criterio que find_storage_orphans) y
// sólo se borra lo que esa función devuelve. Recomprobar sólo lo revisado evita
// recalcular todos los huérfanos, cuya respuesta PostgREST corta en max_rows.

const ORPHAN_BATCH = 100
const ORPHAN_MIN_AGE = '7 days'

export type DeleteStorageOrphansResult =
  | { ok: true; deleted: number; bytes: number; failed: number; skipped: number }
  | { ok: false; error: string }

export async function deleteStorageOrphans(): Promise<DeleteStorageOrphansResult> {
  const ctx = await getCurrentTenantContext()
  if (ctx.role !== 'super_admin') return { ok: false, error: 'Solo un administrador de ITMANO puede borrar archivos huérfanos.' }

  const db = createAdminClient()

  let reviewed: StorageOrphanRow[]
  try {
    reviewed = await fetchStorageOrphanRows(db)
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) }
  }

  const byBucket = new Map<string, StorageOrphanRow[]>()
  for (const r of reviewed) {
    const list = byBucket.get(r.bucket) ?? []
    list.push(r)
    byBucket.set(r.bucket, list)
  }

  // Por bucket y en lotes de 100: (a) recomprobar, (b) borrar lo que sigue
  // huérfano y (c) quitar sus filas. Un lote que falla se anota y se sigue con
  // el siguiente; si la recomprobación falla, ese lote no se borra.
  let deleted = 0
  let bytes = 0
  let failed = 0
  let skipped = 0
  const errors: string[] = []
  for (const [bucket, rows] of byBucket) {
    for (let i = 0; i < rows.length; i += ORPHAN_BATCH) {
      const batch = rows.slice(i, i + ORPHAN_BATCH)

      const live = await db.rpc('storage_objects_still_orphaned', {
        p_bucket: bucket,
        p_names: batch.map(r => r.name),
        min_age: ORPHAN_MIN_AGE,
      })
      if (live.error) {
        failed += batch.length
        errors.push(`storage_objects_still_orphaned ${bucket}: ${live.error.message}`)
        continue
      }
      const stillOrphaned = new Set(live.data ?? [])
      const toRemove = batch.filter(r => stillOrphaned.has(r.name))
      skipped += batch.length - toRemove.length
      if (toRemove.length === 0) continue

      const { data, error } = await db.storage.from(bucket).remove(toRemove.map(r => r.name))
      if (error) {
        failed += toRemove.length
        errors.push(`${bucket}: ${error.message}`)
        continue
      }
      // Storage devuelve los objetos que borró: lo que no vuelve no se dio por borrado.
      const removedNames = new Set((data ?? []).map(o => o.name))
      const removed = toRemove.filter(r => removedNames.has(r.name))
      failed += toRemove.length - removed.length
      deleted += removed.length
      bytes += removed.reduce((sum, r) => sum + r.sizeBytes, 0)
      if (removed.length === 0) continue

      const { error: rowsError } = await db
        .from('storage_orphans')
        .delete()
        .eq('bucket_id', bucket)
        .in('name', removed.map(r => r.name))
      // El objeto ya no existe; la fila sobrante la reemplaza la próxima detección.
      if (rowsError) errors.push(`storage_orphans ${bucket}: ${rowsError.message}`)
    }
  }

  console.info(JSON.stringify({ service: 'storage-orphans', action: 'delete', deleted, bytes, failed, skipped, errors }))

  revalidatePath('/admin/operacion')
  return { ok: true, deleted, bytes, failed, skipped }
}
