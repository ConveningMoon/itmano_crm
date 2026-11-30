import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { hashLinkToken } from '@/lib/services/telegram-link'

const consume = vi.fn()
const clear = vi.fn()
const rate = vi.fn()
const adminDb = { __db: true }

vi.mock('@/lib/services/telegram-link', async (orig) => {
  const real = await orig<typeof import('@/lib/services/telegram-link')>()
  return {
    ...real,
    consumeLinkToken: (...a: unknown[]) => consume(...a),
    clearTelegramChat: (...a: unknown[]) => clear(...a),
  }
})
vi.mock('@/lib/security/public-rate-limit', () => ({ checkKeyedRateLimit: (...a: unknown[]) => rate(...a) }))
vi.mock('@/lib/supabase/admin', () => ({ createAdminClient: () => adminDb }))

import { handleTelegramUpdate, TELEGRAM_COPY } from '@/lib/telegram/handle-update'
import { POST } from '@/app/api/webhooks/telegram/route'

interface Fixture {
  tokenRow: { user_id: string; used_at: string | null } | null
  profiles: Record<string, { tenant_id: string | null; telegram_chat_id: string | null }>
  tenants: Record<string, { name: string }>
  updateError?: boolean
}
let fx: Fixture
let touched: string[]
let updates: { table: string; values: unknown; id: unknown }[]

function builder(table: string) {
  touched.push(table)
  const st = { eq: {} as Record<string, unknown>, upd: undefined as unknown }
  const chain: Record<string, unknown> = {}
  chain.select = () => chain
  chain.update = (v: unknown) => { st.upd = v; return chain }
  chain.eq = (c: string, v: unknown) => { st.eq[c] = v; return chain }
  const resolve = () => {
    if (st.upd) {
      if (fx.updateError) return { data: null, error: { message: 'boom' } }
      updates.push({ table, values: st.upd, id: st.eq.id })
      return { data: fx.profiles[String(st.eq.id)] ?? null, error: null }
    }
    if (table === 'telegram_link_tokens') return { data: fx.tokenRow, error: null }
    if (table === 'user_profiles') return { data: fx.profiles[String(st.eq.id)] ?? null, error: null }
    if (table === 'tenants') return { data: fx.tenants[String(st.eq.id)] ?? null, error: null }
    return { data: null, error: null }
  }
  chain.maybeSingle = () => Promise.resolve(resolve())
  chain.then = (res: (v: unknown) => unknown) => res(resolve())
  return chain
}
const db = { from: builder } as never

const TOKEN = 'A'.repeat(43)
const msg = (text: string, type = 'private', id = 555) => ({ message: { text, chat: { id, type } } })

beforeEach(() => {
  consume.mockReset(); clear.mockReset(); rate.mockReset()
  rate.mockResolvedValue(true)
  fx = { tokenRow: null, profiles: {}, tenants: {} }
  touched = []; updates = []
  vi.stubEnv('TELEGRAM_WEBHOOK_SECRET', 's3cret')
})

function req(body: unknown, secret?: string) {
  return new Request('http://x/api/webhooks/telegram', {
    method: 'POST',
    headers: secret ? { 'x-telegram-bot-api-secret-token': secret } : {},
    body: typeof body === 'string' ? body : JSON.stringify(body),
  }) as never
}

afterEach(() => { vi.unstubAllEnvs() })

