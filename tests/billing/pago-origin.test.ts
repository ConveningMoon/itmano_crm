import { describe, it, expect } from 'vitest'
import { pagoOrigin } from '@/app/pago/origin'

describe('pagoOrigin', () => {
  it('desde=crm vuelve sola a Configuración y no ofrece seguir con la prueba', () => {
    expect(pagoOrigin('crm')).toEqual({
      volverA:         '/settings?tab=cuenta',
      etiqueta:        'Ir a Configuración',
      volviendo:       'Gracias. Te llevamos de vuelta a Configuración…',
      seguirConPrueba: null,
    })
  })

  it('desde=registro vuelve a la bienvenida y ofrece seguir con la prueba', () => {
    const o = pagoOrigin('registro')
    expect(o.volverA).toBe('/dashboard?bienvenida=1')
    expect(o.volviendo).toContain('Te llevamos a tu cuenta')
    expect(o.seguirConPrueba).toBe('/dashboard?bienvenida=1')
  })

  it.each([null, '', 'otro', 'https://evil.example', '__proto__', 'constructor'])(
    'desde=%s no vuelve sola y apunta a Configuración', desde => {
      expect(pagoOrigin(desde)).toMatchObject({ volverA: '/settings?tab=cuenta', volviendo: null, seguirConPrueba: null })
    },
  )
})
