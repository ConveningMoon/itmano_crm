import { describe, it, expect, vi, beforeEach } from 'vitest'

// La Server Action sólo añade BotID, la IP y el envío real a handleSignupRequest.
const bot = vi.hoisted(() => ({ verdict: { isBot: false } as { isBot: boolean } | Error }))
vi.mock('botid/server', () => ({
  checkBotId: vi.fn(async () => {
    if (bot.verdict instanceof Error) throw bot.verdict
    return bot.verdict
  }),
}))
vi.mock('next/headers', () => ({
  headers: async () => new Headers({ 'x-forwarded-for': '203.0.113.9, 10.0.0.1' }),
}))
vi.mock('@/lib/supabase/admin', () => ({ createAdminClient: () => ({ marker: 'admin-db' }) }))
const handle = vi.hoisted(() => vi.fn(async () => ({ ok: true as const, email: 'ana@example.com' })))
vi.mock('@/lib/signup/request', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/signup/request')>()),
  handleSignupRequest: handle,
}))

import { requestSignup } from '@/app/(marketing)/registro/actions'

const input = {
  businessName: 'Equipo Sol', email: 'ana@example.com', slug: 'equipo-sol',
  plan: 'trial' as const, cycle: null, acceptTerms: true as const,
}

beforeEach(() => {
  bot.verdict = { isBot: false }
  handle.mockClear()
})

describe('requestSignup', () => {
  it('un bot recibe el error genérico y no llega a la lógica', async () => {
    bot.verdict = { isBot: true }
    const res = await requestSignup(input)
    expect(res.ok).toBe(false)
    expect(res.ok === false && res.error).toBeTruthy()
    expect(handle).not.toHaveBeenCalled()
  })

  it('un humano pasa con la IP del primer salto de x-forwarded-for', async () => {
    const res = await requestSignup(input)
    expect(res).toEqual({ ok: true, email: 'ana@example.com' })
    expect(handle).toHaveBeenCalledWith(input, expect.objectContaining({ ip: '203.0.113.9', db: { marker: 'admin-db' } }))
  })

  it('si BotID falla, no se sigue y el detalle no llega al usuario', async () => {
    bot.verdict = new Error('VERCEL_OIDC_TOKEN is not set')
    const err = vi.spyOn(console, 'error').mockImplementation(() => {})
    const res = await requestSignup(input)
    expect(res.ok).toBe(false)
    expect(JSON.stringify(res)).not.toContain('OIDC')
    expect(handle).not.toHaveBeenCalled()
    err.mockRestore()
  })
})
