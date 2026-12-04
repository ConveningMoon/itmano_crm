import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { confirmSignupCore, getPendingSignup } from '@/lib/signup/confirm'
import { signupTelegramText } from '@/lib/signup/notify'
import { ACCOUNT_EXISTS } from '@/lib/signup/request'
import { newSignupToken } from '@/lib/signup/token'

type Row = Record<string, unknown>
type AuthUser = { id: string; email: string; password?: string }
interface World { requests: Row[]; users: AuthUser[]; profiles: Set<string>; tenants: Set<string>; discarded: string[] }

const EMAIL = 'ana@example.com'

function requestRow(hash: string, over: Row = {}): Row {
  return {
    id: 'req-1', email: EMAIL, business_name: 'Equipo Sol', slug: 'equipo-sol',
    plan: 'trial', billing_cycle: null, token_hash: hash, status: 'pending',
    error: null, tenant_id: null, expires_at: new Date(Date.now() + 3_600_000).toISOString(),
    ...over,
  }
}

/**
 * Base en memoria con las mismas reglas que la real: el update filtra y escribe
 * de una vez (como un UPDATE … RETURNING), y provision_tenant es todo o nada.
 */
function fakeDb(opts: {
  requests?: Row[]
  users?: AuthUser[]
  profiles?: string[]
  tenants?: string[]
  updateError?: string
  rpcErrors?: Record<string, string>
  /** Dentro de provision_tenant, antes de escribir. `commit`: escribe y pierde la respuesta. */
  onProvision?: (world: World) => { error: string; code?: string; commit?: boolean } | void
  /** Justo después de cerrar la solicitud como fallida. */
  onFailed?: (world: World) => void
  onDiscard?: (world: World) => void
  onCreateUser?: (world: World) => { code?: string; message: string; status?: number } | void
} = {}) {
  const world: World = {
    requests: opts.requests ?? [],
    users: [...(opts.users ?? [])],
    profiles: new Set(opts.profiles ?? []),
    tenants: new Set(opts.tenants ?? []),
    discarded: [],
  }
  let nextUser = 1

  function from(table: string) {
    if (table !== 'signup_requests') throw new Error(`tabla inesperada ${table}`)
    const filters: ((r: Row) => boolean)[] = []
    let patch: Row | null = null
    const run = (): { data: Row[] | null; error: { message: string } | null } => {
      if (patch && opts.updateError) return { data: null, error: { message: opts.updateError } }
      const hit = world.requests.filter(r => filters.every(f => f(r)))
      if (patch) for (const r of hit) Object.assign(r, patch)
      if (patch?.status === 'failed' && hit.length) opts.onFailed?.(world)
      return { data: hit.map(r => ({ ...r })), error: null }
    }
    const b = {
      select: () => b,
      update: (p: Row) => { patch = p; return b },
      eq: (c: string, v: unknown) => { filters.push(r => r[c] === v); return b },
      neq: (c: string, v: unknown) => { filters.push(r => r[c] !== v); return b },
      is: (c: string, v: unknown) => { filters.push(r => (r[c] ?? null) === v); return b },
      gt: (c: string, v: string) => { filters.push(r => String(r[c]) > v); return b },
      limit: () => b,
      maybeSingle: async () => {
        const { data, error } = run()
        return { data: data?.[0] ?? null, error }
      },
      then: (resolve: (v: unknown) => unknown, reject?: (e: unknown) => unknown) => Promise.resolve(run()).then(resolve, reject),
    }
    return b
  }

  const rpc = vi.fn(async (fn: string, args: Row) => {
    const failure = opts.rpcErrors?.[fn]
    if (failure) return { data: null, error: { message: failure } }
    if (fn === 'auth_user_id_by_email') {
      return { data: world.users.find(u => u.email === args.p_email)?.id ?? null, error: null }
    }
    if (fn === 'auth_email_has_profile') {
      return { data: world.users.some(u => u.email === args.p_email && world.profiles.has(u.id)), error: null }
    }
    if (fn === 'auth_discard_unprofiled_user') {
      opts.onDiscard?.(world)
      const hit = world.users.filter(u => u.email === args.p_email)
      if (!hit.length || hit.some(u => world.profiles.has(u.id))) return { data: false, error: null }
      world.users = world.users.filter(u => !hit.includes(u))
      world.discarded.push(...hit.map(u => u.id))
      return { data: true, error: null }
    }
    if (fn === 'provision_tenant') {
      const forced = opts.onProvision?.(world)
      if (forced && !forced.commit) return { data: null, error: { message: forced.error, code: forced.code ?? '' } }
      const req = world.requests.find(r => r.id === args.p_signup_request_id)
      if (req?.status !== 'processing') return { data: null, error: { message: 'signup_request_not_processing', code: 'P0001' } }
      if (world.tenants.has(String(args.p_id))) return { data: null, error: { message: 'slug_taken', code: '23505' } }
      const owner = String(args.p_owner_user_id)
      if (!world.users.some(u => u.id === owner)) return { data: null, error: { message: 'violates foreign key constraint', code: '23503' } }
      if (world.profiles.has(owner)) return { data: null, error: { message: 'duplicate key value violates unique constraint', code: '23505' } }
      world.tenants.add(String(args.p_id))
      world.profiles.add(owner)
      Object.assign(req, { status: 'consumed', tenant_id: args.p_id })
      if (forced) return { data: null, error: { message: forced.error, code: forced.code ?? '' } }
      return { data: args.p_id, error: null }
    }
    throw new Error(`rpc inesperada ${fn}`)
  })

  const createUser = vi.fn(async ({ email }: { email: string; email_confirm?: boolean }) => {
    const failure = opts.onCreateUser?.(world)
    if (failure) return { data: { user: null }, error: failure }
    if (world.users.some(u => u.email === email)) {
      return { data: { user: null }, error: { code: 'email_exists', status: 422, message: 'A user with this email address has already been registered' } }
    }
    const user = { id: `new-${nextUser++}`, email }
    world.users.push(user)
    return { data: { user: { id: user.id } }, error: null }
  })
  return {
    // Sólo createUser: cualquier otra llamada a la Admin API (borrar o confirmar un
    // usuario que ya existía) lanza.
    db: { from, rpc, auth: { admin: { createUser } } } as never,
    world, rpc, createUser,
  }
}

