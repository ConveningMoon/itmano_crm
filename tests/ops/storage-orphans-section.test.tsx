import { describe, expect, it, vi } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import type { StorageOrphansSummary } from '@/lib/data/storage-orphans'

// La acción es de servidor: aquí sólo importa qué pinta la sección.
vi.mock('@/app/(dashboard)/admin/operacion/actions', () => ({ deleteStorageOrphans: vi.fn() }))

const { StorageOrphansView } = await import('@/app/(dashboard)/admin/operacion/storage-orphans-section')

const MB = 1024 * 1024
const summary = (over: Partial<StorageOrphansSummary> = {}): StorageOrphansSummary => ({
  total: 2,
  bytes: 3 * MB,
  byBucket: [{ bucket: 'property-media', count: 1, bytes: 2 * MB }, { bucket: 'studio-images', count: 1, bytes: MB }],
  detectedAt: '2026-11-30T06:00:00Z',
  items: [
    { bucket: 'property-media', name: 't1/props/una-ruta-larga.jpg', sizeBytes: 2 * MB, objectCreatedAt: '2026-11-01T00:00:00Z', publicUrl: 'https://abc.supabase.co/storage/v1/object/public/property-media/t1/props/una-ruta-larga.jpg' },
    { bucket: 'studio-images', name: 't1/x.png', sizeBytes: MB, objectCreatedAt: null, publicUrl: 'https://abc.supabase.co/storage/v1/object/public/studio-images/t1/x.png' },
  ],
  ...over,
})

describe('StorageOrphansView', () => {
  it('sin huérfanos muestra el estado vacío y no el botón', () => {
    const html = renderToStaticMarkup(<StorageOrphansView summary={summary({ total: 0, bytes: 0, byBucket: [], items: [], detectedAt: null })} />)
    expect(html).toContain('Sin huérfanos')
    expect(html).not.toContain('Borrar')
    expect(html).toContain('más de 7 días')
  })

  it('con huérfanos: totales, buckets, lista con enlace y botón', () => {
    const html = renderToStaticMarkup(<StorageOrphansView summary={summary()} />)
    expect(html).toContain('2 archivos · 3 MB')
    expect(html).toContain('property-media')
    expect(html).toContain('Borrar 2 huérfanos (3 MB)')
    expect(html).toContain('title="t1/props/una-ruta-larga.jpg"')
    expect(html).toContain('href="https://abc.supabase.co/storage/v1/object/public/property-media/t1/props/una-ruta-larga.jpg"')
    expect(html).toContain('target="_blank"')
    expect(html).toContain('web externa')
  })

  it('avisa cuando la lista no muestra todos', () => {
    const html = renderToStaticMarkup(<StorageOrphansView summary={summary({ total: 80 })} />)
    expect(html).toContain('Se muestran los 50 más pesados de 80')
  })
})
