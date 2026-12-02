import { describe, it, expect, vi, beforeEach } from 'vitest'

// El limitador real va a Postgres; aquí se controla su respuesta.
const rateLimit = vi.hoisted(() => ({ denied: null as string | null, calls: [] as [string, string, number, number][] }))
vi.mock('@/lib/security/public-rate-limit', () => ({
  rateLimitKey: (ip: string) => `hash:${ip}`,
  clientIpFromHeaders: (h: { get(n: string): string | null }) => h.get('x-forwarded-for') ?? 'unknown',
  checkKeyedRateLimit: vi.fn(async (key: string, bucket: string, limit: number, windowS: number) => {
    rateLimit.calls.push([key, bucket, limit, windowS])
    return bucket !== rateLimit.denied
  }),
}))

import { handleSignupRequest, type SignupEmail } from '@/lib/signup/request'
import { hashSignupToken } from '@/lib/signup/token'
import { appOrigin } from '@/lib/images/image-route'

type Row = Record<string, unknown>

/**
 * Base en memoria con lo que usan `isSlugTaken` y `handleSignupRequest`:
 * select/eq/neq/in/gt/limit/maybeSingle, delete y insert, y la RPC
 * `auth_email_has_profile`.
 */
function fakeDb(opts: { tenants?: Row[]; requests?: Row[]; profiles?: string[]; insertError?: string; rpcError?: string; selectError?: string } = {}) {
  const tables: Record<string, Row[]> = {
    tenants: [...(opts.tenants ?? [])],
    signup_requests: [...(opts.requests ?? [])],
  }
  const ops: string[] = []
  const reads: string[] = []

  function from(table: string) {
    const filters: ((r: Row) => boolean)[] = []
    let mode: 'select' | 'delete' = 'select'
    const matching = () => tables[table].filter(r => filters.every(f => f(r)))
    const b = {
      select: () => b,
      delete: () => { mode = 'delete'; return b },
      eq: (c: string, v: unknown) => { filters.push(r => r[c] === v); return b },
      neq: (c: string, v: unknown) => { filters.push(r => r[c] !== v); return b },
      in: (c: string, vs: unknown[]) => { filters.push(r => vs.includes(r[c])); return b },
      gt: (c: string, v: string) => { filters.push(r => String(r[c]) > v); return b },
      limit: () => b,
      maybeSingle: async () => {
        reads.push(table)
        if (opts.selectError) return { data: null, error: { message: opts.selectError } }
        return { data: matching()[0] ?? null, error: null }
      },
      insert: async (row: Row) => {
        ops.push(`insert:${table}`)
        if (opts.insertError) return { error: { message: opts.insertError } }
        tables[table].push({ status: 'pending', ...row })
        return { error: null }
      },
      then: (resolve: (v: unknown) => unknown, reject?: (e: unknown) => unknown) => {
        if (mode === 'delete') {
          ops.push(`delete:${table}`)
          const gone = new Set(matching())
          tables[table] = tables[table].filter(r => !gone.has(r))
          return Promise.resolve({ error: null }).then(resolve, reject)
        }
        return Promise.resolve({ data: matching(), error: null }).then(resolve, reject)
      },
    }
    return b
  }

  const rpc = vi.fn(async (fn: string, args: { p_email: string }) => {
    if (fn !== 'auth_email_has_profile') throw new Error(`rpc inesperada ${fn}`)
    if (opts.rpcError) return { data: null, error: { message: opts.rpcError } }
    return { data: (opts.profiles ?? []).includes(args.p_email), error: null }
  })

  return { db: { from, rpc } as never, tables, ops, reads, rpc }
}

function sender() {
  const sent: SignupEmail[] = []
  const send = vi.fn(async (e: SignupEmail) => { sent.push(e); return { ok: true } })
  return { sent, send }
}

const NOW = new Date('2026-12-02T15:00:00.000Z')

const valid = {
  businessName: 'Equipo Sol',
  email: '  Ana@Example.com ',
  slug: 'equipo-sol',
  plan: 'trial',
  cycle: null,
  acceptTerms: true,
}

function tokenFrom(e: SignupEmail): string {
  const m = e.text.match(/\/registro\/confirmar\?token=([A-Za-z0-9_-]+)/)
  if (!m) throw new Error('el correo no trae el enlace')
  return m[1]
}

beforeEach(() => {
  rateLimit.denied = null
  rateLimit.calls = []
})

