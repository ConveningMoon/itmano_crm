import { beforeEach, describe, expect, it, vi } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'

let params = new URLSearchParams()
vi.mock('next/navigation', async orig => ({
  ...(await orig<typeof import('next/navigation')>()),
  useSearchParams: () => params,
}))
vi.mock('@/app/(dashboard)/dashboard/onboarding-actions', () => ({ dismissOnboarding: vi.fn() }))

import { OnboardingCard, OnboardingCardView } from '@/app/(dashboard)/dashboard/onboarding-card'
import { onboardingSteps, type OnboardingData } from '@/lib/onboarding/steps'

const DATA: OnboardingData = {
  dismissed: false, plan: 'growth', isTrial: true,
  hasLogo: true, hasAreas: true, hasPostalAddress: false,
  activeAgents: 1, ownerTelegram: false, webChannels: 1, webSubmissions: 0,
  leads: 0, missingSequences: 2,
}
const steps = onboardingSteps(DATA)

const view = (over: Partial<Parameters<typeof OnboardingCardView>[0]> = {}) =>
  renderToStaticMarkup(
    <OnboardingCardView steps={steps} bienvenida={false} pending={false} error={null} onDismiss={() => {}} {...over} />,
  )
const button = (html: string) => html.match(/<button[^>]*>.*?<\/button>/)?.[0] ?? ''

beforeEach(() => { params = new URLSearchParams() })

describe('OnboardingCardView', () => {
  it('título, progreso y los siete pasos con su enlace', () => {
    const html = view()
    expect(html).toContain('Configura tu cuenta')
    expect(html).toContain('2 de 7 listos')
    expect(html.match(/<li/g)).toHaveLength(7)
    for (const s of steps) {
      expect(html).toContain(s.title)
      expect(html).toContain(`href="${s.href}"`)
    }
  })

  it('el estado de cada paso también está en texto, no sólo en el icono', () => {
    const items = view().match(/<li.*?<\/li>/g)!
    expect(items.filter(i => i.includes('Hecho'))).toHaveLength(2)
    expect(items.filter(i => i.includes('Pendiente'))).toHaveLength(5)
  })

  it('muestra los avisos de los pasos a medias', () => {
    const html = view()
    expect(html).toContain('Falta tu dirección postal')
    expect(html).toContain('Esperando el primer envío')
  })

  it('con bienvenida saluda; sin ella, no', () => {
    expect(view({ bienvenida: true })).toContain('Bienvenido a ITMANO, empieza por aquí')
    expect(view()).not.toContain('Bienvenido a ITMANO')
  })

  it('Ocultar se deshabilita mientras la acción está pendiente', () => {
    expect(button(view())).not.toContain('disabled')
    expect(button(view())).toContain('Ocultar')
    const pending = button(view({ pending: true }))
    expect(pending).toContain('disabled')
    expect(pending).toContain('Ocultando…')
  })

  it('Ocultar dice qué oculta y el estado pendiente se anuncia', () => {
    expect(button(view())).toContain('aria-describedby="onb-title"')
    expect(view()).toMatch(/<span role="status"[^>]*><\/span>/)
    expect(view({ pending: true })).toMatch(/<span role="status"[^>]*>Ocultando la tarjeta…<\/span>/)
  })

  it('la lista se anuncia como lista aunque el CSS quite las viñetas', () => {
    expect(view()).toContain('role="list"')
  })

  it('un error al ocultar se ve y se anuncia', () => {
    const html = view({ error: 'No se pudo ocultar.' })
    expect(html).toContain('role="alert"')
    expect(html).toContain('No se pudo ocultar.')
  })
})

describe('OnboardingCard', () => {
  it('saluda sólo con ?bienvenida=1', () => {
    expect(renderToStaticMarkup(<OnboardingCard steps={steps} />)).not.toContain('Bienvenido')
    params = new URLSearchParams('bienvenida=1')
    expect(renderToStaticMarkup(<OnboardingCard steps={steps} />)).toContain('Bienvenido a ITMANO, empieza por aquí')
    params = new URLSearchParams('bienvenida=otra')
    expect(renderToStaticMarkup(<OnboardingCard steps={steps} />)).not.toContain('Bienvenido')
  })
})
