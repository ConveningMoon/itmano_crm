import { describe, it, expect, vi, beforeEach } from 'vitest'

// provisionOwner e inviteAgentAccess nunca vinculan un usuario de Auth que ya
// existía sin perfil: lo descartan y crean otro. Uno con perfil (aunque sea de
// otro tenant) se rechaza sin tocarlo.

type Row = Record<string, unknown>
const state = vi.hoisted(() => ({
  users: [] as { id: string; email: string; password?: string }[],
  tables: {} as Record<string, Record<string, unknown>[]>,
  created: 0,
  createError: null as string | null,
}))

vi.mock('@/lib/supabase/admin', () => ({
  createAdminClient: () => ({
    rpc: async (fn: string, { p_email }: { p_email: string }) => {
      const hit = state.users.filter(u => u.email === p_email)
      const profiled = hit.some(u => (state.tables.user_profiles ?? []).some(p => p.id === u.id))
      if (fn === 'auth_email_has_profile') return { data: profiled, error: null }
      if (fn === 'auth_user_id_by_email') return { data: hit[0]?.id ?? null, error: null }
      if (fn === 'auth_discard_unprofiled_user') {
        if (!hit.length || profiled) return { data: false, error: null }
        state.users = state.users.filter(u => u.email !== p_email)
        return { data: true, error: null }
      }
      throw new Error(`rpc inesperada ${fn}`)
    },
    auth: { admin: {
      createUser: async ({ email }: { email: string }) => {
        if (state.createError) return { data: { user: null }, error: { message: state.createError } }
        if (state.users.some(u => u.email === email)) return { data: { user: null }, error: { code: 'email_exists', message: 'x' } }
        const user = { id: `new-${++state.created}`, email }
        state.users.push(user)
        return { data: { user }, error: null }
      },
    } },
    from: (table: string) => {
      const rows = (state.tables[table] ??= [])
      const filters: ((r: Row) => boolean)[] = []
      let patch: Row | null = null
      const hits = () => rows.filter(r => filters.every(f => f(r)))
      const b = {
        select: () => b,
        eq: (c: string, v: unknown) => { filters.push(r => r[c] === v); return b },
        limit: () => b,
        update: (p: Row) => { patch = p; return b },
        insert: async (row: Row) => { rows.push(row); return { error: null } },
        maybeSingle: async () => ({ data: hits()[0] ?? null, error: null }),
        then: (ok: (v: unknown) => unknown) => {
          if (patch) for (const r of hits()) Object.assign(r, patch)
          return Promise.resolve({ data: hits(), count: hits().length, error: null }).then(ok)
        },
      }
      return b
    },
  }),
}))
vi.mock('@/lib/auth/tenant-context', () => ({ getCurrentTenantContext: vi.fn() }))
vi.mock('next/cache', () => ({ revalidatePath: () => {}, revalidateTag: () => {}, updateTag: () => {} }))
vi.mock('@/lib/paddle/manage', () => ({ scheduleItemsReconcile: () => {} }))

import { getCurrentTenantContext } from '@/lib/auth/tenant-context'
import { provisionOwner } from '@/app/(dashboard)/admin/actions'
import { inviteAgentAccess } from '@/app/(dashboard)/settings/actions'

const EMAIL = 'ana@example.com'
const ctx = getCurrentTenantContext as unknown as ReturnType<typeof vi.fn>

beforeEach(() => {
  state.users = []
  state.created = 0
  state.createError = null
  state.tables = {
    tenants: [{ id: 'tenant-x', name: 'Equipo X' }],
    user_profiles: [],
    agents: [{ id: 'agent-a', tenant_id: 'tenant-x', email: EMAIL, user_id: null }],
    invitations: [],
  }
})

const SITES = [
  {
    name: 'provisionOwner',
    run: () => {
      ctx.mockResolvedValue({ user_id: 'root', email: 'root@example.com', role: 'super_admin', tenant_id: null, agent_id: null, acting_as_tenant: false })
      return provisionOwner({ tenantId: 'tenant-x', email: ` Ana@Example.com ` })
    },
  },
  {
    name: 'inviteAgentAccess',
    run: () => {
      ctx.mockResolvedValue({ user_id: 'owner', email: 'owner@example.com', role: 'agent_owner', tenant_id: 'tenant-x', agent_id: null, acting_as_tenant: false })
      return inviteAgentAccess('agent-a', ` Ana@Example.com `)
    },
  },
]

describe.each(SITES)('$name', ({ name, run }) => {
  it('correo libre → crea el usuario y su perfil', async () => {
    expect(await run()).toEqual({ ok: true, email: EMAIL, created: true })
    expect(state.tables.user_profiles).toEqual([{ id: 'new-1', tenant_id: 'tenant-x', role: 'agent_owner' }])
  })

  it('usuario sin perfil creado por otro → descartado; el perfil es del usuario nuevo', async () => {
    state.users = [{ id: 'intruso', email: EMAIL, password: 'suya' }]
    expect(await run()).toEqual({ ok: true, email: EMAIL, created: true })
    expect(state.users).toEqual([{ id: 'new-1', email: EMAIL }])
    expect(state.tables.user_profiles).toEqual([{ id: 'new-1', tenant_id: 'tenant-x', role: 'agent_owner' }])
    if (name === 'inviteAgentAccess') {
      expect(state.tables.agents[0].user_id).toBe('new-1')
      expect(state.tables.invitations).toHaveLength(1)
    }
  })

  it('usuario con perfil en otro tenant → rechazado, con su rol y tenant, y sin tocarlo', async () => {
    state.users = [{ id: 'u1', email: EMAIL }]
    state.tables.user_profiles = [{ id: 'u1', tenant_id: 'tenant-otro', role: 'agent' }]
    expect(await run()).toEqual({ ok: false, error: 'Este email ya tiene un perfil (Agente en tenant-otro).' })
    expect(state.users).toEqual([{ id: 'u1', email: EMAIL }])
    expect(state.tables.user_profiles).toHaveLength(1)
    expect(state.tables.agents[0].user_id).toBeNull()
    expect(state.tables.invitations).toEqual([])
  })

  it('createUser falla → el mismo texto de error, sin perfil', async () => {
    state.createError = 'Database error creating new user'
    expect(await run()).toEqual({ ok: false, error: 'No se pudo crear el usuario: Database error creating new user' })
    expect(state.tables.user_profiles).toEqual([])
  })
})

it('provisionOwner: el tenant ya tiene owner → no se descarta ni crea ningún usuario', async () => {
  state.users = [{ id: 'sinperfil', email: EMAIL }]
  state.tables.user_profiles = [{ id: 'o1', tenant_id: 'tenant-x', role: 'agent_owner' }]
  expect(await SITES[0].run()).toEqual({ ok: false, error: 'Equipo X ya tiene un owner asignado.' })
  expect(state.users).toEqual([{ id: 'sinperfil', email: EMAIL }])
})

it('inviteAgentAccess: agente ya vinculado o con owner existente conserva las reglas', async () => {
  state.tables.user_profiles = [{ id: 'o1', tenant_id: 'tenant-x', role: 'agent_owner' }]
  expect(await SITES[1].run()).toMatchObject({ ok: true })
  expect(state.tables.user_profiles[1]).toEqual({ id: 'new-1', tenant_id: 'tenant-x', role: 'agent' })
  expect(await SITES[1].run()).toEqual({ ok: false, error: 'Este agente ya tiene acceso' })
})
