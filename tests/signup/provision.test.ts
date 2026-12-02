import { describe, it, expect, vi } from 'vitest'
import { provisionTenant } from '@/lib/tenants/provision'
import { TRIAL } from '@/lib/plans'

function dbWith(result: { data: unknown; error: { message: string; code?: string } | null }) {
  const rpc = vi.fn().mockResolvedValue(result)
  return { db: { rpc } as never, rpc }
}

describe('provisionTenant', () => {
  it('llama provision_tenant con el plan de la prueba y su presupuesto', async () => {
    const { db, rpc } = dbWith({ data: 'tenant-mi-equipo', error: null })
    const res = await provisionTenant(db, { name: 'Mi Equipo', slug: 'mi-equipo', plan: 'esencial', startTrial: true })
    expect(res).toEqual({ ok: true, tenantId: 'tenant-mi-equipo' })
    expect(rpc).toHaveBeenCalledWith('provision_tenant', expect.objectContaining({
      p_id: 'tenant-mi-equipo',
      p_name: 'Mi Equipo',
      p_slug: 'mi-equipo',
      p_plan: TRIAL.plan,
      p_trial: true,
      p_ai_budget: 25,
      p_owner_user_id: null,
      p_signup_request_id: null,
    }))
  })

  it('sin prueba usa el plan elegido y su presupuesto', async () => {
    const { db, rpc } = dbWith({ data: 'tenant-a-b', error: null })
    await provisionTenant(db, { name: 'A', slug: 'a-b', plan: 'partner', startTrial: false, primaryColor: '#112233', ownerUserId: 'u1', signupRequestId: 'r1' })
    const args = rpc.mock.calls[0][1]
    expect(args).toMatchObject({ p_plan: 'partner', p_trial: false, p_color: '#112233', p_owner_user_id: 'u1', p_signup_request_id: 'r1' })
    expect(args.p_ai_budget).toBeGreaterThan(25)
  })

  it('mapea slug_taken', async () => {
    const { db } = dbWith({ data: null, error: { message: 'slug_taken: tenant-x' } })
    const res = await provisionTenant(db, { name: 'X', slug: 'x-y', plan: 'esencial', startTrial: true })
    expect(res).toMatchObject({ ok: false, error: 'slug_taken' })
  })

  it.each([
    ['P0001', true], ['23505', true], ['40P01', true], ['XX000', true],
    ['', false], [undefined, false], ['ECONNRESET', false], ['EPIPE', false], ['PGRST003', false],
    ['08006', false], ['57P01', false], ['40003', false],
  ])('código %s → fallo definitivo: %s', async (code, definite) => {
    const { db } = dbWith({ data: null, error: { message: 'boom', code } })
    const res = await provisionTenant(db, { name: 'X', slug: 'x-y', plan: 'esencial', startTrial: true })
    expect(res).toMatchObject({ ok: false, definite })
  })

  it('mapea otros errores a unknown', async () => {
    const { db } = dbWith({ data: null, error: { message: 'boom' } })
    const res = await provisionTenant(db, { name: 'X', slug: 'x-y', plan: 'esencial', startTrial: true })
    expect(res).toMatchObject({ ok: false, error: 'unknown', message: 'boom' })
  })
})
