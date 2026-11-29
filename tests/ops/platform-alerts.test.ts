import { beforeEach, describe, expect, it, vi } from 'vitest'

const send = vi.fn()
const chatIds = vi.fn()
vi.mock('@/lib/services/telegram', () => ({ sendTelegramMessage: (...a: unknown[]) => send(...a) }))
vi.mock('@/lib/services/platform-requests', () => ({ superAdminChatIds: (...a: unknown[]) => chatIds(...a) }))
vi.mock('@/lib/supabase/admin', () => ({ createAdminClient: vi.fn() }))

import { deliverPlatformAlerts, envPrefix } from '@/lib/services/platform-alerts'

const cand = (key: string) => ({ key, period: '2026-11-29', severity: 'warn' as const, message: `msg ${key}` })

function fakeDb(inserted: { id: string; severity: string; message: string }[], upsertError: { message: string } | null = null) {
  const updates: string[][] = []
  const upsert = vi.fn(() => ({ select: async () => ({ data: inserted, error: upsertError }) }))
  const db = {
    from: (table: string) => {
      expect(table).toBe('platform_alerts')
      return {
        upsert,
        update: () => ({ in: async (_c: string, ids: string[]) => { updates.push(ids); return { error: null } } }),
      }
    },
  }
  return { db: db as never, upsert, updates }
}

beforeEach(() => { send.mockReset(); chatIds.mockReset() })

describe('deliverPlatformAlerts', () => {
  it('sin candidatos no hace nada', async () => {
    const { db, upsert } = fakeDb([])
    expect(await deliverPlatformAlerts(db, [])).toEqual({ new: 0, delivered: null })
    expect(upsert).not.toHaveBeenCalled()
  })

  it('envía sólo las filas nuevas y las marca delivered', async () => {
    const { db, upsert, updates } = fakeDb([{ id: 'a1', severity: 'warn', message: 'msg x' }])
    chatIds.mockResolvedValue(['42'])
    send.mockResolvedValue({ ok: true })
    const r = await deliverPlatformAlerts(db, [cand('x'), cand('y')])
    expect(r).toEqual({ new: 1, delivered: true })
    expect(upsert).toHaveBeenCalledWith(
      [expect.objectContaining({ alert_key: 'x' }), expect.objectContaining({ alert_key: 'y' })],
      { onConflict: 'alert_key,period', ignoreDuplicates: true },
    )
    expect(send).toHaveBeenCalledTimes(1)
    expect(send.mock.calls[0][1]).toContain('msg x')
    expect(send.mock.calls[0][1]).not.toContain('msg y')
    expect(updates).toEqual([['a1']])
  })

  it('si todo ya existía no envía', async () => {
    const { db } = fakeDb([])
    const r = await deliverPlatformAlerts(db, [cand('x')])
    expect(r).toEqual({ new: 0, delivered: null })
    expect(send).not.toHaveBeenCalled()
  })

  it('sin telegram_chat_id devuelve delivered false y error', async () => {
    const { db, updates } = fakeDb([{ id: 'a1', severity: 'warn', message: 'm' }])
    chatIds.mockResolvedValue([])
    const r = await deliverPlatformAlerts(db, [cand('x')])
    expect(r.new).toBe(1)
    expect(r.delivered).toBe(false)
    expect(r.error).toMatch(/telegram_chat_id/)
    expect(updates).toEqual([])
  })

  it('un fallo de Telegram deja delivered false sin marcar', async () => {
    const { db, updates } = fakeDb([{ id: 'a1', severity: 'warn', message: 'm' }])
    chatIds.mockResolvedValue(['1'])
    send.mockResolvedValue({ ok: false })
    expect((await deliverPlatformAlerts(db, [cand('x')])).delivered).toBe(false)
    expect(updates).toEqual([])
  })

  it('un error de base se devuelve en error', async () => {
    const { db } = fakeDb([], { message: 'boom' })
    const r = await deliverPlatformAlerts(db, [cand('x')])
    expect(r.error).toBe('boom')
  })
})

describe('envPrefix', () => {
  it('producción no lleva etiqueta; preview, local y sandbox sí', () => {
    expect(envPrefix({ VERCEL_ENV: 'production' } as never)).toBe('')
    expect(envPrefix({ VERCEL_ENV: 'preview' } as never)).toBe('[preview] ')
    expect(envPrefix({} as never)).toBe('[local] ')
    expect(envPrefix({ VERCEL_ENV: 'production', NEXT_PUBLIC_SUPABASE_URL: 'https://xpaixcowvyksgluazwzn.supabase.co' } as never)).toBe('[sandbox] ')
  })

  it('el mensaje guardado y el de Telegram llevan la etiqueta fuera de producción', async () => {
    vi.stubEnv('VERCEL_ENV', 'preview'); vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'https://example.test')
    const { db, upsert } = fakeDb([{ id: 'a1', severity: 'warn', message: '[preview] msg x' }])
    chatIds.mockResolvedValue(['42'])
    send.mockResolvedValue({ ok: true })
    await deliverPlatformAlerts(db, [cand('x')])
    expect((upsert.mock.calls[0] as unknown as [{ message: string }[]])[0][0].message).toBe('[preview] msg x')
    vi.unstubAllEnvs()
  })
})
