import { describe, it, expect } from 'vitest'
import { signupConfirmEmail, signupExistingAccountEmail } from '@/lib/signup/emails'

const url = 'https://app.example.com/registro/confirmar?token=abc_123'

describe('signupConfirmEmail', () => {
  const email = signupConfirmEmail({ businessName: 'Casa & Co', url })

  it('el asunto nombra al negocio', () => {
    expect(email.subject).toContain('Casa & Co')
  })

  it('el html lleva el enlace, el botón y la caducidad de 24 horas', () => {
    expect(email.html).toContain(url)
    expect(email.html).toContain('Crear mi cuenta')
    expect(email.html).toContain('24 horas')
    expect(email.html).toContain('Si no fuiste tú')
  })

  it('escapa el nombre del negocio en el html', () => {
    const evil = signupConfirmEmail({ businessName: '<script>x</script>', url })
    expect(evil.html).not.toContain('<script>x</script>')
    expect(evil.html).toContain('&lt;script&gt;')
  })

  it('el texto plano lleva el enlace', () => {
    expect(email.text).toContain(url)
    expect(email.text).toContain('24 horas')
  })
})

describe('signupExistingAccountEmail', () => {
  const email = signupExistingAccountEmail({ loginUrl: 'https://app.example.com/login' })

  it('avisa que ya hay cuenta y enlaza al login', () => {
    expect(email.subject).toMatch(/ya tienes una cuenta/i)
    expect(email.html).toContain('Ya existe una cuenta de ITMANO con este correo')
    expect(email.html).toContain('Iniciar sesión')
    expect(email.html).toContain('https://app.example.com/login')
    expect(email.text).toContain('https://app.example.com/login')
  })
})

describe('plantillas de registro', () => {
  it('ninguna contiene "undefined"', () => {
    const all = [
      signupConfirmEmail({ businessName: 'Equipo Sol', url }),
      signupExistingAccountEmail({ loginUrl: 'https://app.example.com/login' }),
    ]
    for (const e of all) {
      expect(`${e.subject}${e.html}${e.text}`).not.toContain('undefined')
    }
  })
})
