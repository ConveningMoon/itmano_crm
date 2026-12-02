// De dónde viene quien abre /pago (`?desde=`) y a dónde vuelve. Los destinos son
// fijos: el parámetro sólo elige entre ellos.

export interface PagoOrigin {
  volverA:         string
  etiqueta:        string
  /** Texto al completar mientras vuelve sola. null = se queda en la confirmación. */
  volviendo:       string | null
  /** Enlace para quien puede dejar el pago para después. */
  seguirConPrueba: string | null
}

const CONFIGURACION = { volverA: '/settings?tab=cuenta', etiqueta: 'Ir a Configuración' }
const BIENVENIDA = '/dashboard?bienvenida=1'

export function pagoOrigin(desde: string | null): PagoOrigin {
  switch (desde) {
    // "Pagar ahora" de Configuración → Suscripción.
    case 'crm':
      return { ...CONFIGURACION, volviendo: 'Gracias. Te llevamos de vuelta a Configuración…', seguirConPrueba: null }
    // Alta con plan de pago: la cuenta ya existe, en prueba.
    case 'registro':
      return {
        volverA:         BIENVENIDA,
        etiqueta:        'Ir a mi cuenta',
        volviendo:       'Gracias. Te llevamos a tu cuenta…',
        seguirConPrueba: BIENVENIDA,
      }
    // Un correo de Paddle: puede no haber sesión.
    default:
      return { ...CONFIGURACION, volviendo: null, seguirConPrueba: null }
  }
}
