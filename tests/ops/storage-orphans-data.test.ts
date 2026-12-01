import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

// Mock del admin client: storage_orphans paginado con range(from, to).
let table: Record<string, unknown>[] = []
const ranges: [number, number][] = []
const selects: string[] = []
let failWith: string | null = null

function builder() {
  const b = {
    select: (cols: string) => { selects.push(cols); return b },
    order: () => b,
    range: async (from: number, to: number) => {
      ranges.push([from, to])
      if (failWith) return { data: null, error: { message: failWith } }
      return { data: table.slice(from, to + 1), error: null }
    },
  }
  return b
}

vi.mock('@/lib/supabase/admin', () => ({ createAdminClient: () => ({ from: () => builder() }) }))

import { getStorageOrphansSummary, storagePublicUrl } from '@/lib/data/storage-orphans'

const row = (bucket: string, name: string, size: number, detected = '2026-11-30T06:00:00+00:00') => ({
  bucket_id: bucket, name, size_bytes: size, object_created_at: '2026-11-01T00:00:00+00:00', detected_at: detected,
})

beforeEach(() => {
  table = []; ranges.length = 0; selects.length = 0; failWith = null
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'https://abc.supabase.co/')
})
afterEach(() => vi.unstubAllEnvs())

describe('getStorageOrphansSummary', () => {
  it('sin filas: todo en cero y detectedAt null', async () => {
    expect(await getStorageOrphansSummary()).toEqual({ total: 0, bytes: 0, byBucket: [], detectedAt: null, items: [] })
    expect(selects[0]).toBe('bucket_id, name, size_bytes, object_created_at, detected_at')
  })

  it('totales, por bucket, fecha más reciente y URL pública', async () => {
    table = [
      row('property-media', 'a/foto 1.jpg', 3000),
      row('studio-images', 'b/x.png', 2000, '2026-11-30T06:00:01+00:00'),
      row('property-media', 'a/foto2.jpg', 1000),
    ]
    const s = await getStorageOrphansSummary()
    expect(s.total).toBe(3)
    expect(s.bytes).toBe(6000)
    expect(s.byBucket).toEqual([
      { bucket: 'property-media', count: 2, bytes: 4000 },
      { bucket: 'studio-images', count: 1, bytes: 2000 },
    ])
    expect(s.detectedAt).toBe('2026-11-30T06:00:01+00:00')
    expect(s.items[0]).toEqual({
      bucket: 'property-media', name: 'a/foto 1.jpg', sizeBytes: 3000,
      objectCreatedAt: '2026-11-01T00:00:00+00:00',
      publicUrl: 'https://abc.supabase.co/storage/v1/object/public/property-media/a/foto%201.jpg',
    })
  })

  it('pagina de 1000 en 1000 y lista sólo los primeros 50', async () => {
    table = Array.from({ length: 1205 }, (_, i) => row('property-media', `f${i}.jpg`, 10))
    const s = await getStorageOrphansSummary()
    expect(ranges).toEqual([[0, 999], [1000, 1999]])
    expect(s.total).toBe(1205)
    expect(s.bytes).toBe(12050)
    expect(s.items).toHaveLength(50)
  })

  it('un error de lectura se propaga', async () => {
    failWith = 'boom'
    await expect(getStorageOrphansSummary()).rejects.toThrow('boom')
  })
})

describe('storagePublicUrl', () => {
  it('codifica cada segmento sin tocar las barras', () => {
    expect(storagePublicUrl('tenant-assets', 't1/logo #1.png'))
      .toBe('https://abc.supabase.co/storage/v1/object/public/tenant-assets/t1/logo%20%231.png')
  })
})
