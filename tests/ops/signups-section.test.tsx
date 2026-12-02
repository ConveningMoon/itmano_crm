import { describe, expect, it } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import type { SignupSummary } from '@/lib/data/signups'

const { SignupsView } = await import('@/app/(dashboard)/admin/operacion/signups-section')

const item = (over: Partial<SignupSummary['open'][number]> = {}) => ({
  businessName: 'Casa Norte', email: 'ana@example.com', createdAt: '2026-12-01T10:00:00Z',
  status: 'pending', expired: false, reason: null, ...over,
})
const summary = (over: Partial<SignupSummary> = {}): SignupSummary => ({ consumed: 7, pending: 2, failed: 1, open: [item()], ...over })

describe('SignupsView', () => {
  it('muestra los tres conteos', () => {
    const html = renderToStaticMarkup(<SignupsView summary={summary()} />)
    expect(html).toMatch(/Confirmados<\/dt><dd>7</)
    expect(html).toMatch(/Pendientes<\/dt><dd>2</)
    expect(html).toMatch(/Fallidos<\/dt><dd>1</)
  })

  it('una fila por solicitud abierta, con "caducada" cuando expiró', () => {
    const html = renderToStaticMarkup(<SignupsView summary={summary({
      open: [item(), item({ businessName: 'Vieja', email: 'b@example.com', expired: true }), item({ businessName: 'Procesa', email: 'c@example.com', status: 'processing' })],
    })} />)
    expect(html).toContain('Casa Norte')
    expect(html).toContain('Vieja')
    expect(html.match(/caducada/g)).toHaveLength(1)
    expect(html).toContain('Pendiente · caducada')
    expect(html).toContain('Procesando')
  })

  it('señuelos y fallidas se rotulan por su motivo, no como pendientes', () => {
    const html = renderToStaticMarkup(<SignupsView summary={summary({
      open: [
        item({ email: 'd@example.com', reason: 'Ya tenía cuenta' }),
        item({ email: 'e@example.com', status: 'failed', reason: 'Dirección ocupada' }),
        item({ email: 'f@example.com', status: 'failed', reason: 'Error' }),
      ],
    })} />)
    expect(html).toContain('<span>Ya tenía cuenta</span>')
    expect(html).toContain('<span>Dirección ocupada</span>')
    expect(html).toContain('<span>Error</span>')
  })

  it('sin solicitudes abiertas muestra el estado vacío', () => {
    const html = renderToStaticMarkup(<SignupsView summary={summary({ open: [] })} />)
    expect(html).toContain('Sin solicitudes abiertas')
  })
})