describe('handleSignupRequest — validación', () => {
  it('email desechable → error de campo, sin insertar ni enviar', async () => {
    const { db, ops } = fakeDb()
    const { send } = sender()
    const res = await handleSignupRequest({ ...valid, email: 'x@mailinator.com' }, { ip: '1.1.1.1', db, send, now: NOW })
    expect(res.ok).toBe(false)
    expect(res.ok === false && res.fieldErrors?.email).toBeTruthy()
    expect(ops).toEqual([])
    expect(send).not.toHaveBeenCalled()
  })

  it('slug reservado → "Esa dirección está reservada"', async () => {
    const { db, ops } = fakeDb()
    const { send } = sender()
    const res = await handleSignupRequest({ ...valid, slug: 'registro' }, { ip: '1.1.1.1', db, send, now: NOW })
    expect(res).toMatchObject({ ok: false, fieldErrors: { slug: 'Esa dirección está reservada' } })
    expect(ops).toEqual([])
    expect(send).not.toHaveBeenCalled()
  })

  it('slug de un tenant existente → "Esa dirección ya está en uso"', async () => {
    const { db, ops } = fakeDb({ tenants: [{ id: 'tenant-equipo-sol', slug: 'equipo-sol' }] })
    const { send } = sender()
    const res = await handleSignupRequest(valid, { ip: '1.1.1.1', db, send, now: NOW })
    expect(res).toMatchObject({ ok: false, fieldErrors: { slug: 'Esa dirección ya está en uso' } })
    expect(ops).toEqual([])
    expect(send).not.toHaveBeenCalled()
  })

  it('slug apartado por la solicitud vigente de otra persona → en uso', async () => {
    const { db } = fakeDb({
      requests: [{ id: 'r0', email: 'otra@example.com', slug: 'equipo-sol', status: 'pending', expires_at: '2999-01-01T00:00:00.000Z' }],
    })
    const { send } = sender()
    const res = await handleSignupRequest(valid, { ip: '1.1.1.1', db, send, now: NOW })
    expect(res).toMatchObject({ ok: false, fieldErrors: { slug: 'Esa dirección ya está en uso' } })
    expect(send).not.toHaveBeenCalled()
  })

  it('términos sin aceptar → error de campo', async () => {
    const { db } = fakeDb()
    const { send } = sender()
    const res = await handleSignupRequest({ ...valid, acceptTerms: false }, { ip: '1.1.1.1', db, send, now: NOW })
    expect(res.ok === false && res.fieldErrors?.acceptTerms).toBeTruthy()
    expect(send).not.toHaveBeenCalled()
  })

  it('plan de pago sin ciclo → error de campo', async () => {
    const { db } = fakeDb()
    const { send } = sender()
    const res = await handleSignupRequest({ ...valid, plan: 'growth', cycle: null }, { ip: '1.1.1.1', db, send, now: NOW })
    expect(res.ok === false && res.fieldErrors?.cycle).toBeTruthy()
  })

  it('nombre demasiado corto → error de campo', async () => {
    const { db } = fakeDb()
    const { send } = sender()
    const res = await handleSignupRequest({ ...valid, businessName: 'A' }, { ip: '1.1.1.1', db, send, now: NOW })
    expect(res.ok === false && res.fieldErrors?.businessName).toBeTruthy()
  })
})

const denied = (bucket: string) => { rateLimit.denied = bucket }
const buckets = () => rateLimit.calls.map(c => c[1])

