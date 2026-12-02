import { describe, expect, it } from 'vitest'
import { onboardingSteps, shouldShowOnboarding, type OnboardingData } from '@/lib/onboarding/steps'
import { resolveSettingsTab } from '@/lib/settings/nav'

const EMPTY: OnboardingData = {
  dismissed: false, plan: 'growth', isTrial: true,
  hasLogo: false, hasAreas: false, hasPostalAddress: false,
  activeAgents: 0, ownerTelegram: false, webChannels: 0, webSubmissions: 0,
  leads: 0, missingSequences: 3,
}

const FULL: OnboardingData = {
  dismissed: false, plan: 'growth', isTrial: false,
  hasLogo: true, hasAreas: true, hasPostalAddress: true,
  activeAgents: 1, ownerTelegram: true, webChannels: 1, webSubmissions: 1,
  leads: 1, missingSequences: 0,
}

const step = (over: Partial<OnboardingData>, id: string, base = EMPTY) =>
  onboardingSteps({ ...base, ...over }).find(s => s.id === id)!

describe('onboardingSteps', () => {
  it('cuenta vacía: los 7 pasos en orden, ninguno hecho', () => {
    const steps = onboardingSteps(EMPTY)
    expect(steps.map(s => s.id)).toEqual(['marca', 'negocio', 'equipo', 'telegram', 'web', 'leads', 'correos'])
    expect(steps.every(s => !s.done)).toBe(true)
  })

  it('todo hecho: los 7 pasos hechos y sin avisos de pendiente', () => {
    const steps = onboardingSteps(FULL)
    expect(steps.every(s => s.done)).toBe(true)
    expect(steps.every(s => s.pendingLabel === undefined)).toBe(true)
  })

  it.each([
    ['marca',    { hasLogo: true }],
    ['negocio',  { hasAreas: true, hasPostalAddress: true }],
    ['equipo',   { activeAgents: 1 }],
    ['telegram', { ownerTelegram: true }],
    ['web',      { webChannels: 1, webSubmissions: 1 }],
    ['leads',    { leads: 1 }],
    ['correos',  { missingSequences: 0 }],
  ] as const)('%s se marca con su propio dato y sólo con él', (id, over) => {
    const done = onboardingSteps({ ...EMPTY, ...over }).filter(s => s.done).map(s => s.id)
    expect(done).toEqual([id])
  })

  it('negocio pide zonas Y dirección postal, y dice cuál falta', () => {
    expect(step({ hasAreas: true }, 'negocio')).toMatchObject({ done: false, pendingLabel: 'Falta tu dirección postal' })
    expect(step({ hasPostalAddress: true }, 'negocio')).toMatchObject({ done: false, pendingLabel: 'Faltan tus zonas principales' })
    expect(step({}, 'negocio').pendingLabel).toBeUndefined()
  })

  it('equipo: "Tu equipo" en Partner, "Tu ficha de agente" en el resto y en la prueba', () => {
    expect(step({ plan: 'partner', isTrial: false }, 'equipo').title).toBe('Tu equipo')
    expect(step({ plan: 'esencial', isTrial: false }, 'equipo').title).toBe('Tu ficha de agente')
    expect(step({ plan: 'growth', isTrial: false }, 'equipo').title).toBe('Tu ficha de agente')
    expect(step({ plan: 'growth', isTrial: true }, 'equipo').title).toBe('Tu ficha de agente')
  })

  it('en Partner el paso se marca con un solo agente, igual que en los demás', () => {
    expect(step({ plan: 'partner', isTrial: false, activeAgents: 1 }, 'equipo').done).toBe(true)
  })

  it('web: con fuente y sin envíos espera el primer envío; sin fuente no hay aviso', () => {
    expect(step({ webChannels: 1 }, 'web')).toMatchObject({ done: false, pendingLabel: 'Esperando el primer envío' })
    expect(step({}, 'web')).toMatchObject({ done: false, pendingLabel: undefined })
  })

  it('correos dice cuántas versiones faltan', () => {
    expect(step({ missingSequences: 3 }, 'correos').pendingLabel).toBe('3 por completar')
  })

  it('cada paso enlaza a donde se hace', () => {
    expect(Object.fromEntries(onboardingSteps(EMPTY).map(s => [s.id, s.href]))).toEqual({
      marca:    '/settings?tab=perfil',
      negocio:  '/settings?tab=negocio',
      equipo:   '/settings?tab=agentes',
      telegram: '/settings?tab=telegram',
      web:      '/sources',
      leads:    '/leads/new',
      correos:  '/emails',
    })
  })

  it('las pestañas de Configuración que enlaza existen para el owner', () => {
    for (const s of onboardingSteps(EMPTY)) {
      const tab = new URL(s.href, 'https://example.com').searchParams.get('tab')
      if (tab) expect(resolveSettingsTab(tab, 'agent_owner')).toBe(tab)
    }
  })
})

describe('shouldShowOnboarding', () => {
  it('se muestra mientras quede un paso', () => {
    expect(shouldShowOnboarding(EMPTY, onboardingSteps(EMPTY))).toBe(true)
    const casi = { ...FULL, leads: 0 }
    expect(shouldShowOnboarding(casi, onboardingSteps(casi))).toBe(true)
  })

  it('no con todo hecho', () => {
    expect(shouldShowOnboarding(FULL, onboardingSteps(FULL))).toBe(false)
  })

  it('no si el owner la ocultó', () => {
    const d = { ...EMPTY, dismissed: true }
    expect(shouldShowOnboarding(d, onboardingSteps(d))).toBe(false)
  })
})
