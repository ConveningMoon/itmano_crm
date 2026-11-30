import { describe, it, expect, vi, beforeEach } from 'vitest'

// Tope de fotos de galería por plan en createProperty/updateProperty: permitido
// = máx(tope, fotos ya guardadas); sólo cuenta `gallery`.

vi.mock('next/cache', () => ({ revalidatePath: vi.fn(), updateTag: vi.fn() }))
vi.mock('@/lib/auth/tenant-context', () => ({ getCurrentTenantContext: vi.fn() }))
vi.mock('@/lib/supabase/admin', () => ({ createAdminClient: vi.fn() }))
vi.mock('@/lib/subscriptions/entitlements-server', () => ({ assertEntitlement: vi.fn(async () => null) }))
vi.mock('@/lib/subscriptions/photo-limit-server', () => ({ getPhotoLimit: vi.fn() }))

import { getCurrentTenantContext } from '@/lib/auth/tenant-context'
import { createAdminClient } from '@/lib/supabase/admin'
import { getPhotoLimit } from '@/lib/subscriptions/photo-limit-server'
import { createProperty, updateProperty, type PropertyInput } from '@/app/(dashboard)/properties/actions'

const mockCtx = getCurrentTenantContext as unknown as ReturnType<typeof vi.fn>
const mockAdmin = createAdminClient as unknown as ReturnType<typeof vi.fn>
const mockLimit = getPhotoLimit as unknown as ReturnType<typeof vi.fn>

function fakeDb(existing: Record<string, unknown> | null = null) {
  const inserts: unknown[] = []
  const updates: unknown[] = []
  const eqs: Array<[string, unknown]> = []
  const selects: string[] = []
  const q: Record<string, unknown> = {}
  Object.assign(q, {
    select: (cols: string) => { selects.push(cols); return q },
    eq: (col: string, val: unknown) => { eqs.push([col, val]); return q },
    update: (row: unknown) => { updates.push(row); return q },
    maybeSingle: async () => ({ data: existing, error: null }),
    single: async () => ({ data: { id: 'new-1' }, error: null }),
    insert: (row: unknown) => { inserts.push(row); return q },
    then: (res: (v: unknown) => void) => res({ data: null, error: null }),
  })
  return { client: { from: () => q }, inserts, updates, eqs, selects }
}

const photos = (n: number) => Array.from({ length: n }, (_, i) => `https://example.com/p${i}.jpg`)

const base = {
  address: '1 Main St', property_type: 'residential', published_to_web: false,
  image_url: 'https://example.com/cover.jpg',
  floor_plans: photos(10),
} as unknown as PropertyInput

const existingRow = (gallery: string[]) => ({
  tenant_id: 't1', created_by_user_id: 'u1', published_to_web: false, gallery,
})

beforeEach(() => {
  mockCtx.mockReset(); mockAdmin.mockReset(); mockLimit.mockReset()
  mockCtx.mockResolvedValue({ role: 'agent_owner', tenant_id: 't1', user_id: 'u1' })
  mockLimit.mockResolvedValue(25)
})

describe('createProperty', () => {
  it('bajo el tope crea', async () => {
    const db = fakeDb(); mockAdmin.mockReturnValue(db.client)
    const res = await createProperty({ ...base, gallery: photos(25) })
    expect(res.ok).toBe(true)
    expect(mockLimit).toHaveBeenCalledWith('t1', false)
    expect(db.inserts).toHaveLength(1)
  })

  it('sobre el tope devuelve el error y no inserta', async () => {
    const db = fakeDb(); mockAdmin.mockReturnValue(db.client)
    const res = await createProperty({ ...base, gallery: photos(26) })
    expect(res).toEqual({ ok: false, error: 'Tu plan permite 25 fotos por propiedad.' })
    expect(db.inserts).toHaveLength(0)
  })

  it('sin tope (cortesía / super_admin) sólo aplica el techo técnico', async () => {
    mockLimit.mockResolvedValue(null)
    const db = fakeDb(); mockAdmin.mockReturnValue(db.client)
    expect((await createProperty({ ...base, gallery: photos(60) })).ok).toBe(true)
    expect((await createProperty({ ...base, gallery: photos(61) })).ok).toBe(false)
  })

  it('super_admin se pasa como tal al resolver el tope', async () => {
    mockCtx.mockResolvedValue({ role: 'super_admin', tenant_id: 't1', user_id: 'u1' })
    mockLimit.mockResolvedValue(null)
    mockAdmin.mockReturnValue(fakeDb().client)
    await createProperty({ ...base, gallery: photos(30) })
    expect(mockLimit).toHaveBeenCalledWith('t1', true)
  })

  it('sin galería no lee el plan (portada y planos no cuentan)', async () => {
    mockAdmin.mockReturnValue(fakeDb().client)
    const res = await createProperty({ ...base, gallery: [] })
    expect(res.ok).toBe(true)
    expect(mockLimit).not.toHaveBeenCalled()
  })
})

