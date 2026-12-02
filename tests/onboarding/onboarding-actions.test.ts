import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }))
vi.mock('@/lib/auth/tenant-context', () => ({ getCurrentTenantContext: vi.fn() }))
vi.mock('@/lib/data/onboarding', () => ({ stampOnboardingDismissed: vi.fn() }))

import { revalidatePath } from 'next/cache'
import { getCurrentTenantContext } from '@/lib/auth/tenant-context'
import { stampOnboardingDismissed } from '@/lib/data/onboarding'
import { dismissOnboarding } from '@/app/(dashboard)/dashboard/onboarding-actions'

const ctxMock = vi.mocked(getCurrentTenantContext)

const stamp = vi.mocked(stampOnboardingDismissed)

const OWNER = { user_id: 'u1', email: 'o@example.com', role: 'agent_owner', tenant_id: 't1', agent_id: null, acting_as_tenant: false } as const

beforeEach(() => {
  vi.clearAllMocks()
  ctxMock.mockResolvedValue(OWNER)
  stamp.mockResolvedValue(null)
})

describe('dismissOnboarding', () => {
  it('el owner la oculta en SU tenant y se refresca el dashboard', async () => {
    expect(await dismissOnboarding()).toEqual({ ok: true })
    expect(stamp).toHaveBeenCalledWith('t1')
    expect(revalidatePath).toHaveBeenCalledWith('/dashboard')
  })

  it.each([
    ['agent',                         { ...OWNER, role: 'agent', agent_id: 'a1' }],
    ['super_admin dentro de un tenant', { ...OWNER, role: 'super_admin', acting_as_tenant: true }],
    ['owner sin tenant',              { ...OWNER, tenant_id: null }],
  ] as const)('%s no escribe', async (_, ctx) => {
    ctxMock.mockResolvedValue(ctx)
    expect(await dismissOnboarding()).toMatchObject({ ok: false })
    expect(stamp).not.toHaveBeenCalled()
    expect(revalidatePath).not.toHaveBeenCalled()
  })

  it('un fallo de la base no enseña el error interno', async () => {
    stamp.mockResolvedValue('column does not exist')
    const res = await dismissOnboarding()
    expect(res).toEqual({ ok: false, error: 'No se pudo ocultar la tarjeta. Inténtalo de nuevo.' })
    expect(revalidatePath).not.toHaveBeenCalled()
  })
})