function makeDeps(db: never) {
  return {
    db,
    createSession: vi.fn<(email: string, userId: string) => Promise<void>>(async () => {}),
    startCheckout: vi.fn<(tenantId: string, plan: string, cycle: string) => Promise<{ transactionId: string }>>(
      async () => ({ transactionId: 'txn_123' }),
    ),
    notify: vi.fn<(text: string) => Promise<void>>(async () => {}),
  }
}

let token: string
let hash: string
let logs: string[]

beforeEach(() => {
  ({ token, hash } = newSignupToken())
  logs = []
  for (const level of ['error', 'warn', 'info', 'log'] as const) {
    vi.spyOn(console, level).mockImplementation((...args: unknown[]) => { logs.push(args.map(String).join(' ')) })
  }
})
afterEach(() => {
  // Ni el token, ni su hash, ni el correo salen en un log.
  expect(logs.join('\n')).not.toContain(token)
  expect(logs.join('\n')).not.toContain(hash)
  expect(logs.join('\n')).not.toContain(EMAIL)
  for (const line of logs) expect(JSON.parse(line).service).toBe('signup')
  vi.restoreAllMocks()
})

describe('getPendingSignup', () => {
  it('devuelve negocio y correo sin modificar la solicitud', async () => {
    const row = requestRow(hash)
    const before = { ...row }
    const { db } = fakeDb({ requests: [row] })
    expect(await getPendingSignup(db, token)).toEqual({ businessName: 'Equipo Sol', email: EMAIL })
    expect(row).toEqual(before)
  })

  it.each([
    ['caducada', { expires_at: new Date(Date.now() - 1000).toISOString() }],
    ['usada', { status: 'consumed' }],
    ['en proceso', { status: 'processing' }],
    ['fallida', { status: 'failed' }],
    ['señuelo', { error: ACCOUNT_EXISTS }],
  ])('%s → null', async (_name, over) => {
    const { db } = fakeDb({ requests: [requestRow(hash, over)] })
    expect(await getPendingSignup(db, token)).toBeNull()
  })

  it('lo que no tiene la forma de un token no llega a la base', async () => {
    const from = vi.fn()
    for (const bad of ['', 'corto', `${token}=`, 'a'.repeat(5000), undefined, ['a'], { a: 1 }]) {
      expect(await getPendingSignup({ from } as never, bad as never)).toBeNull()
    }
    expect(from).not.toHaveBeenCalled()
  })
})

