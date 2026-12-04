import { describe, it, expect } from 'vitest'
import { slugify, slugError, isSlugTaken, RESERVED_SLUGS } from '@/lib/tenants/slug'
import { HOSTED_SUBDOMAIN_REWRITE } from '@/lib/hosted-page'
import { authEmailFrom } from '@/lib/auth/send-email-hook'
import { addressOf } from '@/lib/email/sender-address'

describe('slugify', () => {
  it('quita acentos y símbolos', () => {
    expect(slugify('Inmobiliaria Peña & Hijos')).toBe('inmobiliaria-pena-hijos')
  })
  it('topa en 40 caracteres', () => {
    expect(slugify('a'.repeat(60)).length).toBe(40)
  })
  it('no deja guiones en los extremos tras el tope', () => {
    expect(slugify('a'.repeat(39) + ' b')).toBe('a'.repeat(39))
  })
})

describe('slugError', () => {
  it('rechaza formato inválido', () => {
    expect(slugError('ab')).toBe('formato')
    expect(slugError('a'.repeat(41))).toBe('formato')
    expect(slugError('Mi-Equipo')).toBe('formato')
    expect(slugError('mi--equipo')).toBe('formato')
  })
  it('rechaza reservados, incluidos los subdominios alojados', () => {
    expect(slugError('admin')).toBe('reservado')
    expect(slugError('lm')).toBe('reservado')
    for (const sub of Object.keys(HOSTED_SUBDOMAIN_REWRITE)) {
      expect(RESERVED_SLUGS.has(sub)).toBe(true)
    }
  })
  it.each(['web', 'hp', 'nl', 'terminos', 'privacidad', 'reembolsos', 'unsubscribe'])(
    '%s es reservado: el proxy no reescribiría sus páginas alojadas', slug => {
      expect(slugError(slug)).toBe('reservado')
    },
  )
  it.each([
    'acceso', 'noreply', 'no-reply', 'support', 'security', 'seguridad', 'billing', 'facturacion', 'pagos',
    'cuenta', 'cuentas', 'info', 'hola', 'contacto', 'equipo', 'notificaciones', 'alertas', 'postmaster',
    'abuse', 'hostmaster', 'webmaster', 'root',
  ])('%s es reservado: sería un remitente del dominio compartido', slug => {
    expect(slugError(slug)).toBe('reservado')
  })
  it('la parte local del remitente de la plataforma es reservada', () => {
    const local = addressOf(authEmailFrom()).split('@')[0]
    expect(local).not.toBe('')
    expect(RESERVED_SLUGS.has(local)).toBe(true)
  })
  it('acepta un slug válido', () => {
    expect(slugError('mi-equipo')).toBeNull()
  })
})

function fakeDb(tenant: unknown, request: unknown) {
  const calls: Array<[string, string, unknown]> = []
  const chain = (data: unknown, table: string) => {
    const q: Record<string, unknown> = {}
    for (const m of ['select', 'eq', 'in', 'gt', 'neq', 'limit']) {
      q[m] = (...a: unknown[]) => { calls.push([table, m, a]); return q }
    }
    q.maybeSingle = async () => ({ data, error: null })
    return q
  }
  return {
    calls,
    from: (t: string) => chain(t === 'tenants' ? tenant : request, t),
  }
}

function failingDb(failing: string) {
  return {
    from: (t: string) => {
      const q: Record<string, unknown> = {}
      for (const m of ['select', 'eq', 'in', 'gt', 'neq', 'limit']) q[m] = () => q
      q.maybeSingle = async () => ({ data: null, error: t === failing ? { message: 'boom' } : null })
      return q
    },
  }
}

describe('isSlugTaken', () => {
  it.each(['tenants', 'signup_requests'])('un error de la base en %s lanza: nunca cuenta como libre', async (table) => {
    await expect(isSlugTaken(failingDb(table) as never, 'x-y')).rejects.toThrow('boom')
  })
  it('true si el tenant existe', async () => {
    const db = fakeDb({ id: 't' }, null)
    expect(await isSlugTaken(db as never, 'x-y')).toBe(true)
  })
  it('true si un tenant con otro slug conserva el id tenant-<slug>', async () => {
    const db = {
      from: () => {
        let hit = false
        const q: Record<string, unknown> = {}
        for (const m of ['select', 'in', 'gt', 'neq', 'limit']) q[m] = () => q
        q.eq = (c: string, v: unknown) => { hit = c === 'id' && v === 'tenant-x-y'; return q }
        q.maybeSingle = async () => ({ data: hit ? { id: 'tenant-x-y' } : null, error: null })
        return q
      },
    }
    expect(await isSlugTaken(db as never, 'x-y')).toBe(true)
    expect(await isSlugTaken(db as never, 'z-y')).toBe(false)
  })
  it('true si hay solicitud vigente', async () => {
    const db = fakeDb(null, { id: 'r' })
    expect(await isSlugTaken(db as never, 'x-y')).toBe(true)
  })
  it('false si no hay nada y excluye el email propio', async () => {
    const db = fakeDb(null, null)
    expect(await isSlugTaken(db as never, 'x-y', 'a@b.com')).toBe(false)
    expect(db.calls.some(([t, m, a]) => t === 'signup_requests' && m === 'neq' && JSON.stringify(a) === JSON.stringify(['email', 'a@b.com']))).toBe(true)
  })
})
