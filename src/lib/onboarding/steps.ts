import type { SubscriptionPlan } from '@/lib/subscriptions'

// Pasos de "Configura tu cuenta" (spec fase 8, §7). Puro: los pasos se derivan
// de los datos del tenant en cada carga, no hay tabla de pasos que sincronizar.

export interface OnboardingData {
  dismissed:        boolean
  plan:             SubscriptionPlan
  isTrial:          boolean
  hasLogo:          boolean
  hasAreas:         boolean
  hasPostalAddress: boolean
  activeAgents:     number
  ownerTelegram:    boolean
  /** Fuentes de la web (formulario, descarga o evento) sin archivar. */
  webChannels:      number
  webSubmissions:   number
  leads:            number
  /** Versiones por completar de los correos obligatorios (tagMatrix().missing). */
  missingSequences: number
}

export interface OnboardingStep {
  id:            'marca' | 'negocio' | 'equipo' | 'telegram' | 'web' | 'leads' | 'correos'
  title:         string
  description:   string
  href:          string
  done:          boolean
  /** Qué falta cuando el paso está a medias. */
  pendingLabel?: string
}

/** Cuántos pasos hay: lo usa el esqueleto para ocupar lo mismo que la tarjeta. */
export const ONBOARDING_STEP_COUNT = 7

export function onboardingSteps(d: OnboardingData): OnboardingStep[] {
  const isTeam = d.plan === 'partner' && !d.isTrial

  return [
    {
      id: 'marca',
      title: 'Tu marca',
      description: 'Sube el logo de tu negocio.',
      href: '/settings?tab=perfil',
      done: d.hasLogo,
    },
    {
      id: 'negocio',
      title: 'Tu negocio',
      description: 'Indica tus zonas principales y tu dirección postal, obligatoria para enviar correos grupales.',
      href: '/settings?tab=negocio',
      done: d.hasAreas && d.hasPostalAddress,
      pendingLabel:
        d.hasAreas && !d.hasPostalAddress ? 'Falta tu dirección postal'
        : d.hasPostalAddress && !d.hasAreas ? 'Faltan tus zonas principales'
        : undefined,
    },
    {
      id: 'equipo',
      title: isTeam ? 'Tu equipo' : 'Tu ficha de agente',
      description: isTeam
        ? 'Agrega a tus agentes y dales acceso al CRM con su correo.'
        : 'Crea tu ficha de agente para asignarte los leads.',
      href: '/settings?tab=agentes',
      done: d.activeAgents > 0,
    },
    {
      id: 'telegram',
      title: 'Avisos en Telegram',
      description: 'Conecta tu Telegram y recibe ahí los avisos de tus leads.',
      href: '/settings?tab=telegram',
      done: d.ownerTelegram,
    },
    {
      id: 'web',
      title: 'Tu web',
      description: 'Crea una fuente para recibir en el CRM los formularios de tu web.',
      href: '/sources',
      done: d.webChannels > 0 && d.webSubmissions > 0,
      pendingLabel: d.webChannels > 0 && d.webSubmissions === 0 ? 'Esperando el primer envío' : undefined,
    },
    {
      id: 'leads',
      title: 'Tus leads',
      description: 'Registra tu primer lead o importa los que ya tienes.',
      href: '/leads/new',
      done: d.leads > 0,
    },
    {
      id: 'correos',
      title: 'Correos obligatorios',
      description: 'Escribe los correos que se envían al etiquetar a un lead.',
      href: '/emails',
      done: d.missingSequences === 0,
      pendingLabel: d.missingSequences > 0 ? `${d.missingSequences} por completar` : undefined,
    },
  ]
}

export function shouldShowOnboarding(d: OnboardingData, steps: OnboardingStep[]): boolean {
  return !d.dismissed && steps.some(s => !s.done)
}
