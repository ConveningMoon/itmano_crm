import { beforeEach, describe, expect, it, vi } from 'vitest'

const ctx = vi.fn()
vi.mock('@/lib/auth/tenant-context', () => ({ getCurrentTenantContext: () => ctx() }))
const revalidate = vi.fn()
vi.mock('next/cache', () => ({ revalidatePath: (...a: unknown[]) => revalidate(...a) }))
vi.mock('@/lib/services/telegram', () => ({ setTelegramWebhook: vi.fn() }))

// Admin client simulado: storage_orphans (lo revisado), find_storage_orphans
// (lo huérfano ahora) y storage.from(bucket).remove(names).
type Row = { bucket_id: string; name: string; size_bytes: number; object_created_at: string; detected_at: string }
let reviewed: Row[] = []
let live: { bucket_id: string; name: string }[] = []
let liveError: string | null = null
const rpc = vi.fn()
const remove = vi.fn()
const rowDeletes: { bucket: string; names: string[] }[] = []
let rowDeleteError: string | null = null

function tableBuilder() {
  const b = {
    select: () => b,
    order: () => b,
    range: async (from: number, to: number) => ({ data: reviewed.slice(from, to + 1), error: null }),
    delete: () => {
      const d = {
        bucket: '',
        eq: (_c: string, v: string) => { d.bucket = v; return d },
        in: async (_c: string, names: string[]) => {
          rowDeletes.push({ bucket: d.bucket, names })
          return { error: rowDeleteError ? { message: rowDeleteError } : null }
        },
      }
      return d
    },
  }
  return b
}

vi.mock('@/lib/supabase/admin', () => ({
  createAdminClient: () => ({
    from: () => tableBuilder(),
    rpc: (...a: unknown[]) => rpc(...a),
    storage: { from: (bucket: string) => ({ remove: (names: string[]) => remove(bucket, names) }) },
  }),
}))

import { deleteStorageOrphans } from '@/app/(dashboard)/admin/operacion/actions'

const row = (bucket: string, name: string, size = 100): Row => ({
  bucket_id: bucket, name, size_bytes: size, object_created_at: '2026-11-01T00:00:00Z', detected_at: '2026-11-30T06:00:00Z',
})

beforeEach(() => {
  ctx.mockReset(); revalidate.mockReset(); rpc.mockReset(); remove.mockReset()
  reviewed = []; live = []; liveError = null; rowDeletes.length = 0; rowDeleteError = null
  ctx.mockResolvedValue({ role: 'super_admin' })
  rpc.mockImplementation(async () => ({ data: liveError ? null : live, error: liveError ? { message: liveError } : null }))
  // Por defecto Storage borra todo lo pedido.
  remove.mockImplementation(async (_b: string, names: string[]) => ({ data: names.map(name => ({ name })), error: null }))
  vi.spyOn(console, 'info').mockImplementation(() => {})
})

describe('deleteStorageOrphans', () => {
  it('rechaza a quien no es super_admin sin tocar nada', async () => {
    ctx.mockResolvedValue({ role: 'agent_owner' })
    const r = await deleteStorageOrphans()
    expect(r.ok).toBe(false)
    expect(rpc).not.toHaveBeenCalled()
    expect(remove).not.toHaveBeenCalled()
  })

  it('borra sólo la intersección; lo que ya no es huérfano se salta', async () => {
    reviewed = [row('property-media', 'a.jpg', 300), row('property-media', 'b.jpg', 200), row('studio-images', 'c.png', 50)]
    live = [
      { bucket_id: 'property-media', name: 'a.jpg' },
      { bucket_id: 'studio-images', name: 'c.png' },
      // Huérfano nuevo que nadie revisó: no se borra.
      { bucket_id: 'tenant-assets', name: 'nuevo.png' },
    ]
    const r = await deleteStorageOrphans()
    expect(rpc).toHaveBeenCalledWith('find_storage_orphans', { min_age: '7 days' })
    expect(r).toEqual({ ok: true, deleted: 2, bytes: 350, failed: 0, skipped: 1 })
    expect(remove.mock.calls).toEqual([['property-media', ['a.jpg']], ['studio-images', ['c.png']]])
    expect(rowDeletes).toEqual([{ bucket: 'property-media', names: ['a.jpg'] }, { bucket: 'studio-images', names: ['c.png'] }])
    expect(revalidate).toHaveBeenCalledWith('/admin/operacion')
  })

  it('el mismo nombre en otro bucket no cuenta como intersección', async () => {
    reviewed = [row('property-media', 'a.jpg')]
    live = [{ bucket_id: 'studio-images', name: 'a.jpg' }]
    expect(await deleteStorageOrphans()).toEqual({ ok: true, deleted: 0, bytes: 0, failed: 0, skipped: 1 })
    expect(remove).not.toHaveBeenCalled()
  })

  it('borra en lotes de 100', async () => {
    reviewed = Array.from({ length: 250 }, (_, i) => row('property-media', `f${i}.jpg`, 1))
    live = reviewed.map(r => ({ bucket_id: r.bucket_id, name: r.name }))
    const r = await deleteStorageOrphans()
    expect(remove.mock.calls.map(c => (c[1] as string[]).length)).toEqual([100, 100, 50])
    expect(r).toEqual({ ok: true, deleted: 250, bytes: 250, failed: 0, skipped: 0 })
  })

  it('un lote que falla se cuenta y los demás siguen', async () => {
    reviewed = Array.from({ length: 150 }, (_, i) => row('property-media', `f${i}.jpg`, 2))
    live = reviewed.map(r => ({ bucket_id: r.bucket_id, name: r.name }))
    remove.mockImplementationOnce(async () => ({ data: null, error: { message: 'storage down' } }))
    const r = await deleteStorageOrphans()
    expect(r).toEqual({ ok: true, deleted: 50, bytes: 100, failed: 100, skipped: 0 })
    // Sólo se quitan de la tabla las filas del lote que sí se borró.
    expect(rowDeletes).toHaveLength(1)
    expect(rowDeletes[0].names).toHaveLength(50)
  })

  it('lo que Storage no devuelve como borrado cuenta como fallido', async () => {
    reviewed = [row('property-media', 'a.jpg', 10), row('property-media', 'b.jpg', 20)]
    live = reviewed.map(r => ({ bucket_id: r.bucket_id, name: r.name }))
    remove.mockImplementationOnce(async () => ({ data: [{ name: 'a.jpg' }], error: null }))
    const r = await deleteStorageOrphans()
    expect(r).toEqual({ ok: true, deleted: 1, bytes: 10, failed: 1, skipped: 0 })
    expect(rowDeletes).toEqual([{ bucket: 'property-media', names: ['a.jpg'] }])
  })

  it('un error al limpiar la tabla no cambia el resultado del borrado', async () => {
    reviewed = [row('property-media', 'a.jpg', 10)]
    live = [{ bucket_id: 'property-media', name: 'a.jpg' }]
    rowDeleteError = 'nope'
    expect(await deleteStorageOrphans()).toEqual({ ok: true, deleted: 1, bytes: 10, failed: 0, skipped: 0 })
  })

  it('si no se puede recalcular, no borra nada', async () => {
    reviewed = [row('property-media', 'a.jpg')]
    liveError = 'timeout'
    const r = await deleteStorageOrphans()
    expect(r.ok).toBe(false)
    expect(remove).not.toHaveBeenCalled()
  })
})
