import { describe, it, expect, vi } from 'vitest'

vi.mock('@/app/(marketing)/registro/confirmar/confirm-button', () => ({ ConfirmButton: () => null }))

import { metadata } from '@/app/(marketing)/registro/confirmar/page'

describe('/registro/confirmar', () => {
  it('la URL con el token no sale en el Referer ni en buscadores', () => {
    expect(metadata.referrer).toBe('strict-origin')
    expect(metadata.robots).toEqual({ index: false, follow: false })
  })
})
