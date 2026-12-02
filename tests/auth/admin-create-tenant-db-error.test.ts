import { describe, it, expect, vi } from 'vitest'

// isSlugTaken lanza si la base falla: createTenant lo traduce a un error en
// español en vez de dejar escapar la excepción (y nunca llega a aprovisionar).
const rpc = vi.hoisted(() => vi.fn())
vi.mock('@/lib/auth/tenant-context', () => ({
  getCurrentTenantContext: async () => ({ user_id: 'u', role: 'super_admin', tenant_id: null }),
}))
vi.mock('@/lib/supabase/admin', () => ({
  createAdminClient: () => ({
    rpc,
    from: () => {
      const q: Record<string, unknown> = {}
      for (const m of ['select', 'eq', 'in', 'gt', 'neq', 'limit']) q[m] = () => q
      q.maybeSingle = async () => ({ data: null, error: { message: 'connection terminated' } })
      return q
    },
  }),
}))

import { createTenant } from '@/app/(dashboard)/admin/actions'

describe('createTenant — la comprobación del slug falla', () => {
  it('devuelve un error claro, registra el detalle y no aprovisiona', async () => {
    const err = vi.spyOn(console, 'error').mockImplementation(() => {})
    const res = await createTenant({ name: 'Equipo Sol', slug: 'equipo-sol' })
    expect(res).toEqual({ ok: false, error: 'No se pudo comprobar si la dirección está libre. Intenta de nuevo.' })
    expect(rpc).not.toHaveBeenCalled()
    expect(err.mock.calls.some(c => String(c[0]).includes('connection terminated'))).toBe(true)
    err.mockRestore()
  })
})