describe('handleSignupRequest — rate limit', () => {
  it.each([
    ['nombre corto', { businessName: 'A' }],
    ['email inválido', { email: 'no-es-email' }],
    ['email desechable', { email: 'x@mailinator.com' }],
    ['slug reservado', { slug: 'registro' }],
    ['términos sin aceptar', { acceptTerms: false }],
  ])('formulario inválido (%s) → no llama a ningún limitador ni a la base', async (_caso, cambio) => {
    const { db, reads, rpc } = fakeDb()
    const { send } = sender()
    const res = await handleSignupRequest({ ...valid, ...cambio }, { ip: '1.1.1.1', db, send, now: NOW })
    expect(res.ok === false && res.fieldErrors).toBeTruthy()
    expect(rateLimit.calls).toEqual([])
    expect(reads).toEqual([])
    expect(rpc).not.toHaveBeenCalled()
  })

  it('slug ocupado → sólo gasta signup-check (30/hora por IP)', async () => {
    const { db } = fakeDb({ tenants: [{ id: 'tenant-equipo-sol', slug: 'equipo-sol' }] })
    const { send } = sender()
    const res = await handleSignupRequest(valid, { ip: '1.1.1.1', db, send, now: NOW })
    expect(res.ok).toBe(false)
    expect(rateLimit.calls).toEqual([['1.1.1.1', 'signup-check', 30, 3600]])
  })

  it('signup-check agotado → error, sin consultar el slug ni el perfil', async () => {
    denied('signup-check')
    const { db, reads, rpc, ops } = fakeDb()
    const { send } = sender()
    const res = await handleSignupRequest(valid, { ip: '1.1.1.1', db, send, now: NOW })
    expect(res).toMatchObject({ ok: false, error: expect.any(String) })
    expect(reads).toEqual([])
    expect(rpc).not.toHaveBeenCalled()
    expect(ops).toEqual([])
    expect(send).not.toHaveBeenCalled()
    expect(buckets()).toEqual(['signup-check'])
  })

  it('un envío gasta signup-check, signup-ip (5/hora) y signup-email (3/hora), en ese orden', async () => {
    const { db } = fakeDb()
    const { send } = sender()
    await handleSignupRequest(valid, { ip: '1.1.1.1', db, send, now: NOW })
    expect(rateLimit.calls).toEqual([
      ['1.1.1.1', 'signup-check', 30, 3600],
      ['1.1.1.1', 'signup-ip', 5, 3600],
      ['ana@example.com', 'signup-email', 3, 3600],
    ])
  })

  // Con y sin cuenta: el límite tampoco puede revelar quién está registrado.
  it.each([
    ['signup-ip', []], ['signup-ip', ['ana@example.com']],
    ['signup-email', []], ['signup-email', ['ana@example.com']],
  ])('%s agotado (perfiles: %j) → error, sin insertar, sin enviar y sin tocar la solicitud vigente', async (bucket, profiles) => {
    denied(bucket)
    const previa = { id: 'r1', email: 'ana@example.com', slug: 'equipo-sol', status: 'pending', expires_at: '2999-01-01T00:00:00.000Z' }
    const { db, ops, tables } = fakeDb({ profiles, requests: [previa] })
    const { send } = sender()
    const res = await handleSignupRequest(valid, { ip: '1.1.1.1', db, send, now: NOW })
    expect(res).toEqual({ ok: false, error: expect.stringContaining('demasiados intentos') })
    expect(ops).toEqual([])
    expect(tables.signup_requests).toEqual([previa])
    expect(send).not.toHaveBeenCalled()
  })

  it('con signup-ip agotado no gasta intentos del correo', async () => {
    denied('signup-ip')
    const { db } = fakeDb()
    const { send } = sender()
    await handleSignupRequest(valid, { ip: '1.1.1.1', db, send, now: NOW })
    expect(buckets()).toEqual(['signup-check', 'signup-ip'])
  })
})

describe('handleSignupRequest — entradas hostiles', () => {
  it.each([null, undefined, 'texto', 42, {}, { email: 7 }])('entrada malformada %j → rechazo sin excepción', async (input) => {
    const { db, ops } = fakeDb()
    const { send } = sender()
    const res = await handleSignupRequest(input, { ip: '1.1.1.1', db, send, now: NOW })
    expect(res.ok).toBe(false)
    expect(ops).toEqual([])
    expect(send).not.toHaveBeenCalled()
  })

  it('un salto de línea en el nombre no llega al asunto', async () => {
    const { db } = fakeDb()
    const { send, sent } = sender()
    await handleSignupRequest({ ...valid, businessName: 'Equipo\r\nBcc: x' }, { ip: '1.1.1.1', db, send, now: NOW })
    expect(sent[0].subject).not.toMatch(/[\r\n]/)
  })
})