describe('ruta del webhook de Telegram', () => {
  it('route: 503 sin secreto', async () => {
    vi.stubEnv('TELEGRAM_WEBHOOK_SECRET', '')
    expect((await POST(req(msg('/stop'), 's3cret'))).status).toBe(503)
  })
  it('route: 503 con un secreto que sólo tiene espacios', async () => {
    vi.stubEnv('TELEGRAM_WEBHOOK_SECRET', '  \n')
    expect((await POST(req(msg('/stop'), 's3cret'))).status).toBe(503)
  })
  it('route: recorta el secreto igual que al registrarlo (salto de línea final)', async () => {
    vi.stubEnv('TELEGRAM_WEBHOOK_SECRET', 's3cret\n')
    expect((await POST(req(msg('/stop'), 's3cret'))).status).toBe(200)
  })
  it('route: 401 con secreto incorrecto o ausente', async () => {
    expect((await POST(req(msg('/stop'), 'otro'))).status).toBe(401)
    expect((await POST(req(msg('/stop')))).status).toBe(401)
    expect((await POST(req(msg('/stop'), 's3cret-largo'))).status).toBe(401)
  })
  it('route: 200 con el reply en el cuerpo', async () => {
    const res = await POST(req(msg('/stop'), 's3cret'))
    expect(res.status).toBe(200)
    expect(res.headers.get('content-type')).toContain('application/json')
    expect(await res.json()).toEqual({ method: 'sendMessage', chat_id: 555, text: TELEGRAM_COPY.stopped })
  })
  it('route: JSON inválido y reply nulo responden 200 vacío', async () => {
    const a = await POST(req('{no', 's3cret'))
    expect(a.status).toBe(200); expect(await a.text()).toBe('')
    const b = await POST(req(msg('hola', 'group'), 's3cret'))
    expect(b.status).toBe(200); expect(await b.text()).toBe('')
  })
})

describe('ruta: excepciones', () => {
  it('route: 200 vacío cuando el handler lanza, sin filtrar el mensaje', async () => {
    rate.mockRejectedValue(new Error('detalle-interno'))
    const res = await POST(req(msg('/stop'), 's3cret'))
    expect(res.status).toBe(200)
    expect(await res.text()).toBe('')
  })
})

