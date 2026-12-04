import { readdirSync, readFileSync } from 'node:fs'
import { join, relative, sep } from 'node:path'
import { describe, it, expect, vi } from 'vitest'
import { createFreshAuthUser } from '@/lib/auth/fresh-user'

// Un usuario de Auth sin perfil puede ser de quien se adelantó con una contraseña
// suya: nunca se reutiliza.

const EMAIL = 'ana@example.com'
type User = { id: string; profile?: boolean }

function fakeDb(opts: {
  users?: User[]
  rpcErrors?: Record<string, string>
  /** Antes de cada createUser. */
  onCreate?: (users: User[], call: number) => { code?: string; message: string } | void
} = {}) {
  let users = [...(opts.users ?? [])]
  const calls: string[] = []
  let creates = 0
  const rpc = vi.fn(async (fn: string, args: { p_email: string }) => {
    calls.push(fn)
    expect(args).toEqual({ p_email: EMAIL })
    if (opts.rpcErrors?.[fn]) return { data: null, error: { message: opts.rpcErrors[fn] } }
    if (fn === 'auth_email_has_profile') return { data: users.some(u => u.profile), error: null }
    if (fn === 'auth_discard_unprofiled_user') {
      if (!users.length || users.some(u => u.profile)) return { data: false, error: null }
      users = []
      return { data: true, error: null }
    }
    throw new Error(`rpc inesperada ${fn}`)
  })
  const createUser = vi.fn<(input: { email: string; email_confirm: boolean }) => Promise<unknown>>(async () => {
    calls.push('createUser')
    creates++
    const forced = opts.onCreate?.(users, creates)
    if (forced) return { data: { user: null }, error: forced }
    if (users.length) return { data: { user: null }, error: { code: 'email_exists', message: 'A user with this email address has already been registered' } }
    users = [{ id: `new-${creates}` }]
    return { data: { user: { id: `new-${creates}` } }, error: null }
  })
  return { db: { rpc, auth: { admin: { createUser } } } as never, calls, createUser, users: () => users }
}

describe('createFreshAuthUser', () => {
  it('correo libre → crea el usuario confirmado y sin contraseña', async () => {
    const f = fakeDb()
    expect(await createFreshAuthUser(f.db, EMAIL)).toEqual({ ok: true, userId: 'new-1' })
    expect(f.createUser).toHaveBeenCalledWith({ email: EMAIL, email_confirm: true })
    expect(f.calls).toEqual(['auth_email_has_profile', 'auth_discard_unprofiled_user', 'createUser'])
  })

  it('usuario sin perfil → lo descarta y crea otro, con otro id', async () => {
    const f = fakeDb({ users: [{ id: 'intruso' }] })
    expect(await createFreshAuthUser(f.db, EMAIL)).toEqual({ ok: true, userId: 'new-1' })
    expect(f.users()).toEqual([{ id: 'new-1' }])
  })

  it('usuario con perfil → has_profile, sin descartar ni crear', async () => {
    const f = fakeDb({ users: [{ id: 'u1', profile: true }] })
    expect(await createFreshAuthUser(f.db, EMAIL)).toEqual({ ok: false, reason: 'has_profile' })
    expect(f.calls).toEqual(['auth_email_has_profile'])
    expect(f.users()).toEqual([{ id: 'u1', profile: true }])
  })

  it('el perfil aparece durante el alta → has_profile, no se borra', async () => {
    const f = fakeDb({ onCreate: users => { users.push({ id: 'u1', profile: true }) } })
    expect(await createFreshAuthUser(f.db, EMAIL)).toEqual({ ok: false, reason: 'has_profile' })
    expect(f.users()).toEqual([{ id: 'u1', profile: true }])
  })

  it('el correo se recrea entre medias → descarta de nuevo', async () => {
    const f = fakeDb({ onCreate: (users, call) => { if (call < 3) users.push({ id: `intruso-${call}` }) } })
    expect(await createFreshAuthUser(f.db, EMAIL)).toEqual({ ok: true, userId: 'new-3' })
  })

  it.each([
    { code: 'email_exists', message: 'x' },
    { code: 'user_already_exists', message: 'x' },
    { message: 'A user with this email address has already been registered' },
  ])('el correo sigue registrado (%j) → error tras 3 intentos', async error => {
    const f = fakeDb({ onCreate: () => error })
    expect(await createFreshAuthUser(f.db, EMAIL)).toMatchObject({ ok: false, reason: 'error' })
    expect(f.createUser).toHaveBeenCalledTimes(3)
  })

  it('otro error de createUser → error con su mensaje, sin reintentar', async () => {
    const f = fakeDb({ onCreate: () => ({ message: 'Database error creating new user' }) })
    expect(await createFreshAuthUser(f.db, EMAIL)).toEqual({ ok: false, reason: 'error', message: 'Database error creating new user' })
    expect(f.createUser).toHaveBeenCalledTimes(1)
  })

  it.each(['auth_email_has_profile', 'auth_discard_unprofiled_user'])('%s falla → error, sin crear', async fn => {
    const f = fakeDb({ users: [{ id: 'u1' }], rpcErrors: { [fn]: 'boom' } })
    expect(await createFreshAuthUser(f.db, EMAIL)).toMatchObject({ ok: false, reason: 'error', message: expect.stringContaining('boom') })
    expect(f.createUser).not.toHaveBeenCalled()
  })
})

describe('única vía de alta de usuarios de Auth', () => {
  const SRC = join(process.cwd(), 'src')
  const sources = (readdirSync(SRC, { recursive: true, encoding: 'utf8' }))
    .filter(f => /\.tsx?$/.test(f))
    .map(f => ({ file: relative(SRC, join(SRC, f)).split(sep).join('/'), text: readFileSync(join(SRC, f), 'utf8') }))

  it('sólo createFreshAuthUser llama a admin.createUser', () => {
    expect(sources.filter(s => /\.admin\s*\.createUser\(/.test(s.text)).map(s => s.file)).toEqual(['lib/auth/fresh-user.ts'])
  })

  it('nadie confirma el correo de un usuario que ya existía', () => {
    expect(sources.filter(s => /updateUserById\([\s\S]{0,200}email_confirm/.test(s.text)).map(s => s.file)).toEqual([])
  })
})
