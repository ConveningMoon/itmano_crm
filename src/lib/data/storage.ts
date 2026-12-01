import 'server-only'
import { createAdminClient } from '@/lib/supabase/admin'

// Configuración → Cuenta y acceso → "Tu almacenamiento" (spec fase 4, §6).
//
// `tenant_storage_usage` es sólo service_role (lee storage.objects), así que va
// con el admin client. El tenant lo pone quien llama, y siempre sale de la
// sesión (getCurrentTenantContext), nunca de lo que mande el cliente.

export type StorageBucketKey = 'property-media' | 'newsletter-media' | 'tenant-assets' | 'studio-images'

export interface StorageBucketUsage {
  key:     StorageBucketKey
  label:   string
  bytes:   number
  objects: number
}

export interface TenantStorageUsage {
  totalBytes:   number
  totalObjects: number
  buckets:      StorageBucketUsage[]
}

// Orden fijo del desglose: siempre los cuatro, aunque alguno esté vacío.
const BUCKETS: ReadonlyArray<{ key: StorageBucketKey; label: string }> = [
  { key: 'property-media',   label: 'Fotos y fichas de propiedades' },
  { key: 'newsletter-media', label: 'Newsletters' },
  { key: 'tenant-assets',    label: 'Marca, equipo y páginas' },
  { key: 'studio-images',    label: 'Estudio' },
]

interface UsageRow { bucket_id: string; bytes: number | string | null; objects: number | string | null }

// bigint llega como number o como string según el tamaño: se normaliza.
const toNumber = (v: number | string | null | undefined) => {
  const n = Number(v ?? 0)
  return Number.isFinite(n) && n > 0 ? n : 0
}

/** Bytes y objetos por bucket del tenant. null si la consulta falla. */
export async function getTenantStorageUsage(tenantId: string): Promise<TenantStorageUsage | null> {
  const { data, error } = await createAdminClient().rpc('tenant_storage_usage', { p_tenant_id: tenantId })
  if (error) {
    console.error(JSON.stringify({ service: 'tenant-storage-usage', error: error.message }))
    return null
  }

  const byBucket = new Map<string, UsageRow>()
  for (const row of (data ?? []) as UsageRow[]) byBucket.set(row.bucket_id, row)

  // Sólo los cuatro buckets de la app: cualquier otro no se atribuye ni suma.
  const buckets = BUCKETS.map(({ key, label }) => {
    const row = byBucket.get(key)
    return { key, label, bytes: toNumber(row?.bytes), objects: toNumber(row?.objects) }
  })

  return {
    totalBytes:   buckets.reduce((sum, b) => sum + b.bytes, 0),
    totalObjects: buckets.reduce((sum, b) => sum + b.objects, 0),
    buckets,
  }
}
