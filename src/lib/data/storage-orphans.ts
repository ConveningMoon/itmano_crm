import 'server-only'
import { createAdminClient } from '@/lib/supabase/admin'
import { columns } from '@/lib/supabase/columns'

// Archivos huérfanos de Storage (spec fase 4, §4): la última detección que el
// cron diario platform-ops guarda en storage_orphans. La tabla no tiene policies
// (sólo service_role): la lee el admin client y sólo la consume /admin/operacion
// después de comprobar que quien mira es super_admin.

const ORPHAN_COLUMNS = columns('storage_orphans', [
  'bucket_id', 'name', 'size_bytes', 'object_created_at', 'detected_at',
])

/** Filas por página: el tope habitual de PostgREST (max_rows). */
const PAGE = 1000
/** Cuántos huérfanos se listan en el panel. */
export const ORPHAN_LIST_LIMIT = 50

export interface StorageOrphanRow {
  bucket:          string
  name:            string
  sizeBytes:       number
  objectCreatedAt: string | null
  detectedAt:      string
}

export interface StorageOrphanItem {
  bucket:          string
  name:            string
  sizeBytes:       number
  objectCreatedAt: string | null
  publicUrl:       string
}

export interface StorageOrphansSummary {
  total:      number
  bytes:      number
  byBucket:   { bucket: string; count: number; bytes: number }[]
  /** Cuándo corrió la detección que dejó estas filas. null si no hay filas. */
  detectedAt: string | null
  /** Los primeros ORPHAN_LIST_LIMIT, de mayor a menor tamaño. */
  items:      StorageOrphanItem[]
}

type Db = ReturnType<typeof createAdminClient>

interface OrphanRowDb {
  bucket_id: string; name: string; size_bytes: number | string | null
  object_created_at: string | null; detected_at: string
}

/**
 * Todas las filas de storage_orphans, de mayor a menor tamaño. Pagina por si
 * la detección supera el tope de filas de PostgREST; lo normal es una sola
 * vuelta.
 */
export async function fetchStorageOrphanRows(db: Db): Promise<StorageOrphanRow[]> {
  const rows: StorageOrphanRow[] = []
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await db
      .from('storage_orphans')
      .select(ORPHAN_COLUMNS)
      .order('size_bytes', { ascending: false })
      .order('bucket_id', { ascending: true })
      .order('name', { ascending: true })
      .range(from, from + PAGE - 1)
    if (error) throw new Error(`storage_orphans: ${error.message}`)
    const page = (data ?? []) as unknown as OrphanRowDb[]
    for (const r of page) {
      rows.push({
        bucket:          r.bucket_id,
        name:            r.name,
        sizeBytes:       Number(r.size_bytes ?? 0),
        objectCreatedAt: r.object_created_at ?? null,
        detectedAt:      r.detected_at,
      })
    }
    if (page.length < PAGE) return rows
  }
}

/** URL pública del objeto, segmento a segmento codificado. */
export function storagePublicUrl(bucket: string, name: string): string {
  const base = (process.env.NEXT_PUBLIC_SUPABASE_URL ?? '').replace(/\/+$/, '')
  const path = name.split('/').map(encodeURIComponent).join('/')
  return `${base}/storage/v1/object/public/${encodeURIComponent(bucket)}/${path}`
}

export async function getStorageOrphansSummary(): Promise<StorageOrphansSummary> {
  const rows = await fetchStorageOrphanRows(createAdminClient())

  const buckets = new Map<string, { count: number; bytes: number }>()
  let bytes = 0
  let detectedAt: string | null = null
  for (const r of rows) {
    bytes += r.sizeBytes
    const b = buckets.get(r.bucket) ?? { count: 0, bytes: 0 }
    b.count += 1
    b.bytes += r.sizeBytes
    buckets.set(r.bucket, b)
    if (detectedAt === null || r.detectedAt > detectedAt) detectedAt = r.detectedAt
  }

  return {
    total: rows.length,
    bytes,
    byBucket: [...buckets.entries()]
      .map(([bucket, b]) => ({ bucket, ...b }))
      .sort((a, b) => b.bytes - a.bytes || a.bucket.localeCompare(b.bucket)),
    detectedAt,
    items: rows.slice(0, ORPHAN_LIST_LIMIT).map(r => ({
      bucket:          r.bucket,
      name:            r.name,
      sizeBytes:       r.sizeBytes,
      objectCreatedAt: r.objectCreatedAt,
      publicUrl:       storagePublicUrl(r.bucket, r.name),
    })),
  }
}