describe('handleTelegramUpdate', () => {
  it('perfil que no se puede actualizar tras consumir el token responde invalidLink', async () => {
    consume.mockResolvedValue({ userId: 'u1' })
    fx.updateError = true
    const r = await handleTelegramUpdate(db, msg(`/start ${TOKEN}`))
    expect(r?.text).toBe(TELEGRAM_COPY.invalidLink)
  })

  it('my_chat_member con status member no limpia el chat', async () => {
    const r = await handleTelegramUpdate(db, {
      my_chat_member: { chat: { id: 555, type: 'private' }, new_chat_member: { status: 'member' } },
    })
    expect(clear).not.toHaveBeenCalled()
    expect(r).toBeNull()
  })

  it('start con token válido guarda el chat en el perfil del dueño del token y responde linked(nombre del tenant)', async () => {
    consume.mockResolvedValue({ userId: 'u1' })
    fx.profiles.u1 = { tenant_id: 't1', telegram_chat_id: '555' }
    fx.tenants.t1 = { name: 'Equipo Sol' }
    const r = await handleTelegramUpdate(db, msg(`/start ${TOKEN}`))
    expect(consume).toHaveBeenCalledWith(db, hashLinkToken(TOKEN))
    expect(updates).toHaveLength(1)
    expect(updates[0]).toMatchObject({ table: 'user_profiles', id: 'u1', values: { telegram_chat_id: '555' } })
    expect((updates[0].values as { telegram_linked_at: string }).telegram_linked_at).toBeTruthy()
    expect(r).toEqual({ method: 'sendMessage', chat_id: 555, text: TELEGRAM_COPY.linked('Equipo Sol') })
  })

  it('super_admin sin tenant recibe linkedPlatform', async () => {
    consume.mockResolvedValue({ userId: 'u1' })
    fx.profiles.u1 = { tenant_id: null, telegram_chat_id: '555' }
    const r = await handleTelegramUpdate(db, msg(`/start@itmano_bot ${TOKEN}`))
    expect(r?.text).toBe(TELEGRAM_COPY.linkedPlatform)
  })

  it('tenant ausente cae a linked("tu equipo")', async () => {
    consume.mockResolvedValue({ userId: 'u1' })
    fx.profiles.u1 = { tenant_id: 'tX', telegram_chat_id: '555' }
    const r = await handleTelegramUpdate(db, msg(`/start ${TOKEN}`))
    expect(r?.text).toBe(TELEGRAM_COPY.linked('tu equipo'))
  })

  it('segunda entrega del mismo token con el mismo chat responde alreadyLinked y no escribe', async () => {
    consume.mockResolvedValue(null)
    fx.tokenRow = { user_id: 'u1', used_at: '2026-01-01T00:00:00Z' }
    fx.profiles.u1 = { tenant_id: 't1', telegram_chat_id: '555' }
    const r = await handleTelegramUpdate(db, msg(`/start ${TOKEN}`))
    expect(r?.text).toBe(TELEGRAM_COPY.alreadyLinked)
    expect(updates).toHaveLength(0)
  })

  it('token usado por otro chat o vencido responde invalidLink', async () => {
    consume.mockResolvedValue(null)
    fx.tokenRow = { user_id: 'u1', used_at: '2026-01-01T00:00:00Z' }
    fx.profiles.u1 = { tenant_id: 't1', telegram_chat_id: '999' }
    expect((await handleTelegramUpdate(db, msg(`/start ${TOKEN}`)))?.text).toBe(TELEGRAM_COPY.invalidLink)
    fx.tokenRow = { user_id: 'u1', used_at: null } // vencido: no usado pero no consumible
    expect((await handleTelegramUpdate(db, msg(`/start ${TOKEN}`)))?.text).toBe(TELEGRAM_COPY.invalidLink)
    fx.tokenRow = null
    expect((await handleTelegramUpdate(db, msg(`/start ${TOKEN}`)))?.text).toBe(TELEGRAM_COPY.invalidLink)
  })

  it('token con formato inválido responde invalidLink sin tocar la base', async () => {
    const r = await handleTelegramUpdate(db, msg('/start corto'))
    expect(r?.text).toBe(TELEGRAM_COPY.invalidLink)
    expect(consume).not.toHaveBeenCalled()
    expect(touched).toHaveLength(0)
  })

  it('start en un grupo se ignora', async () => {
    expect(await handleTelegramUpdate(db, msg(`/start ${TOKEN}`, 'group'))).toBeNull()
    expect(consume).not.toHaveBeenCalled()
  })

  it('start sin token responde welcome', async () => {
    expect((await handleTelegramUpdate(db, msg('/start')))?.text).toBe(TELEGRAM_COPY.welcome)
  })

  it('stop limpia el chat y responde stopped', async () => {
    const r = await handleTelegramUpdate(db, msg('/stop'))
    expect(clear).toHaveBeenCalledWith(db, '555')
    expect(r?.text).toBe(TELEGRAM_COPY.stopped)
  })

  it('otro texto responde help', async () => {
    expect((await handleTelegramUpdate(db, msg('hola')))?.text).toBe(TELEGRAM_COPY.help)
  })

  it('my_chat_member kicked limpia el chat sin responder', async () => {
    const r = await handleTelegramUpdate(db, {
      my_chat_member: { chat: { id: 555, type: 'private' }, new_chat_member: { status: 'kicked' } },
    })
    expect(clear).toHaveBeenCalledWith(db, '555')
    expect(r).toBeNull()
  })

  it('rate limit agotado devuelve null', async () => {
    rate.mockResolvedValue(false)
    expect(await handleTelegramUpdate(db, msg('/stop'))).toBeNull()
    expect(rate).toHaveBeenCalledWith('555', 'telegram-chat', 20, 60)
    expect(clear).not.toHaveBeenCalled()
  })

  it('updates que no son mensajes de texto se ignoran', async () => {
    expect(await handleTelegramUpdate(db, null)).toBeNull()
    expect(await handleTelegramUpdate(db, { message: { chat: { id: 1, type: 'private' } } })).toBeNull()
  })
})