describe('confirmSignupCore — reclamo', () => {
  it('sin fila → used_or_expired, sin crear usuario', async () => {
    const { db, createUser } = fakeDb()
    const deps = makeDeps(db)
    expect(await confirmSignupCore(token, deps)).toEqual({ ok: false, error: 'used_or_expired' })
    expect(createUser).not.toHaveBeenCalled()
    expect(deps.createSession).not.toHaveBeenCalled()
    expect(deps.notify).not.toHaveBeenCalled()
  })

  it.each([
    ['caducada', { expires_at: new Date(Date.now() - 1000).toISOString() }],
    ['señuelo', { error: ACCOUNT_EXISTS }],
    ['usada', { status: 'consumed' }],
  ])('%s → used_or_expired y la fila queda igual', async (_name, over) => {
    const row = requestRow(hash, over)
    const before = { ...row }
    const { db, createUser } = fakeDb({ requests: [row] })
    expect(await confirmSignupCore(token, makeDeps(db))).toEqual({ ok: false, error: 'used_or_expired' })
    expect(row).toEqual(before)
    expect(createUser).not.toHaveBeenCalled()
  })

  it('lo que no tiene la forma de un token ni consulta la base', async () => {
    const from = vi.fn()
    const deps = makeDeps({ from } as never)
    expect(await confirmSignupCore({ $ne: null } as never, deps)).toEqual({ ok: false, error: 'used_or_expired' })
    expect(from).not.toHaveBeenCalled()
  })

  it('la base falla al reclamar → retry: el enlace sigue sirviendo', async () => {
    const row = requestRow(hash)
    const { db, createUser } = fakeDb({ requests: [row], updateError: 'connection reset' })
    expect(await confirmSignupCore(token, makeDeps(db))).toEqual({ ok: false, error: 'retry' })
    expect(row.status).toBe('pending')
    expect(createUser).not.toHaveBeenCalled()
  })

  it('dos confirmaciones concurrentes del mismo token → una cuenta', async () => {
    const { db, createUser, world } = fakeDb({ requests: [requestRow(hash)] })
    const deps = makeDeps(db)
    const results = await Promise.all([confirmSignupCore(token, deps), confirmSignupCore(token, deps)])
    expect(results.filter(r => r.ok)).toHaveLength(1)
    expect(results.filter(r => !r.ok)).toEqual([{ ok: false, error: 'used_or_expired' }])
    expect(createUser).toHaveBeenCalledTimes(1)
    expect(world.tenants.size).toBe(1)
    expect(deps.createSession).toHaveBeenCalledTimes(1)
  })
})

