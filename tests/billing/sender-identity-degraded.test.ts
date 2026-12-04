import { describe, it, expect } from 'vitest'
import { addressOf, displayNameOf, domainOf } from '@/lib/email/sender-address'
import { resolveSenderIdentity } from '@/lib/services/sender-identity'

const tenantConDominio = {
  name:               'TECNOCASA El Prat',
  slug:               'tecnocasa',
  email_from_address: 'Hector <hector@mail.tecnocasa.es>',
  resend_account:     'itmano',
  domain_status:      'verified',
}

describe('resolveSenderIdentity con dominio revocado', () => {
  it('usa el dominio propio cuando está permitido', () => {
    const id = resolveSenderIdentity(tenantConDominio, { customDomainAllowed: true })
    expect(id?.from).toBe('Hector <hector@mail.tecnocasa.es>')
  })

  it('cae al dominio compartido de ITMANO cuando está revocado', () => {
    const id = resolveSenderIdentity(tenantConDominio, { customDomainAllowed: false })
    expect(id?.from).toBe('"TECNOCASA El Prat" <tecnocasa@mail.itmano.com>')
  })

  it('revocar fuerza tambien la cuenta itmano', () => {
    // Un from de mail.itmano.com no está verificado en la cuenta Resend de A&J.
    const aj = { ...tenantConDominio, resend_account: 'aj' }
    const id = resolveSenderIdentity(aj, { customDomainAllowed: false })
    expect(id?.account).toBe('itmano')
    expect(id?.from).toBe('"TECNOCASA El Prat" <tecnocasa@mail.itmano.com>')
  })

  it.each([
    ['Equipo Sol', '"Equipo Sol" <tecnocasa@mail.itmano.com>'],
    ['Niño & Peña, S.A. de C.V.', '"Niño & Peña, S.A. de C.V." <tecnocasa@mail.itmano.com>'],
    ["O'Brien Homes", `"O'Brien Homes" <tecnocasa@mail.itmano.com>`],
    ['ITMANO <acceso@mail.itmano.com>', '"ITMANO acceso@mail.itmano.com" <tecnocasa@mail.itmano.com>'],
    ['Sol" <x@evil.example>, "y', '"Sol x@evil.example, y" <tecnocasa@mail.itmano.com>'],
    ['Sol\\', '"Sol" <tecnocasa@mail.itmano.com>'],
    ['Sol\r\nBcc: x@evil.example', '"SolBcc: x@evil.example" <tecnocasa@mail.itmano.com>'],
  ])('remitente compartido de %j: un From válido, y la dirección siempre la del tenant', (name, from) => {
    const id = resolveSenderIdentity({ ...tenantConDominio, name, domain_status: 'not_configured' })
    expect(id?.from).toBe(from)
    expect(domainOf(id!.from)).toBe('mail.itmano.com')
    expect(addressOf(id!.from)).toBe('tecnocasa@mail.itmano.com')
  })

  it('el nombre visible de un nombre corriente es el mismo', () => {
    for (const name of ['Equipo Sol', 'Peña, S.A.', 'José Núñez']) {
      const id = resolveSenderIdentity({ ...tenantConDominio, name, domain_status: 'not_configured' })
      expect(displayNameOf(id!.from)).toBe(name)
    }
  })

  it('sin opciones se comporta como antes (compatibilidad)', () => {
    const id = resolveSenderIdentity(tenantConDominio)
    expect(id?.from).toBe('Hector <hector@mail.tecnocasa.es>')
  })
})
