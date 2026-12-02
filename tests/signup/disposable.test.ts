import { describe, it, expect } from 'vitest'
import { isDisposableEmail } from '@/lib/signup/disposable-domains'

describe('isDisposableEmail', () => {
  it('detecta el dominio y sus subdominios', () => {
    expect(isDisposableEmail('x@mailinator.com')).toBe(true)
    expect(isDisposableEmail('x@sub.mailinator.com')).toBe(true)
    expect(isDisposableEmail('X@MAILINATOR.COM')).toBe(true)
  })
  it('deja pasar dominios normales', () => {
    expect(isDisposableEmail('x@gmail.com')).toBe(false)
    expect(isDisposableEmail('x@itmano.com')).toBe(false)
    expect(isDisposableEmail('sin-arroba')).toBe(false)
  })
})
