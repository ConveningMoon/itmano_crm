import { beforeEach, describe, expect, it, vi } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'

vi.mock('@/lib/auth/tenant-context', () => ({ getCurrentTenantContext: vi.fn() }))
vi.mock('@/lib/data/tenants', () => ({ getTenantRow: vi.fn() }))
vi.mock('@/lib/data/onboarding', () => ({ getOnboardingData: vi.fn(), stampOnboardingDismissed: vi.fn() }))
vi.mock('next/server', () => ({ after: vi.fn() }))
vi.mock('@/app/(dashboard)/dashboard/onboarding-card', () => ({
  OnboardingCard: ({ steps }: { steps: { id: string }[] }) => <div>tarjeta:{steps.length}</div>,
}))

import { getCurrentTenantContext } from '@/lib/auth/tenant-context'
import { getTenantRow } from '@/lib/data/tenants'
import { after } from 'next/server'
import { getOnboardingData, stampOnboardingDismissed } from '@/lib/data/onboarding'
import { OnboardingSection, OnboardingSteps } from '@/app/(dashboard)/dashboard/onboarding-section'
import type { OnboardingData } from '@/lib/onboarding/steps'

const OWNER = { user_id: 'u1', email: 'o@example.com', role: 'agent_owner', tenant_id: 't1', agent_id: null, acting_as_tenant: false } as const
const DATA: OnboardingData = {
  dismissed: false, plan: 'growth', isTrial: true,
  hasLogo: false, hasAreas: false, hasPostalAddress: false,
  activeAgents: 0, ownerTelegram: false, webChannels: 0, webSubmissions: 0, leads: 0, missingSequences: 1,
}

const ALL_DONE: OnboardingData = {
  ...DATA, hasLogo: true, hasAreas: true, hasPostalAddress: true, activeAgents: 1, ownerTelegram: true,
  webChannels: 1, webSubmissions: 1, leads: 1, missingSequences: 0,
}

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(stampOnboardingDismissed).mockResolvedValue(null)
  vi.mocked(getCurrentTenantContext).mockResolvedValue(OWNER)
  vi.mocked(getTenantRow).mockResolvedValue({ onboarding_dismissed_at: null } as never)
  vi.mocked(getOnboardingData).mockResolvedValue(DATA)
})

describe('OnboardingSection', () => {
  it('owner con la tarjeta sin ocultar: se monta', async () => {
    expect(await OnboardingSection()).not.toBeNull()
  })

  it.each([
    ['agent',                          { ...OWNER, role: 'agent', agent_id: 'a1' }],
    ['super_admin dentro de un tenant', { ...OWNER, role: 'super_admin', acting_as_tenant: true }],
    ['super_admin en modo hub',        { ...OWNER, role: 'super_admin', tenant_id: null }],
  ] as const)('%s: nada, y ni consulta', async (_, ctx) => {
    vi.mocked(getCurrentTenantContext).mockResolvedValue(ctx)
    expect(await OnboardingSection()).toBeNull()
    expect(getTenantRow).not.toHaveBeenCalled()
  })

  it('tenant que ya la ocultó (o anterior a la fase 8): nada, sin leer los pasos', async () => {
    vi.mocked(getTenantRow).mockResolvedValue({ onboarding_dismissed_at: '2026-12-02T00:00:00Z' } as never)
    expect(await OnboardingSection()).toBeNull()
    expect(getOnboardingData).not.toHaveBeenCalled()
  })

  it('si no se puede leer el tenant, se registra y no pinta nada', async () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {})
    vi.mocked(getTenantRow).mockResolvedValue(null)
    expect(await OnboardingSection()).toBeNull()
    vi.mocked(getTenantRow).mockRejectedValue(new Error('red'))
    expect(await OnboardingSection()).toBeNull()
    expect(spy).toHaveBeenCalledTimes(2)
    spy.mockRestore()
  })
})

describe('OnboardingSteps', () => {
  const render = async () => renderToStaticMarkup(<>{await OnboardingSteps({ tenantId: 't1', userId: 'u1' })}</>)

  it('lee con el tenant y el usuario de la sesión y pinta la tarjeta', async () => {
    expect(await render()).toContain('tarjeta:7')
    expect(getOnboardingData).toHaveBeenCalledWith('t1', 'u1')
  })

  it('todo hecho: nada', async () => {
    vi.mocked(getOnboardingData).mockResolvedValue(ALL_DONE)
    expect(await render()).toBe('')
  })

  it('todo hecho: se marca una vez, después de responder y no durante el render', async () => {
    vi.mocked(getOnboardingData).mockResolvedValue(ALL_DONE)
    await render()
    expect(after).toHaveBeenCalledOnce()
    expect(stampOnboardingDismissed).not.toHaveBeenCalled()
    await (vi.mocked(after).mock.calls[0][0] as () => Promise<unknown>)()
    expect(stampOnboardingDismissed).toHaveBeenCalledOnce()
    expect(stampOnboardingDismissed).toHaveBeenCalledWith('t1')
  })

  it.each([
    ['falta un paso', { ...ALL_DONE, leads: 0 }],
    ['ya estaba ocultada', { ...ALL_DONE, dismissed: true }],
  ])('%s: no se marca', async (_, data) => {
    vi.mocked(getOnboardingData).mockResolvedValue(data)
    await render()
    expect(after).not.toHaveBeenCalled()
  })

  it('si marcarla falla, se registra y nada se rompe', async () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {})
    vi.mocked(getOnboardingData).mockResolvedValue(ALL_DONE)
    vi.mocked(stampOnboardingDismissed).mockRejectedValue(new Error('red'))
    expect(await render()).toBe('')
    await expect((vi.mocked(after).mock.calls[0][0] as () => Promise<unknown>)()).resolves.toBeUndefined()
    expect(spy.mock.calls[0][0]).toContain('red')
    spy.mockRestore()
  })

  it('si la lectura falla, se registra, no pinta nada y no marca nada', async () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {})
    vi.mocked(getOnboardingData).mockRejectedValue(new Error('boom'))
    expect(await render()).toBe('')
    expect(spy).toHaveBeenCalledOnce()
    expect(spy.mock.calls[0][0]).toContain('boom')
    expect(after).not.toHaveBeenCalled()
    spy.mockRestore()
  })
})
