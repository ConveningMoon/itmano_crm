import { describe, expect, it, vi } from 'vitest'
import { redirect } from 'next/navigation'
import { dismissError } from '@/lib/onboarding/dismiss'

describe('dismissError', () => {
  it('acción correcta: sin error', async () => {
    expect(await dismissError(async () => ({ ok: true }))).toBeNull()
  })

  it('acción rechazada: el mensaje de la acción', async () => {
    expect(await dismissError(async () => ({ ok: false, error: 'No puedes.' }))).toBe('No puedes.')
  })

  it('sin respuesta: un mensaje que se entiende', async () => {
    const action = vi.fn().mockRejectedValue(new TypeError('Failed to fetch'))
    expect(await dismissError(action)).toBe('No se pudo ocultar la tarjeta. Revisa tu conexión e inténtalo de nuevo.')
  })

  it('un redirect (sesión caducada) no se confunde con un fallo', async () => {
    await expect(dismissError(async () => redirect('/login'))).rejects.toThrow('NEXT_REDIRECT')
  })
})
