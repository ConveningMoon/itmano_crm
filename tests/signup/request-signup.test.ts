import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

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

import { handleSignupRequest, SIGNUP_GENERIC_ERROR, type SignupEmail } from '@/lib/signup/request'
import { hashSignupToken } from '@/lib/signup/token'
import { appOrigin } from '@/lib/images/image-route'

type Row = Record<string, unknown>

/**
 * Base en memoria con lo que usan `isSlugTaken` y `handleSignupRequest`:
 * select/eq/neq/in/gt/limit/maybeSingle, delete y insert, y la RPC
 * `auth_email_has_profile`.
 */
function fakeDb(opts: { tenants?: Row[]; requests?: Row[]; profiles?: string[]; insertError?: string; rpcError?: string; selectError?: string; deleteError?: string; consumed?: number | null; countError?: string } = {}) {
  const tables: Record<string, Row[]> = {
    tenants: [...(opts.tenants ?? [])],
    signup_requests: [...(opts.requests ?? [])],
  }
  const ops: string[] = []
  const reads: string[] = []
  // Todas las idas a la base en orden, y las filas insertadas.
  const trace: string[] = []
  const inserted: Row[] = []
  const countFilters: [string, string, unknown][] = []

  function from(table: string) {
    const filters: ((r: Row) => boolean)[] = []
    let mode: 'select' | 'delete' | 'count' = 'select'
    const seen: [string, string, unknown][] = []
    const matching = () => tables[table].filter(r => filters.every(f => f(r)))
    const b = {
      select: (_c?: string, o?: { count?: string; head?: boolean }) => { if (o?.count === 'exact' && o.head) mode = 'count'; return b },
      delete: () => { mode = 'delete'; return b },
      eq: (c: string, v: unknown) => { seen.push(['eq', c, v]); filters.push(r => r[c] === v); return b },
      neq: (c: string, v: unknown) => { filters.push(r => r[c] !== v); return b },
      in: (c: string, vs: unknown[]) => { filters.push(r => vs.includes(r[c])); return b },
      gt: (c: string, v: string) => { seen.push(['gt', c, v]); filters.push(r => String(r[c]) > v); return b },
      limit: () => b,
      maybeSingle: async () => {
        reads.push(table)
        trace.push(`select:${table}`)
        if (opts.selectError) return { data: null, error: { message: opts.selectError } }
        return { data: matching()[0] ?? null, error: null }
      },
      insert: async (row: Row) => {
        ops.push(`insert:${table}`)
        trace.push(`insert:${table}`)
        inserted.push(row)
        if (opts.insertError) return { error: { message: opts.insertError } }
        tables[table].push({ status: 'pending', ...row })
        return { error: null }
      },
      then: (resolve: (v: unknown) => unknown, reject?: (e: unknown) => unknown) => {
        if (mode === 'count') {
          trace.push(`count:${table}`)
          countFilters.push(...seen)
          return Promise.resolve(opts.countError
            ? { data: null, count: null, error: { message: opts.countError } }
            : { data: null, count: opts.consumed === undefined ? 0 : opts.consumed, error: null }).then(resolve, reject)
        }
        if (mode === 'delete') {
          ops.push(`delete:${table}`)
          trace.push(`delete:${table}`)
          if (opts.deleteError) return Promise.resolve({ error: { message: opts.deleteError } }).then(resolve, reject)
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
    trace.push(`rpc:${fn}`)
    if (fn !== 'auth_email_has_profile') throw new Error(`rpc inesperada ${fn}`)
    if (opts.rpcError) return { data: null, error: { message: opts.rpcError } }
    return { data: (opts.profiles ?? []).includes(args.p_email), error: null }
  })

  return { db: { from, rpc } as never, tables, ops, reads, trace, inserted, rpc, countFilters }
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

  it('un envío gasta signup-check, signup-ip (5/hora), signup-email (3/hora) y signup-global (20/hora), en ese orden', async () => {
    const { db } = fakeDb()
    const { send } = sender()
    await handleSignupRequest(valid, { ip: '1.1.1.1', db, send, now: NOW })
    expect(rateLimit.calls).toEqual([
      ['1.1.1.1', 'signup-check', 30, 3600],
      ['1.1.1.1', 'signup-ip', 5, 3600],
      ['ana@example.com', 'signup-email', 3, 3600],
      ['all', 'signup-global', 20, 3600],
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

describe('handleSignupRequest — topes globales', () => {
  const CAPACITY = 'Ahora mismo no podemos crear más cuentas. Inténtalo más tarde.'
  const previa = { id: 'r1', email: 'ana@example.com', slug: 'equipo-sol', status: 'pending', expires_at: '2999-01-01T00:00:00.000Z' }
  let warn: ReturnType<typeof vi.spyOn>
  beforeEach(() => { warn = vi.spyOn(console, 'warn').mockImplementation(() => {}) })
  afterEach(() => { warn.mockRestore() })
  const loggedLimits = () => warn.mock.calls.map(c => JSON.parse(String(c[0])))

  it.each([['sin cuenta', []], ['con cuenta', ['ana@example.com']]])(
    'signup-global agotado (%s) → mensaje de capacidad, sin insertar, enviar ni tocar la solicitud vigente', async (_c, profiles) => {
      denied('signup-global')
      const { db, ops, tables } = fakeDb({ profiles, requests: [previa] })
      const { send } = sender()
      expect(await handleSignupRequest(valid, { ip: '1.1.1.1', db, send, now: NOW })).toEqual({ ok: false, error: CAPACITY })
      expect(ops).toEqual([])
      expect(tables.signup_requests).toEqual([previa])
      expect(send).not.toHaveBeenCalled()
      expect(loggedLimits()).toEqual([expect.objectContaining({ service: 'signup', error: 'global_limit', limit: 'hourly_emails' })])
      expect(JSON.stringify(warn.mock.calls)).not.toContain('ana@example.com')
    })

  it.each([['sin cuenta', []], ['con cuenta', ['ana@example.com']]])(
    '50 cuentas en 24 h (%s) → mensaje de capacidad y no gasta el tope por hora', async (_c, profiles) => {
      const { db, ops, countFilters } = fakeDb({ profiles, consumed: 50 })
      const { send } = sender()
      expect(await handleSignupRequest(valid, { ip: '1.1.1.1', db, send, now: NOW })).toEqual({ ok: false, error: CAPACITY })
      expect(ops).toEqual([])
      expect(send).not.toHaveBeenCalled()
      expect(buckets()).not.toContain('signup-global')
      expect(countFilters).toEqual([['eq', 'status', 'consumed'], ['gt', 'consumed_at', '2026-12-01T15:00:00.000Z']])
      expect(loggedLimits()).toEqual([expect.objectContaining({ limit: 'daily_accounts', accounts_24h: 50 })])
    })

  it('con 49 cuentas se sigue registrando', async () => {
    const { db } = fakeDb({ consumed: 49 })
    const { send } = sender()
    expect((await handleSignupRequest(valid, { ip: '1.1.1.1', db, send, now: NOW })).ok).toBe(true)
  })

  it.each([['error de lectura', { countError: 'connection terminated' }], ['sin count', { consumed: null }]])(
    '%s → error genérico, sin registrar a nadie', async (_c, opts) => {
      const err = vi.spyOn(console, 'error').mockImplementation(() => {})
      const { db, ops } = fakeDb(opts)
      const { send } = sender()
      const res = await handleSignupRequest(valid, { ip: '1.1.1.1', db, send, now: NOW })
      expect(res).toEqual({ ok: false, error: SIGNUP_GENERIC_ERROR })
      expect(ops).toEqual([])
      expect(send).not.toHaveBeenCalled()
      expect(err.mock.calls.some(c => String(c[0]).includes('daily_count_failed'))).toBe(true)
      err.mockRestore()
    })

  it('un límite por IP o correo agotado no gasta el tope global', async () => {
    denied('signup-email')
    const { db, trace } = fakeDb()
    const { send } = sender()
    await handleSignupRequest(valid, { ip: '1.1.1.1', db, send, now: NOW })
    expect(buckets()).not.toContain('signup-global')
    expect(trace).not.toContain('count:signup_requests')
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

  it.each([
    ['NUL', 'Equipo\u0000Sol'],
    ['override bidi U+202E', 'Equipo ‮los'],
    ['espacio de ancho cero', 'Equipo​Sol'],
    ['salto de línea', 'Equipo\r\nBcc: x'],
    ['enlace', 'Gana 500 en https://evil.example/x'],
    ['www', 'Visita WWW.evil.example'],
    ['ruta sin esquema', 'Gana en evil.example/x'],
    ['dominio con barra', 'casas.com/'],
    ['puerto', 'evil.example:8080/x'],
    ['IP', '10.0.0.1/x'],
    ['dirección entre ángulos', 'ITMANO <acceso@mail.itmano.com>'],
    ['comillas', 'Equipo "Sol"'],
    ['ángulo suelto', 'Equipo > Sol'],
    ['ancho completo (NFKC)', 'evil.example／x'],
  ])('nombre con %s → error de campo, sin límites ni envío', async (_caso, businessName) => {
    const { db, ops } = fakeDb()
    const { send } = sender()
    const res = await handleSignupRequest({ ...valid, businessName }, { ip: '1.1.1.1', db, send, now: NOW })
    expect(res.ok === false && res.fieldErrors?.businessName).toBeTruthy()
    expect(rateLimit.calls).toEqual([])
    expect(ops).toEqual([])
    expect(send).not.toHaveBeenCalled()
  })

  it.each(['casas.com', 'Niño & Peña, S.A. de C.V.', 'Keller/Williams', "O'Brien Homes", 'J.R. Realty', 'Casas 24/7', 'Sol 🏡'])(
    'acepta el nombre legítimo "%s"', async (businessName) => {
      const { db, tables } = fakeDb()
      const { send } = sender()
      const res = await handleSignupRequest({ ...valid, businessName }, { ip: '1.1.1.1', db, send, now: NOW })
      expect(res.ok).toBe(true)
      expect(tables.signup_requests[0]).toMatchObject({ business_name: businessName })
    })
})

describe('handleSignupRequest — envío', () => {
  it('email con perfil → correo "ya tienes cuenta" y una solicitud señuelo cuyo token no sale', async () => {
    const { db, tables } = fakeDb({ profiles: ['ana@example.com'] })
    const { send, sent } = sender()
    const res = await handleSignupRequest(valid, { ip: '1.1.1.1', db, send, now: NOW })
    expect(res).toEqual({ ok: true, email: 'ana@example.com' })
    expect(sent).toHaveLength(1)
    expect(sent[0]).toMatchObject({ to: 'ana@example.com', kind: 'existing' })
    expect(sent[0].text).toContain(`${appOrigin()}/login`)
    expect(`${sent[0].html}${sent[0].text}`).not.toContain('token=')
    expect(tables.signup_requests).toHaveLength(1)
    expect(tables.signup_requests[0]).toMatchObject({
      email: 'ana@example.com', slug: 'equipo-sol', status: 'pending', error: 'account_exists',
      token_hash: expect.stringMatching(/^[0-9a-f]{64}$/), expires_at: '2026-12-03T15:00:00.000Z',
    })
  })

  it('con y sin cuenta se hacen las mismas operaciones en el mismo orden, con las mismas columnas', async () => {
    const run = async (profiles: string[], sendOk: boolean) => {
      const f = fakeDb({ profiles })
      const send = vi.fn(async () => { f.trace.push('send'); return { ok: sendOk } })
      const res = await handleSignupRequest(valid, { ip: '1.1.1.1', db: f.db, send, now: NOW })
      return { trace: f.trace, res, columns: f.inserted.map(r => Object.keys(r)) }
    }
    for (const sendOk of [true, false]) {
      expect(await run(['ana@example.com'], sendOk)).toEqual(await run([], sendOk))
    }
  })

  it.each([['con cuenta', ['ana@example.com']], ['sin cuenta', []]])(
    'tras sondear un correo %s, otro correo con el mismo slug recibe "en uso"', async (_caso, profiles) => {
      const { db } = fakeDb({ profiles })
      const { send } = sender()
      // isSlugTaken compara con el reloj real: la solicitud tiene que estar vigente.
      const first = await handleSignupRequest(valid, { ip: '1.1.1.1', db, send })
      expect(first).toEqual({ ok: true, email: 'ana@example.com' })
      const second = await handleSignupRequest({ ...valid, email: 'eva@example.com' }, { ip: '1.1.1.1', db, send })
      expect(second).toEqual({ ok: false, fieldErrors: { slug: 'Esa dirección ya está en uso' } })
    })

  it('email nuevo → inserta con el hash del token, envía el enlace y después borra las demás pendientes', async () => {
    const { db, tables, ops } = fakeDb()
    const { send, sent } = sender()
    const res = await handleSignupRequest(valid, { ip: '1.1.1.1', db, send, now: NOW })

    expect(res).toEqual({ ok: true, email: 'ana@example.com' })
    expect(ops).toEqual(['insert:signup_requests', 'delete:signup_requests'])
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
      error:         null,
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

  describe('una solicitud anterior válida sobrevive a un fallo', () => {
    const previa = { id: 'r1', email: 'ana@example.com', slug: 'equipo-sol', status: 'pending', token_hash: 'previo', expires_at: '2999-01-01T00:00:00.000Z' }

    it('si falla el insert', async () => {
      const { db, tables } = fakeDb({ requests: [previa], insertError: 'boom' })
      const { send } = sender()
      const err = vi.spyOn(console, 'error').mockImplementation(() => {})
      const res = await handleSignupRequest(valid, { ip: '1.1.1.1', db, send, now: NOW })
      expect(res.ok).toBe(false)
      expect(tables.signup_requests).toEqual([previa])
      expect(send).not.toHaveBeenCalled()
      err.mockRestore()
    })

    it.each([
      ['el envío devuelve error', async () => ({ ok: false })],
      ['el envío lanza', async () => { throw new Error('red') }],
    ])('si %s: se retira sólo la fila nueva', async (_caso, send) => {
      const { db, tables } = fakeDb({ requests: [previa] })
      const err = vi.spyOn(console, 'error').mockImplementation(() => {})
      const res = await handleSignupRequest(valid, { ip: '1.1.1.1', db, send, now: NOW })
      expect(res).toEqual({ ok: false, error: expect.any(String) })
      expect(tables.signup_requests).toEqual([previa])
      err.mockRestore()
    })

    it('si el envío sale, se borra la anterior y no las de otro estado', async () => {
      const usada = { ...previa, id: 'r2', status: 'consumed', token_hash: 'usado' }
      const { db, tables } = fakeDb({ requests: [previa, usada] })
      const { send } = sender()
      await handleSignupRequest(valid, { ip: '1.1.1.1', db, send, now: NOW })
      expect(tables.signup_requests.map(r => r.id)).toEqual(['r2', undefined])
    })

    it('si falla sólo el borrado final, el correo ya salió: responde ok y lo registra', async () => {
      const { db } = fakeDb({ requests: [previa], deleteError: 'boom' })
      const { send } = sender()
      const err = vi.spyOn(console, 'error').mockImplementation(() => {})
      const res = await handleSignupRequest(valid, { ip: '1.1.1.1', db, send, now: NOW })
      expect(res).toEqual({ ok: true, email: 'ana@example.com' })
      expect(err.mock.calls.some(c => String(c[0]).includes('"service":"signup"'))).toBe(true)
      err.mockRestore()
    })
  })
})