describe('confirmSignupCore — usuario', () => {
  it('email con perfil → solicitud failed, account_exists, sin sesión', async () => {
    const row = requestRow(hash)
    const { db, createUser, world } = fakeDb({
      requests: [row], users: [{ id: 'u1', email: EMAIL }], profiles: ['u1'],
    })
    const deps = makeDeps(db)
    expect(await confirmSignupCore(token, deps)).toEqual({ ok: false, error: 'account_exists' })
    expect(row).toMatchObject({ status: 'failed', error: 'account_exists' })
    expect(createUser).not.toHaveBeenCalled()
    expect(world.discarded).toEqual([])
    expect(world.tenants.size).toBe(0)
    expect(deps.createSession).not.toHaveBeenCalled()
  })

  it('usuario nuevo: se crea con el correo confirmado y sin contraseña', async () => {
    const { db, createUser } = fakeDb({ requests: [requestRow(hash)] })
    await confirmSignupCore(token, makeDeps(db))
    expect(createUser).toHaveBeenCalledWith({ email: EMAIL, email_confirm: true })
  })

  it('usuario de Auth sin perfil → se descarta y el dueño es otro usuario, sin la contraseña anterior', async () => {
    const { db, rpc, world } = fakeDb({ requests: [requestRow(hash)], users: [{ id: 'intruso', email: EMAIL, password: 'suya' }] })
    const deps = makeDeps(db)
    expect((await confirmSignupCore(token, deps)).ok).toBe(true)
    expect(world.discarded).toEqual(['intruso'])
    expect(world.users).toEqual([{ id: 'new-1', email: EMAIL }])
    expect(rpc).toHaveBeenCalledWith('provision_tenant', expect.objectContaining({ p_owner_user_id: 'new-1' }))
    expect(deps.createSession).toHaveBeenCalledWith(EMAIL, 'new-1')
  })

  it('dos solicitudes del mismo correo: la segunda, después de la primera → account_exists, un solo tenant', async () => {
    const second = newSignupToken()
    const { db, world, createUser } = fakeDb({
      requests: [requestRow(hash), requestRow(second.hash, { id: 'req-2', slug: 'otro-slug' })],
    })
    const deps = makeDeps(db)
    expect((await confirmSignupCore(token, deps)).ok).toBe(true)
    expect(await confirmSignupCore(second.token, deps)).toEqual({ ok: false, error: 'account_exists' })
    expect([...world.tenants]).toEqual(['tenant-equipo-sol'])
    expect(createUser).toHaveBeenCalledTimes(1)
    expect(deps.createSession).toHaveBeenCalledTimes(1)
  })

  it('dos solicitudes del mismo correo a la vez → un solo tenant y su dueño sigue existiendo', async () => {
    const second = newSignupToken()
    const { db, world } = fakeDb({
      requests: [requestRow(hash), requestRow(second.hash, { id: 'req-2', slug: 'otro-slug' })],
    })
    const deps = makeDeps(db)
    const results = await Promise.all([confirmSignupCore(token, deps), confirmSignupCore(second.token, deps)])
    expect(results.filter(r => r.ok)).toHaveLength(1)
    expect(results.find(r => !r.ok)).toEqual({ ok: false, error: 'account_exists' })
    expect(world.tenants.size).toBe(1)
    expect(world.users.map(u => u.id)).toEqual([...world.profiles])
  })

  it('alguien recrea el correo entre el descarte y el alta → se descarta otra vez', async () => {
    let times = 0
    const { db, world } = fakeDb({
      requests: [requestRow(hash)],
      onCreateUser: w => {
        if (times++ > 0) return
        w.users.push({ id: 'intruso', email: EMAIL, password: 'suya' })
      },
    })
    const deps = makeDeps(db)
    expect((await confirmSignupCore(token, deps)).ok).toBe(true)
    expect(world.discarded).toEqual(['intruso'])
    expect(deps.createSession).toHaveBeenCalledWith(EMAIL, 'new-1')
  })

  it('el correo se recrea siempre → unknown tras unos intentos, nunca se usa ese usuario', async () => {
    let n = 0
    const row = requestRow(hash)
    const { db, world, createUser } = fakeDb({
      requests: [row],
      onCreateUser: w => { w.users.push({ id: `intruso-${n++}`, email: EMAIL }) },
    })
    expect(await confirmSignupCore(token, makeDeps(db))).toEqual({ ok: false, error: 'unknown' })
    expect(createUser).toHaveBeenCalledTimes(3)
    expect(world.profiles.size).toBe(0)
    expect(world.tenants.size).toBe(0)
    expect(row.status).toBe('failed')
  })

  it('createUser pierde la carrera y el usuario ya tiene perfil → account_exists', async () => {
    const row = requestRow(hash)
    const { db, world } = fakeDb({
      requests: [row],
      onCreateUser: w => {
        w.users.push({ id: 'raced', email: EMAIL })
        w.profiles.add('raced')
        // Sin `code`: sólo el mensaje.
        return { message: 'User already registered', status: 400 }
      },
    })
    expect(await confirmSignupCore(token, makeDeps(db))).toEqual({ ok: false, error: 'account_exists' })
    expect(row.status).toBe('failed')
    expect(world.tenants.size).toBe(0)
    expect(world.users.map(u => u.id)).toEqual(['raced'])
  })

  it('otra confirmación descarta al usuario antes del alta → el alta falla y no se borra el de la otra', async () => {
    const { db, world } = fakeDb({
      requests: [requestRow(hash), requestRow('otro-hash', { id: 'req-2', status: 'processing' })],
      onProvision: w => { w.users = [{ id: 'de-la-otra', email: EMAIL }] },
    })
    expect(await confirmSignupCore(token, makeDeps(db))).toEqual({ ok: false, error: 'unknown' })
    expect(world.users.map(u => u.id)).toEqual(['de-la-otra'])
  })

  it.each([
    ['createUser', { onCreateUser: () => ({ message: 'Database error creating new user', status: 500 }) }],
    ['auth_email_has_profile', { rpcErrors: { auth_email_has_profile: 'boom' } }],
    ['auth_discard_unprofiled_user', { rpcErrors: { auth_discard_unprofiled_user: 'boom' } }],
  ])('falla %s → solicitud failed, unknown, sin tenant', async (_name, opts) => {
    const row = requestRow(hash)
    const { db, world } = fakeDb({ requests: [row], ...opts })
    expect(await confirmSignupCore(token, makeDeps(db))).toEqual({ ok: false, error: 'unknown' })
    expect(row.status).toBe('failed')
    expect(world.tenants.size).toBe(0)
    expect(world.discarded).toEqual([])
    expect(logs.length).toBeGreaterThan(0)
  })
})

