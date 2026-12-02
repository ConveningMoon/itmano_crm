import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/supabase/admin', () => ({ createAdminClient: vi.fn() }))
vi.mock('@/lib/data/tenants', () => ({ getTenantRow: vi.fn() }))
vi.mock('@/lib/data/subscriptions', () => ({ getSubscription: vi.fn() }))
vi.mock('@/lib/data/tag-sequences', () => ({ getTagSequenceCoverageStrict: vi.fn() }))

import { createAdminClient } from '@/lib/supabase/admin'
import { getTenantRow } from '@/lib/data/tenants'
import { getSubscription } from '@/lib/data/subscriptions'
import { getTagSequenceCoverageStrict } from '@/lib/data/tag-sequences'
import { getOnboardingData, stampOnboardingDismissed } from '@/lib/data/onboarding'

type Result = { data?: unknown; count?: number | null; error?: { message: string } | null }
interface Call { table: string; columns: string; options: unknown; filters: unknown[][] }

function fakeDb(results: Record<string, Result>) {
  const calls: Call[] = []
  vi.mocked(createAdminClient).mockReturnValue({
    from(table: string) {
      const call: Call = { table, columns: '', options: undefined, filters: [] }
      calls.push(call)
      const result = { data: null, count: null, error: null, ...results[table] }
      const chain: Record<string, unknown> = {
        select: (c: string, o: unknown) => { call.columns = c; call.options = o; return chain },
        update: (p: unknown) => { call.options = p; return chain },
        maybeSingle: async () => result,
        then: (res: (v: unknown) => unknown) => res(result),
      }
      for (const op of ['eq', 'in', 'is']) {
        chain[op] = (...args: unknown[]) => { call.filters.push([op, ...args]); return chain }
      }
      return chain
    },
  } as never)
  return calls
}

const OK: Record<string, Result> = {
  agents:               { count: 2 },
  user_profiles:        { data: { telegram_chat_id: '123' } },
  acquisition_channels: { count: 1 },
  form_submissions:     { count: 4 },
  leads:                { count: 9 },
}

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(getTenantRow).mockResolvedValue({
    logo_url: 'https://example.com/l.webp', primary_areas: ['Kissimmee'], postal_address: '123 Main St',
    onboarding_dismissed_at: null,
  } as never)
  vi.mocked(getSubscription).mockResolvedValue({ plan: 'partner', status: 'trial' } as never)
  vi.mocked(getTagSequenceCoverageStrict).mockResolvedValue([])
})

describe('getOnboardingData', () => {
  it('junta los datos de todas las lecturas', async () => {
    fakeDb(OK)
    expect(await getOnboardingData('t1', 'u1')).toEqual({
      dismissed: false, plan: 'partner', isTrial: true,
      hasLogo: true, hasAreas: true, hasPostalAddress: true,
      activeAgents: 2, ownerTelegram: true, webChannels: 1, webSubmissions: 4, leads: 9, missingSequences: 0,
    })
  })

  it('toda consulta filtra por el tenant y los conteos no traen filas', async () => {
    const calls = fakeDb(OK)
    await getOnboardingData('t1', 'u1')
    for (const c of calls) expect(c.filters, c.table).toContainEqual(['eq', 'tenant_id', 't1'])
    for (const c of calls.filter(c => c.table !== 'user_profiles')) {
      expect(c.options, c.table).toEqual({ count: 'exact', head: true })
    }
    expect(calls.find(c => c.table === 'user_profiles')!.filters).toContainEqual(['eq', 'id', 'u1'])
    expect(calls.find(c => c.table === 'agents')!.filters).toContainEqual(['eq', 'active', true])
  })

  it('la web cuenta sólo canales de formulario no archivados, y los envíos de esos mismos', async () => {
    const calls = fakeDb(OK)
    await getOnboardingData('t1', 'u1')
    const types = ['lead_magnet', 'event', 'contact_form']
    expect(calls.find(c => c.table === 'acquisition_channels')!.filters).toEqual(expect.arrayContaining([
      ['in', 'channel_type', types], ['is', 'archived_at', null],
    ]))
    expect(calls.find(c => c.table === 'form_submissions')!.filters).toEqual(expect.arrayContaining([
      ['in', 'acquisition_channels.channel_type', types], ['is', 'acquisition_channels.archived_at', null],
    ]))
  })

  it('una dirección en blanco o zonas vacías no cuentan', async () => {
    fakeDb(OK)
    vi.mocked(getTenantRow).mockResolvedValue({
      logo_url: null, primary_areas: ['  '], postal_address: '   ', onboarding_dismissed_at: '2026-12-02T00:00:00Z',
    } as never)
    expect(await getOnboardingData('t1', 'u1')).toMatchObject({
      dismissed: true, hasLogo: false, hasAreas: false, hasPostalAddress: false,
    })
  })

  it('sin suscripción cae a Esencial, como el resto del dashboard', async () => {
    fakeDb(OK)
    vi.mocked(getSubscription).mockResolvedValue(null)
    expect(await getOnboardingData('t1', 'u1')).toMatchObject({ plan: 'esencial', isTrial: false })
  })

  it.each(Object.keys(OK))('si falla la lectura de %s, lanza en vez de inventar un paso pendiente', async table => {
    fakeDb({ ...OK, [table]: { error: { message: 'boom' } } })
    await expect(getOnboardingData('t1', 'u1')).rejects.toThrow('boom')
  })

  it('si falla la cobertura de correos, lanza', async () => {
    fakeDb(OK)
    vi.mocked(getTagSequenceCoverageStrict).mockRejectedValue(new Error('boom'))
    await expect(getOnboardingData('t1', 'u1')).rejects.toThrow('boom')
  })

  // PostgREST contesta un HEAD fallido sin cuerpo y supabase-js puede no dar error.
  it('un conteo sin número es un fallo, no un cero', async () => {
    fakeDb({ ...OK, leads: { count: null } })
    await expect(getOnboardingData('t1', 'u1')).rejects.toThrow()
  })

  it('sin fila del tenant lanza', async () => {
    fakeDb(OK)
    vi.mocked(getTenantRow).mockResolvedValue(null)
    await expect(getOnboardingData('t1', 'u1')).rejects.toThrow()
  })
})

describe('stampOnboardingDismissed', () => {
  it('escribe una sola vez: sólo en ese tenant y si no estaba ya ocultada', async () => {
    const calls = fakeDb({})
    expect(await stampOnboardingDismissed('t1')).toBeNull()
    expect(calls).toHaveLength(1)
    expect(calls[0]).toMatchObject({
      table: 'tenants',
      options: { onboarding_dismissed_at: expect.stringMatching(/^\d{4}-\d\d-\d\dT/) },
      filters: [['eq', 'id', 't1'], ['is', 'onboarding_dismissed_at', null]],
    })
  })

  it('un fallo se registra y se devuelve', async () => {
    fakeDb({ tenants: { error: { message: 'boom' } } })
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {})
    expect(await stampOnboardingDismissed('t1')).toBe('boom')
    expect(spy).toHaveBeenCalledOnce()
    spy.mockRestore()
  })
})
