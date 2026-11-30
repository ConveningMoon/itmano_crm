import { describe, it, expect, vi, beforeEach } from 'vitest'

// updateProperty y deleteProperty escriben con `.eq('tenant_id', …)` además del
// id: el tenant de la fila leída y autorizada. Para el super_admin (sin tenant
// en contexto) es el de la propiedad, así que sigue operando entre tenants.

vi.mock('next/cache', () => ({ revalidatePath: vi.fn(), updateTag: vi.fn() }))
vi.mock('@/lib/auth/tenant-context', () => ({ getCurrentTenantContext: vi.fn() }))
vi.mock('@/lib/supabase/admin', () => ({ createAdminClient: vi.fn() }))
vi.mock('@/lib/subscriptions/entitlements-server', () => ({ assertEntitlement: vi.fn(async () => null) }))
vi.mock('@/lib/subscriptions/photo-limit-server', () => ({ getPhotoLimit: vi.fn(async () => null) }))

import { getCurrentTenantContext } from '@/lib/auth/tenant-context'
import { createAdminClient } from '@/lib/supabase/admin'
import { deleteProperty, updateProperty, type PropertyInput } from '@/app/(dashboard)/properties/actions'

const mockCtx = getCurrentTenantContext as unknown as ReturnType<typeof vi.fn>
const mockAdmin = createAdminClient as unknown as ReturnType<typeof vi.fn>

interface Op { op: 'select' | 'update' | 'delete'; eqs: Array<[string, unknown]> }

function fakeDb(existing: Record<string, unknown> | null) {
  const ops: Op[] = []
  const client = {
    from: () => {
      const op: Op = { op: 'select', eqs: [] }
      ops.push(op)
      const q: Record<string, unknown> = {}
      Object.assign(q, {
        select: () => q,
        update: () => { op.op = 'update'; return q },
        delete: () => { op.op = 'delete'; return q },
        eq: (col: string, val: unknown) => { op.eqs.push([col, val]); return q },
        maybeSingle: async () => ({ data: existing, error: null }),
        then: (res: (v: unknown) => void) => res({ data: null, error: null }),
      })
      return q
    },
    storage: {
      from: () => ({
        list: async () => ({ data: [], error: null }),
        remove: async () => ({ data: [], error: null }),
      }),
    },
  }
  mockAdmin.mockReturnValue(client)
  return ops
}

const row = { tenant_id: 't2', created_by_user_id: 'u1', published_to_web: false, gallery: [], slug: null }
const input = { address: '1 Main St', property_type: 'residential', published_to_web: false } as unknown as PropertyInput

beforeEach(() => {
  mockCtx.mockReset(); mockAdmin.mockReset()
})

describe('filtro de tenant al escribir propiedades', () => {
  it('updateProperty: el owner lee y escribe acotado a su tenant', async () => {
    mockCtx.mockResolvedValue({ role: 'agent_owner', tenant_id: 't2', user_id: 'u1' })
    const ops = fakeDb(row)
    expect(await updateProperty('p1', input)).toEqual({ ok: true })
    expect(ops[0].eqs).toEqual([['id', 'p1'], ['tenant_id', 't2']])
    const write = ops.find(o => o.op === 'update')!
    expect(write.eqs).toEqual([['id', 'p1'], ['tenant_id', 't2']])
  })

  it('updateProperty: super_admin sin tenant escribe con el tenant de la fila', async () => {
    mockCtx.mockResolvedValue({ role: 'super_admin', tenant_id: null, user_id: 'su' })
    const ops = fakeDb(row)
    expect(await updateProperty('p1', input)).toEqual({ ok: true })
    expect(ops[0].eqs).toEqual([['id', 'p1']])
    expect(ops.find(o => o.op === 'update')!.eqs).toEqual([['id', 'p1'], ['tenant_id', 't2']])
  })

  it('deleteProperty: el owner lee y borra acotado a su tenant', async () => {
    mockCtx.mockResolvedValue({ role: 'agent_owner', tenant_id: 't2', user_id: 'u1' })
    const ops = fakeDb(row)
    expect(await deleteProperty('p1')).toEqual({ ok: true })
    expect(ops[0].eqs).toEqual([['id', 'p1'], ['tenant_id', 't2']])
    expect(ops.find(o => o.op === 'delete')!.eqs).toEqual([['id', 'p1'], ['tenant_id', 't2']])
  })

  it('deleteProperty: super_admin sin tenant borra con el tenant de la fila', async () => {
    mockCtx.mockResolvedValue({ role: 'super_admin', tenant_id: null, user_id: 'su' })
    const ops = fakeDb(row)
    expect(await deleteProperty('p1')).toEqual({ ok: true })
    expect(ops[0].eqs).toEqual([['id', 'p1']])
    expect(ops.find(o => o.op === 'delete')!.eqs).toEqual([['id', 'p1'], ['tenant_id', 't2']])
  })

  it('deleteProperty: una propiedad de otro tenant no se encuentra ni se borra', async () => {
    mockCtx.mockResolvedValue({ role: 'agent_owner', tenant_id: 't1', user_id: 'u1' })
    const ops = fakeDb(null)
    expect(await deleteProperty('p1')).toEqual({ ok: false, error: 'Propiedad no encontrada' })
    expect(ops.some(o => o.op === 'delete')).toBe(false)
  })
})