describe('updateProperty', () => {
  it('lee la galería guardada con id y tenant', async () => {
    const db = fakeDb(existingRow(photos(3))); mockAdmin.mockReturnValue(db.client)
    await updateProperty('p1', { ...base, gallery: photos(4) })
    expect(db.selects[0]).toContain('gallery')
    expect(db.eqs).toContainEqual(['id', 'p1'])
    expect(db.eqs).toContainEqual(['tenant_id', 't1'])
  })

  it('añadir hasta el tope guarda', async () => {
    const db = fakeDb(existingRow(photos(20))); mockAdmin.mockReturnValue(db.client)
    const res = await updateProperty('p1', { ...base, gallery: photos(25) })
    expect(res).toEqual({ ok: true })
    expect(db.updates).toHaveLength(1)
  })

  it('añadir por encima del tope se rechaza', async () => {
    const db = fakeDb(existingRow(photos(20))); mockAdmin.mockReturnValue(db.client)
    const res = await updateProperty('p1', { ...base, gallery: photos(26) })
    expect(res).toEqual({ ok: false, error: 'Tu plan permite 25 fotos por propiedad.' })
    expect(db.updates).toHaveLength(0)
  })

  it('una propiedad que ya superaba el tope conserva sus fotos y se puede editar', async () => {
    const db = fakeDb(existingRow(photos(31))); mockAdmin.mockReturnValue(db.client)
    const res = await updateProperty('p1', { ...base, gallery: photos(31) })
    expect(res).toEqual({ ok: true })
    // No añade por encima de lo guardado: ni siquiera hace falta leer el plan.
    expect(mockLimit).not.toHaveBeenCalled()
  })

  it('quitar y volver a añadir hasta lo guardado se permite sobre el tope', async () => {
    const db = fakeDb(existingRow(photos(31))); mockAdmin.mockReturnValue(db.client)
    expect(await updateProperty('p1', { ...base, gallery: photos(29) })).toEqual({ ok: true })
  })

  it('sobre lo guardado (y sobre el tope) se rechaza', async () => {
    const db = fakeDb(existingRow(photos(31))); mockAdmin.mockReturnValue(db.client)
    const res = await updateProperty('p1', { ...base, gallery: photos(32) })
    expect(res).toEqual({ ok: false, error: 'Tu plan permite 25 fotos por propiedad.' })
    expect(db.updates).toHaveLength(0)
  })

  it('sin tope sólo aplica el techo técnico', async () => {
    mockLimit.mockResolvedValue(null)
    const db = fakeDb(existingRow(photos(10))); mockAdmin.mockReturnValue(db.client)
    expect(await updateProperty('p1', { ...base, gallery: photos(60) })).toEqual({ ok: true })
  })

  it('Partner admite 40', async () => {
    mockLimit.mockResolvedValue(40)
    const db = fakeDb(existingRow(photos(10))); mockAdmin.mockReturnValue(db.client)
    expect(await updateProperty('p1', { ...base, gallery: photos(40) })).toEqual({ ok: true })
    expect(await updateProperty('p1', { ...base, gallery: photos(41) })).toEqual({
      ok: false, error: 'Tu plan permite 40 fotos por propiedad.',
    })
  })
})
