import { beforeEach, describe, expect, it, vi } from 'vitest'

// La dirección postal del negocio (CAN-SPAM) se edita desde "Tu negocio".
// Los envíos grupales leen la MISMA columna `tenants.postal_address`.

const update = vi.fn()
const eq = vi.fn()

vi.mock('@/lib/supabase/admin', () => ({
  createAdminClient: () => ({
    from: () => ({
      update: (v: unknown) => { update(v); return { eq: (...a: unknown[]) => { eq(...a); return Promise.resolve({ error: null }) } } },
    }),
  }),
}))
vi.mock('@/lib/data/tenants', async importOriginal => ({
  ...(await importOriginal<typeof import('@/lib/data/tenants')>()),
  getTenantRow: vi.fn(),
}))

import {
  BUSINESS_PROFILE_COLUMNS, BusinessProfileSchema, mapBusinessProfile, saveBusinessProfile,
} from '@/lib/data/business-profile'
import { TENANT_ROW_COLUMNS } from '@/lib/data/tenants'
import { EMPTY_PROFILE, postalAddressToSave } from '@/lib/business/profile'

const base = { ...EMPTY_PROFILE }

beforeEach(() => { update.mockClear(); eq.mockClear() })

describe('dirección postal del perfil', () => {
  it('mapBusinessProfile la expone como postalAddress', () => {
    expect(mapBusinessProfile({ postal_address: 'Calle 1, Miami FL' }).postalAddress).toBe('Calle 1, Miami FL')
    expect(mapBusinessProfile({}).postalAddress).toBeNull()
    expect(mapBusinessProfile(null)).toEqual(EMPTY_PROFILE)
  })

  it('se lee con las dos listas de columnas (fila compartida y perfil)', () => {
    expect(BUSINESS_PROFILE_COLUMNS).toContain('postal_address')
    expect(TENANT_ROW_COLUMNS).toContain('postal_address')
  })

  it('saveBusinessProfile envía postal_address recortada, filtrando por tenant', async () => {
    const res = await saveBusinessProfile('t1', { ...base, postalAddress: '  Calle 1, Miami FL  ' })
    expect(res).toEqual({ ok: true })
    expect(update).toHaveBeenCalledWith(expect.objectContaining({ postal_address: 'Calle 1, Miami FL' }))
    expect(eq).toHaveBeenCalledWith('id', 't1')
  })

  it('una dirección vacía o en blanco se guarda como null', async () => {
    await saveBusinessProfile('t1', { ...base, postalAddress: '   ' })
    expect(update).toHaveBeenCalledWith(expect.objectContaining({ postal_address: null }))
    await saveBusinessProfile('t1', { ...base, postalAddress: null })
    expect(update).toHaveBeenLastCalledWith(expect.objectContaining({ postal_address: null }))
  })

  it('omitir postalAddress no toca la columna guardada', async () => {
    const sin: Omit<typeof base, 'postalAddress'> & { postalAddress?: string | null } = { ...base }
    delete sin.postalAddress
    await saveBusinessProfile('t1', sin)
    expect(update.mock.calls[0][0]).not.toHaveProperty('postal_address')
    await saveBusinessProfile('t1', { ...sin, postalAddress: undefined })
    expect(update.mock.calls[1][0]).not.toHaveProperty('postal_address')
  })

  it('rechaza más de 300 caracteres, igual que savePostalAddress', () => {
    expect(BusinessProfileSchema.safeParse({ ...base, postalAddress: 'x'.repeat(301) }).success).toBe(false)
    expect(BusinessProfileSchema.safeParse({ ...base, postalAddress: 'x'.repeat(300) }).success).toBe(true)
  })
})

describe('postalAddressToSave (pestaña vieja no pisa la dirección)', () => {
  it('sin cambios respecto a la cargada -> undefined (no se envía)', () => {
    expect(postalAddressToSave('Calle 1', 'Calle 1')).toBeUndefined()
    expect(postalAddressToSave('  Calle 1 ', 'Calle 1')).toBeUndefined()
    expect(postalAddressToSave('', null)).toBeUndefined()
  })
  it('cambiada -> el valor recortado; vaciada -> null', () => {
    expect(postalAddressToSave(' Calle 2 ', 'Calle 1')).toBe('Calle 2')
    expect(postalAddressToSave('', 'Calle 1')).toBeNull()
    expect(postalAddressToSave('Calle 1', null)).toBe('Calle 1')
  })
})