describe('confirmSignupCore — provision_tenant', () => {
  it('siempre empieza en la prueba, con la solicitud y el dueño', async () => {
    const { db, rpc } = fakeDb({ requests: [requestRow(hash, { plan: 'partner', billing_cycle: 'month' })] })
    await confirmSignupCore(token, makeDeps(db))
    expect(rpc).toHaveBeenCalledWith('provision_tenant', expect.objectContaining({
      p_id: 'tenant-equipo-sol', p_slug: 'equipo-sol', p_name: 'Equipo Sol',
      p_plan: 'growth', p_trial: true, p_ai_budget: 25,
      p_owner_user_id: 'new-1', p_signup_request_id: 'req-1',
    }))
  })

  it('falla con usuario creado → se descarta, solicitud failed, unknown sin detalle', async () => {
    const row = requestRow(hash)
    const { db, world } = fakeDb({ requests: [row], onProvision: () => ({ error: 'deadlock detected', code: '40P01' }) })
    const deps = makeDeps(db)
    expect(await confirmSignupCore(token, deps)).toEqual({ ok: false, error: 'unknown' })
    expect(world.discarded).toEqual(['new-1'])
    expect(world.users).toEqual([])
    expect(row.status).toBe('failed')
    expect(logs.some(l => l.includes('deadlock detected'))).toBe(true)
    expect(deps.createSession).not.toHaveBeenCalled()
    expect(deps.notify).not.toHaveBeenCalled()
  })

  it('el perfil aparece justo antes del descarte (la lectura previa no lo vio) → la cuenta no se borra', async () => {
    let discards = 0
    const { db, world } = fakeDb({
      requests: [requestRow(hash)],
      onProvision: () => ({ error: 'deadlock detected', code: '40P01' }),
      // El primer descarte es el del alta; el segundo, el de la reversión.
      onDiscard: w => { if (++discards === 2) w.profiles.add('new-1') },
    })
    expect((await confirmSignupCore(token, makeDeps(db))).ok).toBe(false)
    expect(discards).toBe(2)
    expect(world.users.map(u => u.id)).toEqual(['new-1'])
    expect(world.profiles.has('new-1')).toBe(true)
  })

  it('slug_taken → error propio, usuario creado borrado', async () => {
    const row = requestRow(hash)
    const { db, world } = fakeDb({ requests: [row], tenants: ['tenant-equipo-sol'] })
    expect(await confirmSignupCore(token, makeDeps(db))).toEqual({ ok: false, error: 'slug_taken' })
    expect(row).toMatchObject({ status: 'failed', error: 'slug_taken' })
    expect(world.discarded).toEqual(['new-1'])
  })

  it('el usuario que creó lo adoptó otra confirmación (ya con perfil) → no se borra, account_exists', async () => {
    const row = requestRow(hash)
    const { db, world } = fakeDb({
      requests: [row],
      onProvision: w => { w.profiles.add('new-1'); return { error: 'duplicate key value', code: '23505' } },
    })
    expect(await confirmSignupCore(token, makeDeps(db))).toEqual({ ok: false, error: 'account_exists' })
    expect(world.discarded).toEqual([])
    expect(world.profiles.has('new-1')).toBe(true)
    expect(row).toMatchObject({ status: 'failed', error: 'account_exists' })
  })

  it.each([
    ['sin código', ''],
    ['código de red', 'ECONNRESET'],
    ['código de red con forma parecida a SQLSTATE', 'EPIPE'],
    ['conexión caída en Postgres', '08006'],
    ['servidor apagándose', '57P01'],
  ])('fallo ambiguo (%s) → el usuario creado NO se borra', async (_n, code) => {
    const row = requestRow(hash)
    const { db, world } = fakeDb({ requests: [row], onProvision: () => ({ error: 'fetch failed', code }) })
    expect(await confirmSignupCore(token, makeDeps(db))).toEqual({ ok: false, error: 'unknown' })
    expect(world.discarded).toEqual([])
    expect(row.status).toBe('failed')
  })

  it('fallo de red y el commit llega después de cerrar la solicitud → el usuario NO se borra', async () => {
    const { db, world } = fakeDb({
      requests: [requestRow(hash)],
      onProvision: () => ({ error: 'fetch failed' }),
      onFailed: w => { w.tenants.add('tenant-equipo-sol'); w.profiles.add('new-1') },
    })
    expect((await confirmSignupCore(token, makeDeps(db))).ok).toBe(false)
    expect(world.discarded).toEqual([])
    expect(world.profiles.has('new-1')).toBe(true)
  })

  it('otra solicitud del mismo correo está en proceso → no se borra el usuario', async () => {
    const { db, world } = fakeDb({
      requests: [requestRow(hash), requestRow('otro-hash', { id: 'req-2', status: 'processing' })],
      onProvision: () => ({ error: 'deadlock detected', code: '40P01' }),
    })
    expect(await confirmSignupCore(token, makeDeps(db))).toEqual({ ok: false, error: 'unknown' })
    expect(world.discarded).toEqual([])
  })

  it('la transacción se confirmó pero la respuesta se perdió → la cuenta existe y se sigue', async () => {
    const row = requestRow(hash)
    const { db, world } = fakeDb({ requests: [row], onProvision: () => ({ error: 'fetch failed', commit: true }) })
    const deps = makeDeps(db)
    expect(await confirmSignupCore(token, deps)).toEqual({ ok: true, redirectTo: '/dashboard?bienvenida=1' })
    expect(world.discarded).toEqual([])
    expect(row.status).toBe('consumed')
    expect(deps.createSession).toHaveBeenCalledWith(EMAIL, 'new-1')
  })

  it('una excepción inesperada no deja la solicitud en proceso', async () => {
    const row = requestRow(hash)
    const { db, createUser } = fakeDb({ requests: [row] })
    createUser.mockRejectedValueOnce(new Error('socket hang up'))
    expect(await confirmSignupCore(token, makeDeps(db))).toEqual({ ok: false, error: 'unknown' })
    expect(row.status).toBe('failed')
  })
})

