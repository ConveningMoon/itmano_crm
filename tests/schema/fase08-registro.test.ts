import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { createClient } from '@supabase/supabase-js'

// Node < 22 no trae WebSocket global y createClient lo exige al construirse.
// eslint-disable-next-line @typescript-eslint/no-require-imports
const ws = require('ws') as typeof WebSocket

// Fase 8: la migración 20261202120000_fase08_registro añade signup_requests,
// provision_tenant, auth_email_has_profile, auth_user_id_by_email y
// tenants.onboarding_dismissed_at.

const URL  = process.env.NEXT_PUBLIC_SUPABASE_URL
const KEY  = process.env.SUPABASE_SERVICE_ROLE_KEY
const ANON = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY

const opciones = {
  auth: { autoRefreshToken: false, persistSession: false },
  realtime: { transport: ws },
} as const

const PREFIJO = 'fase08-test'
const SUFIJO = Date.now().toString(36)
const idTenant = (n: string) => `${PREFIJO}-${n}-${SUFIJO}`
const email = (n: string) => `${PREFIJO}-${n}-${SUFIJO}@itmano-test.example.com`

describe.skipIf(!URL || !KEY || !ANON)('fase 8: registro autoservicio', () => {
  const admin = createClient(URL || 'http://localhost', KEY || 'x', opciones)
  const anon = createClient(URL || 'http://localhost', ANON || 'x', opciones)

  const tenants: string[] = []
  const solicitudes: string[] = []
  const usuarios: string[] = []

  const params = (id: string, extra: Record<string, unknown> = {}) => ({
    p_id: id,
    p_name: `Negocio ${id}`,
    p_slug: id,
    p_color: '#1E3A5F',
    p_plan: 'growth',
    p_trial: true,
    p_ai_budget: 25,
    ...extra,
  })

  async function crearSolicitud(slug: string, status = 'processing'): Promise<string> {
    const { data, error } = await admin.from('signup_requests').insert({
      email: email('solicitud'),
      business_name: `Negocio ${slug}`,
      slug,
      status,
      plan: 'growth',
      billing_cycle: 'month',
      token_hash: `${PREFIJO}-${slug}`,
      terms_accepted_at: new Date().toISOString(),
      expires_at: new Date(Date.now() + 86_400_000).toISOString(),
    }).select('id').single()
    expect(error?.message).toBeUndefined()
    solicitudes.push(data!.id)
    return data!.id
  }

  beforeAll(async () => {
    const { createFixtures } = await import('../rls/setup')
    await createFixtures()
  })

  afterAll(async () => {
    if (solicitudes.length) await admin.from('signup_requests').delete().in('id', solicitudes)
    if (tenants.length) {
      await admin.from('lead_tags').delete().in('tenant_id', tenants)
      await admin.from('user_profiles').delete().in('tenant_id', tenants)
      await admin.from('subscriptions').delete().in('tenant_id', tenants)
      await admin.from('tenants').delete().in('id', tenants)
    }
    for (const id of usuarios) await admin.auth.admin.deleteUser(id)
    const { cleanupFixtures } = await import('../rls/setup')
    await cleanupFixtures()
  })

  it('anon y authenticated no pueden leer ni insertar en signup_requests', async () => {
    const { USER_A_EMAIL, asUser } = await import('../rls/setup')
    const autenticado = await asUser(USER_A_EMAIL)
    const fila = {
      email: email('x'), business_name: 'x', slug: `${PREFIJO}-x`, plan: 'trial',
      token_hash: `${PREFIJO}-denegado-${SUFIJO}`, terms_accepted_at: new Date().toISOString(),
      expires_at: new Date().toISOString(),
    }
    for (const cliente of [anon, autenticado]) {
      const lectura = await cliente.from('signup_requests').select('id').limit(1)
      expect(lectura.error !== null || (lectura.data ?? []).length === 0).toBe(true)
      const insercion = await cliente.from('signup_requests').insert(fila)
      expect(insercion.error).not.toBeNull()
    }
  })

  it('provision_tenant en prueba crea tenant, suscripción trial a 14 días y etiquetas', async () => {
    const id = idTenant('trial')
    tenants.push(id)
    const { data, error } = await admin.rpc('provision_tenant', params(id))
    expect(error?.message).toBeUndefined()
    expect(data).toBe(id)

    const { data: t } = await admin.from('tenants')
      .select('slug, primary_color, ai_monthly_limit_usd, onboarding_dismissed_at').eq('id', id).single()
    expect(t?.slug).toBe(id)
    expect(Number(t?.ai_monthly_limit_usd)).toBe(25)
    expect(t?.onboarding_dismissed_at).toBeNull()

    const { data: s } = await admin.from('subscriptions')
      .select('plan, status, trial_ends_at').eq('tenant_id', id).single()
    expect(s?.plan).toBe('growth')
    expect(s?.status).toBe('trial')
    const dias = (new Date(s!.trial_ends_at!).getTime() - Date.now()) / 86_400_000
    expect(dias).toBeGreaterThan(13.9)
    expect(dias).toBeLessThan(14.1)

    const { count } = await admin.from('lead_tags')
      .select('id', { count: 'exact', head: true }).eq('tenant_id', id)
    expect(count ?? 0).toBeGreaterThanOrEqual(1)
  })

  it('sin prueba, la suscripción nace con el plan pedido y sin trial', async () => {
    const id = idTenant('pago')
    tenants.push(id)
    const { error } = await admin.rpc('provision_tenant', params(id, { p_plan: 'partner', p_trial: false, p_ai_budget: 75 }))
    expect(error?.message).toBeUndefined()
    const { data: s } = await admin.from('subscriptions')
      .select('plan, status, trial_ends_at').eq('tenant_id', id).single()
    expect(s?.plan).toBe('partner')
    expect(s?.status).toBe('active')
    expect(s?.trial_ends_at).toBeNull()
  })

  it('con owner y solicitud crea el perfil agent_owner y consume la solicitud', async () => {
    const id = idTenant('owner')
    tenants.push(id)
    const { data: u, error: errU } = await admin.auth.admin.createUser({
      email: email('owner'), email_confirm: true,
    })
    expect(errU?.message).toBeUndefined()
    usuarios.push(u.user!.id)
    const solicitud = await crearSolicitud(id)

    const { error } = await admin.rpc('provision_tenant', params(id, {
      p_owner_user_id: u.user!.id, p_signup_request_id: solicitud,
    }))
    expect(error?.message).toBeUndefined()

    const { data: perfil } = await admin.from('user_profiles')
      .select('tenant_id, role').eq('id', u.user!.id).single()
    expect(perfil).toEqual({ tenant_id: id, role: 'agent_owner' })

    const { data: sol } = await admin.from('signup_requests')
      .select('status, tenant_id, consumed_at').eq('id', solicitud).single()
    expect(sol?.status).toBe('consumed')
    expect(sol?.tenant_id).toBe(id)
    expect(sol?.consumed_at).not.toBeNull()

    // El usuario nuevo tiene perfil; un email inexistente no.
    const { data: tiene } = await admin.rpc('auth_email_has_profile', { p_email: email('owner').toUpperCase() })
    expect(tiene).toBe(true)
    const { data: userId } = await admin.rpc('auth_user_id_by_email', { p_email: email('owner').toUpperCase() })
    expect(userId).toBe(u.user!.id)
  })

  it.each(['pending', 'failed', 'consumed'])(
    'una solicitud %s no se puede consumir: error y sin tenant', async estado => {
      const id = idTenant(`estado-${estado}`)
      tenants.push(id)
      const solicitud = await crearSolicitud(id, estado)
      const { error } = await admin.rpc('provision_tenant', params(id, { p_signup_request_id: solicitud }))
      expect(error?.message).toContain('signup_request_not_processing')
      expect(error?.code).toBe('P0001')

      expect((await admin.from('tenants').select('id').eq('id', id)).data).toEqual([])
      const { data: sol } = await admin.from('signup_requests')
        .select('status, tenant_id, consumed_at').eq('id', solicitud).single()
      expect(sol).toEqual({ status: estado, tenant_id: null, consumed_at: null })
    },
  )

  it('una solicitud inexistente falla y no crea el tenant', async () => {
    const id = idTenant('sin-solicitud')
    tenants.push(id)
    const { error } = await admin.rpc('provision_tenant', params(id, { p_signup_request_id: crypto.randomUUID() }))
    expect(error?.message).toContain('signup_request_not_processing')
    expect((await admin.from('tenants').select('id').eq('id', id)).data).toEqual([])
  })

  it('si el alta falla después de reclamar, la solicitud vuelve a processing', async () => {
    const id = idTenant('reclamo')
    tenants.push(id)
    expect((await admin.rpc('provision_tenant', params(id))).error?.message).toBeUndefined()

    const solicitud = await crearSolicitud(idTenant('reclamo2'))
    const { error } = await admin.rpc('provision_tenant', params(id, { p_signup_request_id: solicitud }))
    expect(error?.message).toContain('slug_taken')
    const { data: sol } = await admin.from('signup_requests')
      .select('status, tenant_id, consumed_at').eq('id', solicitud).single()
    expect(sol).toEqual({ status: 'processing', tenant_id: null, consumed_at: null })
  })

  it('cerrar la solicitud como fallida y dar el alta a la vez: sólo gana una', async () => {
    for (let i = 0; i < 5; i++) {
      const id = idTenant(`carrera${i}`)
      tenants.push(id)
      const solicitud = await crearSolicitud(id)
      const [alta, cierre] = await Promise.all([
        admin.rpc('provision_tenant', params(id, { p_signup_request_id: solicitud })),
        admin.from('signup_requests').update({ status: 'failed' })
          .eq('id', solicitud).eq('status', 'processing').select('id').maybeSingle(),
      ])
      expect(cierre.error).toBeNull()
      const { data: t } = await admin.from('tenants').select('id').eq('id', id)
      if (cierre.data) {
        expect(alta.error?.message).toContain('signup_request_not_processing')
        expect(t).toEqual([])
      } else {
        expect(alta.error).toBeNull()
        expect(t).toEqual([{ id }])
      }
    }
  })

  it('slug duplicado falla con slug_taken y no deja tenant parcial', async () => {
    const id = idTenant('dup')
    tenants.push(id)
    expect((await admin.rpc('provision_tenant', params(id))).error?.message).toBeUndefined()

    const otro = idTenant('dup2')
    tenants.push(otro)
    const { error } = await admin.rpc('provision_tenant', params(otro, { p_slug: id }))
    expect(error?.message).toContain('slug_taken')

    const { data } = await admin.from('tenants').select('id').eq('id', otro)
    expect(data).toEqual([])
    const { data: subs } = await admin.from('subscriptions').select('id').eq('tenant_id', otro)
    expect(subs).toEqual([])
  })

  it('auth_email_has_profile distingue perfil, sin perfil e inexistente', async () => {
    const { USER_A_EMAIL, userAId } = await (async () => {
      const m = await import('../rls/setup')
      return { USER_A_EMAIL: m.USER_A_EMAIL, userAId: (await m.createFixtures()).userAId }
    })()
    expect((await admin.rpc('auth_email_has_profile', { p_email: USER_A_EMAIL })).data).toBe(true)
    expect((await admin.rpc('auth_user_id_by_email', { p_email: USER_A_EMAIL })).data).toBe(userAId)

    const { data: u } = await admin.auth.admin.createUser({ email: email('sinperfil'), email_confirm: true })
    usuarios.push(u.user!.id)
    expect((await admin.rpc('auth_email_has_profile', { p_email: email('sinperfil') })).data).toBe(false)
    expect((await admin.rpc('auth_user_id_by_email', { p_email: email('sinperfil') })).data).toBe(u.user!.id)

    const inexistente = email('no-existe')
    expect((await admin.rpc('auth_email_has_profile', { p_email: inexistente })).data).toBe(false)
    expect((await admin.rpc('auth_user_id_by_email', { p_email: inexistente })).data).toBeNull()
  })

  it('anon no puede ejecutar las funciones de registro', async () => {
    const r = await anon.rpc('provision_tenant', params(idTenant('anon')))
    expect(r.error).not.toBeNull()
    expect((await anon.rpc('auth_email_has_profile', { p_email: 'a@b.com' })).error).not.toBeNull()
    expect((await anon.rpc('auth_user_id_by_email', { p_email: 'a@b.com' })).error).not.toBeNull()
  })

  it('los tenants anteriores a la migración quedan con el onboarding descartado', async () => {
    const { data } = await admin.from('tenants')
      .select('id, onboarding_dismissed_at').lt('created_at', '2026-12-02T00:00:00Z')
    expect((data ?? []).length).toBeGreaterThan(0)
    expect((data ?? []).filter(t => t.onboarding_dismissed_at === null)).toEqual([])
  })
})
