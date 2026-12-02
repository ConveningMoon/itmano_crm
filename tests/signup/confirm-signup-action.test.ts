import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

// La Server Action sólo añade BotID, la sesión real, el aviso y el redirect.
const h = vi.hoisted(() => ({
  bot: { isBot: false } as { isBot: boolean } | Error,
  core: vi.fn(),
  afterTasks: [] as (() => unknown)[],
  generateLink: vi.fn(),
  verifyOtp: vi.fn(),
  signOut: vi.fn(async () => ({ error: null })),
  notify: vi.fn(async () => {}),
}))
vi.mock('botid/server', () => ({
  checkBotId: vi.fn(async () => { if (h.bot instanceof Error) throw h.bot; return h.bot }),
}))
vi.mock('next/server', () => ({ after: (fn: () => unknown) => { h.afterTasks.push(fn) } }))
vi.mock('next/navigation', () => ({
  RedirectType: { replace: 'replace', push: 'push' },
  redirect: (url: string, type: string) => { throw new Error(`REDIRECT ${type} ${url}`) },
}))
vi.mock('@/lib/supabase/admin', () => ({ createAdminClient: () => ({ auth: { admin: { generateLink: h.generateLink } } }) }))
vi.mock('@/lib/supabase/server', () => ({ createClient: async () => ({ auth: { verifyOtp: h.verifyOtp, signOut: h.signOut } }) }))
vi.mock('@/lib/paddle/checkout', () => ({ createCheckoutTransaction: vi.fn() }))
vi.mock('@/lib/signup/notify', () => ({ notifySignup: h.notify }))
vi.mock('@/lib/signup/confirm', () => ({ confirmSignupCore: h.core }))

import { confirmSignup } from '@/app/(marketing)/registro/confirmar/actions'

beforeEach(() => {
  h.bot = { isBot: false }
  h.afterTasks = []
  h.core.mockReset().mockResolvedValue({ ok: true, redirectTo: '/dashboard?bienvenida=1' })
  h.generateLink.mockReset().mockResolvedValue({ data: { properties: { hashed_token: 'hashed' } }, error: null })
  h.verifyOtp.mockReset().mockResolvedValue({ data: { session: { user: { id: 'u1' } } }, error: null })
  h.signOut.mockClear()
  h.notify.mockClear()
  vi.spyOn(console, 'error').mockImplementation(() => {})
  vi.spyOn(console, 'warn').mockImplementation(() => {})
})
afterEach(() => { vi.restoreAllMocks() })

describe('confirmSignup', () => {
  it('un bot no llega a reclamar la solicitud', async () => {
    h.bot = { isBot: true }
    expect(await confirmSignup('t')).toEqual({ error: 'retry' })
    expect(h.core).not.toHaveBeenCalled()
  })

  it('si BotID falla no se sigue', async () => {
    h.bot = new Error('VERCEL_OIDC_TOKEN is not set')
    expect(await confirmSignup('t')).toEqual({ error: 'retry' })
    expect(h.core).not.toHaveBeenCalled()
  })

  it('con éxito redirige reemplazando la URL que lleva el token', async () => {
    await expect(confirmSignup('t')).rejects.toThrow('REDIRECT replace /dashboard?bienvenida=1')
  })

  it('devuelve sólo el código del error', async () => {
    h.core.mockResolvedValue({ ok: false, error: 'account_exists' })
    expect(await confirmSignup('t')).toEqual({ error: 'account_exists' })
  })

  it('abre la sesión con un magic link verificado en el servidor', async () => {
    await confirmSignup('t').catch(() => {})
    const { createSession } = h.core.mock.calls[0][1]
    await createSession('ana@example.com', 'u1')
    expect(h.signOut).not.toHaveBeenCalled()
    expect(h.generateLink).toHaveBeenCalledWith({ type: 'magiclink', email: 'ana@example.com' })
    expect(h.verifyOtp).toHaveBeenCalledWith({ type: 'magiclink', token_hash: 'hashed' })
  })

  it.each([
    ['generateLink falla', () => h.generateLink.mockResolvedValue({ data: null, error: { message: 'x' } })],
    ['verifyOtp falla', () => h.verifyOtp.mockResolvedValue({ data: { session: null }, error: { message: 'x' } })],
    ['verifyOtp sin sesión', () => h.verifyOtp.mockResolvedValue({ data: { session: null }, error: null })],
  ])('%s → createSession lanza', async (_n, arrange) => {
    arrange()
    await confirmSignup('t').catch(() => {})
    await expect(h.core.mock.calls[0][1].createSession('ana@example.com', 'u1')).rejects.toThrow()
  })

  it('si la sesión es de otro usuario, se cierra y createSession lanza', async () => {
    h.verifyOtp.mockResolvedValue({ data: { session: { user: { id: 'otro' } } }, error: null })
    await confirmSignup('t').catch(() => {})
    await expect(h.core.mock.calls[0][1].createSession('ana@example.com', 'u1')).rejects.toThrow()
    expect(h.signOut).toHaveBeenCalledWith({ scope: 'local' })
  })

  it('si cerrar la sesión ajena falla, lo registra y createSession sigue lanzando', async () => {
    h.verifyOtp.mockResolvedValue({ data: { session: { user: { id: 'otro' } } }, error: null })
    h.signOut.mockResolvedValueOnce({ error: { message: 'boom' } } as never)
    await confirmSignup('t').catch(() => {})
    await expect(h.core.mock.calls[0][1].createSession('ana@example.com', 'u1')).rejects.toThrow('otro usuario')
    expect(console.error).toHaveBeenCalledWith(expect.stringContaining('signout_failed'))
  })

  it('el aviso de Telegram se envía después de responder', async () => {
    await confirmSignup('t').catch(() => {})
    await h.core.mock.calls[0][1].notify('texto')
    expect(h.notify).not.toHaveBeenCalled()
    await h.afterTasks[0]()
    expect(h.notify).toHaveBeenCalledWith('texto')
  })
})