describe('handleSignupRequest — envío', () => {
  it('email con perfil → correo "ya tienes cuenta", sin solicitud, misma respuesta', async () => {
    const { db, ops } = fakeDb({ profiles: ['ana@example.com'] })
    const { send, sent } = sender()
    const res = await handleSignupRequest(valid, { ip: '1.1.1.1', db, send, now: NOW })
    expect(res).toEqual({ ok: true, email: 'ana@example.com' })
    expect(ops).toEqual([])
    expect(sent).toHaveLength(1)
    expect(sent[0]).toMatchObject({ to: 'ana@example.com', kind: 'existing' })
    expect(sent[0].text).toContain(`${appOrigin()}/login`)
  })

  it('email nuevo → borra pendientes, inserta con el hash del token y envía el enlace', async () => {
    const { db, tables, ops } = fakeDb()
    const { send, sent } = sender()
    const res = await handleSignupRequest(valid, { ip: '1.1.1.1', db, send, now: NOW })

    expect(res).toEqual({ ok: true, email: 'ana@example.com' })
    expect(ops).toEqual(['delete:signup_requests', 'insert:signup_requests'])
    expect(sent).toHaveLength(1)
    expect(sent[0]).toMatchObject({ to: 'ana@example.com', kind: 'confirm' })
    expect(sent[0].subject).toContain('Equipo Sol')

    const token = tokenFrom(sent[0])
    expect(sent[0].text).toContain(`${appOrigin()}/registro/confirmar?token=${token}`)

    const row = tables.signup_requests[0]
    expect(row).toMatchObject({
      email:         'ana@example.com',
      business_name: 'Equipo Sol',
      slug:          'equipo-sol',
      plan:          'trial',
      billing_cycle: null,
      token_hash:    hashSignupToken(token),
      ip_hash:       'hash:1.1.1.1',
      expires_at:    '2026-12-03T15:00:00.000Z',
      terms_accepted_at: NOW.toISOString(),
    })
    // Nunca el token en claro.
    expect(JSON.stringify(row)).not.toContain(token)
  })

  it('plan de pago guarda plan y ciclo', async () => {
    const { db, tables } = fakeDb()
    const { send } = sender()
    await handleSignupRequest({ ...valid, plan: 'growth', cycle: 'year' }, { ip: '1.1.1.1', db, send, now: NOW })
    expect(tables.signup_requests[0]).toMatchObject({ plan: 'growth', billing_cycle: 'year' })
  })

  it('prueba descarta un ciclo enviado por error', async () => {
    const { db, tables } = fakeDb()
    const { send } = sender()
    await handleSignupRequest({ ...valid, cycle: 'month' }, { ip: '1.1.1.1', db, send, now: NOW })
    expect(tables.signup_requests[0]).toMatchObject({ plan: 'trial', billing_cycle: null })
  })

  it('dos solicitudes seguidas del mismo email → sólo queda la segunda', async () => {
    const { db, tables } = fakeDb()
    const { send, sent } = sender()
    await handleSignupRequest(valid, { ip: '1.1.1.1', db, send, now: NOW })
    const res = await handleSignupRequest({ ...valid, businessName: 'Equipo Sol 2' }, { ip: '1.1.1.1', db, send, now: NOW })

    expect(res.ok).toBe(true)
    expect(tables.signup_requests).toHaveLength(1)
    expect(tables.signup_requests[0]).toMatchObject({ business_name: 'Equipo Sol 2' })
    expect(tables.signup_requests[0].token_hash).toBe(hashSignupToken(tokenFrom(sent[1])))
  })

  it('no borra las solicitudes de otro email', async () => {
    const other = { id: 'r9', email: 'otra@example.com', slug: 'otra', status: 'pending', expires_at: '2999-01-01T00:00:00.000Z' }
    const { db, tables } = fakeDb({ requests: [other] })
    const { send } = sender()
    await handleSignupRequest(valid, { ip: '1.1.1.1', db, send, now: NOW })
    expect(tables.signup_requests).toContainEqual(other)
    expect(tables.signup_requests).toHaveLength(2)
  })

  it('fallo de la base → mensaje genérico, sin el texto de Postgres', async () => {
    const { db } = fakeDb({ insertError: 'duplicate key value violates unique constraint "x"' })
    const { send } = sender()
    const err = vi.spyOn(console, 'error').mockImplementation(() => {})
    const res = await handleSignupRequest(valid, { ip: '1.1.1.1', db, send, now: NOW })
    expect(res.ok).toBe(false)
    expect(res.ok === false && res.error).toBeTruthy()
    expect(JSON.stringify(res)).not.toContain('duplicate key')
    expect(send).not.toHaveBeenCalled()
    expect(err.mock.calls.some(c => String(c[0]).includes('"service":"signup"'))).toBe(true)
    err.mockRestore()
  })

  it('fallo al comprobar el slug → mensaje genérico con log, sin gastar envíos', async () => {
    const { db, ops } = fakeDb({ selectError: 'connection terminated' })
    const { send } = sender()
    const err = vi.spyOn(console, 'error').mockImplementation(() => {})
    const res = await handleSignupRequest(valid, { ip: '1.1.1.1', db, send, now: NOW })
    expect(res).toMatchObject({ ok: false, error: expect.any(String) })
    expect(JSON.stringify(res)).not.toContain('connection terminated')
    expect(ops).toEqual([])
    expect(send).not.toHaveBeenCalled()
    expect(buckets()).toEqual(['signup-check'])
    expect(err.mock.calls.some(c => String(c[0]).includes('"service":"signup"'))).toBe(true)
    err.mockRestore()
  })

  it('fallo de la RPC de perfil → mensaje genérico', async () => {
    const { db } = fakeDb({ rpcError: 'permission denied for function' })
    const { send } = sender()
    const err = vi.spyOn(console, 'error').mockImplementation(() => {})
    const res = await handleSignupRequest(valid, { ip: '1.1.1.1', db, send, now: NOW })
    expect(res.ok).toBe(false)
    expect(JSON.stringify(res)).not.toContain('permission denied')
    expect(send).not.toHaveBeenCalled()
    err.mockRestore()
  })

  it('fallo del envío → error genérico', async () => {
    const { db } = fakeDb()
    const send = vi.fn(async () => ({ ok: false }))
    const res = await handleSignupRequest(valid, { ip: '1.1.1.1', db, send, now: NOW })
    expect(res.ok).toBe(false)
    expect(res.ok === false && res.error).toBeTruthy()
  })
})
