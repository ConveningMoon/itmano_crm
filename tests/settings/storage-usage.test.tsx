import { describe, it, expect, vi, beforeEach } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'

vi.mock('@/lib/supabase/admin', () => ({ createAdminClient: vi.fn() }))
vi.mock('@/lib/auth/tenant-context', () => ({ getCurrentTenantContext: vi.fn() }))

import { createAdminClient } from '@/lib/supabase/admin'
import { getCurrentTenantContext } from '@/lib/auth/tenant-context'
import { getTenantStorageUsage, type TenantStorageUsage } from '@/lib/data/storage'
import {
  StorageUsageCard, StorageUsageSection, formatStorageBytes,
} from '@/app/(dashboard)/settings/storage-usage-section'

const adminMock = createAdminClient as unknown as ReturnType<typeof vi.fn>
const ctxMock = getCurrentTenantContext as unknown as ReturnType<typeof vi.fn>

const MB = 1024 * 1024

function fakeRpc(result: { data: unknown; error: { message: string } | null }) {
  const rpc = vi.fn().mockResolvedValue(result)
  adminMock.mockReturnValue({ rpc })
  return rpc
}

beforeEach(() => {
  adminMock.mockReset()
  ctxMock.mockReset()
})

describe('getTenantStorageUsage', () => {
  it('llama a tenant_storage_usage con el tenant y suma los cuatro buckets', async () => {
    const rpc = fakeRpc({
      data: [
        { bucket_id: 'property-media', bytes: 3 * MB, objects: 10 },
        // bigint puede llegar como string.
        { bucket_id: 'studio-images', bytes: String(MB), objects: '2' },
        // Un bucket ajeno no se atribuye ni suma.
        { bucket_id: 'otro-bucket', bytes: 99 * MB, objects: 99 },
      ],
      error: null,
    })

    const usage = await getTenantStorageUsage('tenant-a')

    expect(rpc).toHaveBeenCalledWith('tenant_storage_usage', { p_tenant_id: 'tenant-a' })
    expect(usage).toEqual({
      totalBytes: 4 * MB,
      totalObjects: 12,
      buckets: [
        { key: 'property-media',   label: 'Fotos y fichas de propiedades', bytes: 3 * MB, objects: 10 },
        { key: 'newsletter-media', label: 'Newsletters',                   bytes: 0,      objects: 0 },
        { key: 'tenant-assets',    label: 'Marca, equipo y páginas',       bytes: 0,      objects: 0 },
        { key: 'studio-images',    label: 'Estudio',                       bytes: MB,     objects: 2 },
      ],
    })
  })

  it('sin objetos devuelve los cuatro buckets en cero', async () => {
    fakeRpc({ data: [], error: null })
    const usage = await getTenantStorageUsage('tenant-a')
    expect(usage?.totalBytes).toBe(0)
    expect(usage?.totalObjects).toBe(0)
    expect(usage?.buckets).toHaveLength(4)
  })

  it('error del RPC → null y se registra', async () => {
    fakeRpc({ data: null, error: { message: 'boom' } })
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {})
    expect(await getTenantStorageUsage('tenant-a')).toBeNull()
    expect(spy).toHaveBeenCalledOnce()
    spy.mockRestore()
  })
})

describe('formatStorageBytes', () => {
  it('MB con un decimal; KB por debajo de 1 MB', () => {
    expect(formatStorageBytes(0)).toBe('0 KB')
    expect(formatStorageBytes(512 * 1024)).toBe('512 KB')
    expect(formatStorageBytes(MB)).toBe('1.0 MB')
    expect(formatStorageBytes(220.44 * MB)).toBe('220.4 MB')
  })
})

describe('StorageUsageCard', () => {
  const usage: TenantStorageUsage = {
    totalBytes: 4 * MB,
    totalObjects: 12,
    buckets: [
      { key: 'property-media',   label: 'Fotos y fichas de propiedades', bytes: 3 * MB, objects: 10 },
      { key: 'newsletter-media', label: 'Newsletters',                   bytes: 0,      objects: 0 },
      { key: 'tenant-assets',    label: 'Marca, equipo y páginas',       bytes: 0,      objects: 0 },
      { key: 'studio-images',    label: 'Estudio',                       bytes: MB,     objects: 1 },
    ],
  }

  it('pinta el total y el desglose con barras proporcionales', () => {
    const html = renderToStaticMarkup(<StorageUsageCard usage={usage} />)
    expect(html).toContain('Tu almacenamiento')
    expect(html).toContain('4.0 MB · 12 archivos')
    expect(html).toContain('Fotos y fichas de propiedades')
    expect(html).toContain('3.0 MB · 10 archivos')
    expect(html).toContain('1.0 MB · 1 archivo<')
    expect(html).toContain('width:75%')
    expect(html).toContain('width:25%')
    expect(html).toContain('width:0%')
  })
})

describe('StorageUsageSection', () => {
  const owner = { user_id: 'u1', email: 'o@example.com', role: 'agent_owner', tenant_id: 'tenant-a', agent_id: null, acting_as_tenant: false }

  it('usa el tenant de la sesión', async () => {
    ctxMock.mockResolvedValue(owner)
    const rpc = fakeRpc({ data: [], error: null })
    const el = await StorageUsageSection()
    expect(el).not.toBeNull()
    expect(rpc).toHaveBeenCalledWith('tenant_storage_usage', { p_tenant_id: 'tenant-a' })
  })

  it('no se muestra al rol agent ni consulta', async () => {
    ctxMock.mockResolvedValue({ ...owner, role: 'agent', agent_id: 'ag1' })
    const rpc = fakeRpc({ data: [], error: null })
    expect(await StorageUsageSection()).toBeNull()
    expect(rpc).not.toHaveBeenCalled()
  })

  it('si la lectura falla no pinta nada', async () => {
    ctxMock.mockResolvedValue(owner)
    fakeRpc({ data: null, error: { message: 'boom' } })
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {})
    expect(await StorageUsageSection()).toBeNull()
    spy.mockRestore()
  })
})