describe('confirmSignupCore — después de crear la cuenta', () => {
  it('prueba → dashboard, sin checkout, con aviso', async () => {
    const { db } = fakeDb({ requests: [requestRow(hash)] })
    const deps = makeDeps(db)
    expect(await confirmSignupCore(token, deps)).toEqual({ ok: true, redirectTo: '/dashboard?bienvenida=1' })
    expect(deps.createSession).toHaveBeenCalledWith(EMAIL, 'new-1')
    expect(deps.startCheckout).not.toHaveBeenCalled()
    const text = deps.notify.mock.calls[0][0]
    expect(text).toContain('Equipo Sol')
    expect(text).toContain('Prueba')
  })

  it('growth anual → checkout del tenant recién creado', async () => {
    const { db } = fakeDb({ requests: [requestRow(hash, { plan: 'growth', billing_cycle: 'year' })] })
    const deps = makeDeps(db)
    expect(await confirmSignupCore(token, deps)).toEqual({ ok: true, redirectTo: '/pago?_ptxn=txn_123&desde=registro' })
    expect(deps.startCheckout).toHaveBeenCalledTimes(1)
    expect(deps.startCheckout).toHaveBeenCalledWith('tenant-equipo-sol', 'growth', 'year')
  })

  it('startCheckout lanza → dashboard con la prueba, queda en el log', async () => {
    const { db } = fakeDb({ requests: [requestRow(hash, { plan: 'growth', billing_cycle: 'year' })] })
    const deps = makeDeps(db)
    deps.startCheckout.mockRejectedValueOnce(new Error('Paddle no configurado'))
    expect(await confirmSignupCore(token, deps)).toEqual({ ok: true, redirectTo: '/dashboard?bienvenida=1' })
    expect(logs.some(l => l.includes('checkout_failed'))).toBe(true)
  })

  it('notify lanza → no afecta al resultado', async () => {
    const { db } = fakeDb({ requests: [requestRow(hash)] })
    const deps = makeDeps(db)
    deps.notify.mockRejectedValueOnce(new Error('telegram caído'))
    expect(await confirmSignupCore(token, deps)).toEqual({ ok: true, redirectTo: '/dashboard?bienvenida=1' })
  })

  it('createSession lanza → la cuenta queda y va a /login, sin checkout', async () => {
    const row = requestRow(hash, { plan: 'growth', billing_cycle: 'month' })
    const { db, world } = fakeDb({ requests: [row] })
    const deps = makeDeps(db)
    deps.createSession.mockRejectedValueOnce(new Error('otp_expired'))
    expect(await confirmSignupCore(token, deps)).toEqual({ ok: true, redirectTo: '/login?error=cuenta-creada' })
    expect(world.discarded).toEqual([])
    expect(row.status).toBe('consumed')
    expect(world.tenants.size).toBe(1)
    expect(deps.notify).toHaveBeenCalledTimes(1)
    expect(deps.startCheckout).not.toHaveBeenCalled()
  })
})

describe('signupTelegramText', () => {
  beforeEach(() => { vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'https://xpaixcowvyksgluazwzn.supabase.co') })
  afterEach(() => { vi.unstubAllEnvs() })
  const base = { businessName: 'Equipo Sol', slug: 'equipo-sol', email: EMAIL }

  it('prueba', () => {
    expect(signupTelegramText({ ...base, plan: 'trial', cycle: null }))
      .toBe('[sandbox] Nueva alta: Equipo Sol (equipo-sol) · eligió Prueba · ana@example.com')
  })
  it('plan de pago con ciclo', () => {
    expect(signupTelegramText({ ...base, plan: 'growth', cycle: 'year' })).toContain('eligió Growth anual ·')
  })
  it('escapa el HTML que Telegram interpretaría', () => {
    expect(signupTelegramText({ ...base, businessName: 'Sol & <b>Luna</b>', plan: 'trial', cycle: null }))
      .toContain('Sol &amp; &lt;b&gt;Luna&lt;/b&gt;')
  })
})
