import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

function respuesta(status: number, json: unknown) {
  return new Response(JSON.stringify(json), { status, headers: { 'Content-Type': 'application/json' } })
}

describe('servicio de Telegram', () => {
  const fetchMock = vi.fn()

  beforeEach(() => {
    vi.resetModules()
    fetchMock.mockReset()
    vi.stubGlobal('fetch', fetchMock)
    vi.stubEnv('TELEGRAM_BOT_TOKEN', 'TOKEN_DE_PRUEBA')
    vi.spyOn(console, 'error').mockImplementation(() => {})
  })
  afterEach(() => {
    vi.unstubAllGlobals()
    vi.unstubAllEnvs()
    vi.restoreAllMocks()
  })

  it('sendTelegramMessage marca blocked con 403 bot was blocked by the user', async () => {
    fetchMock.mockResolvedValue(respuesta(403, { ok: false, description: 'Forbidden: bot was blocked by the user' }))
    const { sendTelegramMessage } = await import('@/lib/services/telegram')
    const r = await sendTelegramMessage('1', 'hola')
    expect(r).toMatchObject({ ok: false, blocked: true, error: 'telegram_403' })
    expect(r.description).toContain('blocked')
  })

  it('no marca blocked con 400 chat not found', async () => {
    fetchMock.mockResolvedValue(respuesta(400, { ok: false, description: 'Bad Request: chat not found' }))
    const { sendTelegramMessage } = await import('@/lib/services/telegram')
    const r = await sendTelegramMessage('1', 'hola')
    expect(r.ok).toBe(false)
    expect(r.blocked).toBeFalsy()
  })

  it('no marca blocked con 403 de otro texto', async () => {
    fetchMock.mockResolvedValue(respuesta(403, { ok: false, description: 'Forbidden: bot is not a member of the group' }))
    const { sendTelegramMessage, isBotBlockedError } = await import('@/lib/services/telegram')
    const r = await sendTelegramMessage('1', 'hola')
    expect(r.blocked).toBeFalsy()
    expect(isBotBlockedError(403, 'Forbidden: user is deactivated')).toBe(true)
    expect(isBotBlockedError(400, 'bot was blocked by the user')).toBe(false)
    expect(isBotBlockedError(403, undefined)).toBe(false)
  })

  it('getBotUsername memoriza getMe', async () => {
    fetchMock.mockImplementation(async () => respuesta(200, { ok: true, result: { username: 'itmano_bot' } }))
    const { getBotUsername } = await import('@/lib/services/telegram')
    expect(await getBotUsername()).toBe('itmano_bot')
    expect(await getBotUsername()).toBe('itmano_bot')
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('setTelegramWebhook envía secret_token, allowed_updates y drop_pending_updates false', async () => {
    fetchMock.mockResolvedValue(respuesta(200, { ok: true, result: true }))
    const { setTelegramWebhook } = await import('@/lib/services/telegram')
    const r = await setTelegramWebhook('https://x.test/api/webhooks/telegram', 'sec')
    expect(r).toEqual({ ok: true })
    const [url, init] = fetchMock.mock.calls[0]
    expect(String(url)).toContain('/setWebhook')
    expect(JSON.parse(init.body)).toEqual({
      url: 'https://x.test/api/webhooks/telegram',
      secret_token: 'sec',
      allowed_updates: ['message', 'my_chat_member'],
      drop_pending_updates: false,
    })
  })

  it('getTelegramWebhookInfo normaliza la respuesta', async () => {
    fetchMock.mockResolvedValue(respuesta(200, {
      ok: true,
      result: { url: 'https://x.test/h', pending_update_count: 3, last_error_date: 1700000000, last_error_message: 'boom' },
    }))
    const { getTelegramWebhookInfo } = await import('@/lib/services/telegram')
    expect(await getTelegramWebhookInfo()).toEqual({
      ok: true, url: 'https://x.test/h', pendingUpdateCount: 3,
      lastErrorDate: new Date(1700000000 * 1000).toISOString(), lastErrorMessage: 'boom',
    })
  })

  it('sin TELEGRAM_BOT_TOKEN no llama a fetch', async () => {
    vi.stubEnv('TELEGRAM_BOT_TOKEN', '')
    const m = await import('@/lib/services/telegram')
    expect((await m.sendTelegramMessage('1', 'x')).ok).toBe(false)
    expect(await m.getBotUsername()).toBeNull()
    expect((await m.getTelegramWebhookInfo()).ok).toBe(false)
    expect((await m.setTelegramWebhook('u', 's')).ok).toBe(false)
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('un 200 que no es JSON o sin ok:true cuenta como fallo en los cuatro métodos', async () => {
    const cuerpos = [
      () => new Response('<html>proxy</html>', { status: 200 }),
      () => respuesta(200, { result: { username: 'itmano_bot', url: 'https://x.test/h' } }),
      () => respuesta(200, { ok: 'true', result: true }),
    ]
    for (const cuerpo of cuerpos) {
      vi.resetModules()
      fetchMock.mockReset()
      fetchMock.mockImplementation(async () => cuerpo())
      const m = await import('@/lib/services/telegram')
      expect(await m.sendTelegramMessage('1', 'x')).toEqual({ ok: false, error: 'telegram_invalid_response' })
      expect(await m.getBotUsername()).toBeNull()
      expect(await m.getTelegramWebhookInfo()).toEqual({ ok: false, error: 'telegram_invalid_response' })
      expect(await m.setTelegramWebhook('https://x.test/h', 's')).toEqual({ ok: false, error: 'telegram_invalid_response' })
    }
    const logs = (console.error as unknown as ReturnType<typeof vi.fn>).mock.calls.flat().join(' ')
    expect(logs).not.toContain('TOKEN_DE_PRUEBA')
  })

  it('no loguea el token en errores de red', async () => {
    fetchMock.mockRejectedValue(new Error('fetch failed https://api.telegram.org/botTOKEN_DE_PRUEBA/getMe'))
    const { getBotUsername } = await import('@/lib/services/telegram')
    expect(await getBotUsername()).toBeNull()
    const logs = (console.error as unknown as ReturnType<typeof vi.fn>).mock.calls.flat().join(' ')
    expect(logs).not.toContain('TOKEN_DE_PRUEBA')
  })
})
