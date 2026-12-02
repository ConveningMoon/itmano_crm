'use client'

import { useState, useTransition } from 'react'
import Link from 'next/link'
import { useSearchParams } from 'next/navigation'
import { Check, ChevronRight } from 'lucide-react'
import { LinkPendingSpinner } from '@/components/ui/loading-indicator'
import { dismissError } from '@/lib/onboarding/dismiss'
import type { OnboardingStep } from '@/lib/onboarding/steps'
import { dismissOnboarding } from './onboarding-actions'

/**
 * El saludo sale de ?bienvenida=1 leído en el cliente: la tarjeta vive en el
 * layout (ver allí por qué), que no recibe searchParams.
 */
export function OnboardingCard({ steps }: { steps: OnboardingStep[] }) {
  const bienvenida = useSearchParams().get('bienvenida') === '1'
  const [pending, startTransition] = useTransition()
  const [error, setError] = useState<string | null>(null)

  function dismiss() {
    if (pending) return
    setError(null)
    startTransition(async () => {
      // Al guardar, la acción revalida /dashboard y la tarjeta deja de llegar
      // del servidor: no hay estado local que la oculte.
      setError(await dismissError(dismissOnboarding))
    })
  }

  return <OnboardingCardView steps={steps} bienvenida={bienvenida} pending={pending} error={error} onDismiss={dismiss} />
}

/** Lo que se pinta, sin estado: la parte que se prueba con render. */
export function OnboardingCardView({ steps, bienvenida, pending, error, onDismiss }: {
  steps:      OnboardingStep[]
  bienvenida: boolean
  pending:    boolean
  error:      string | null
  onDismiss:  () => void
}) {
  const done = steps.filter(s => s.done).length

  return (
    <section className="onb-card" aria-labelledby="onb-title">
      <div className="onb-head">
        <div className="onb-heading">
          <h2 id="onb-title" className="onb-title">Configura tu cuenta</h2>
          <p className="onb-sub">
            {bienvenida
              ? 'Bienvenido a ITMANO, empieza por aquí.'
              : 'Cada paso se marca solo cuando lo completas.'}
          </p>
        </div>
        <button
          type="button"
          className="btn btn-ghost btn-sm"
          disabled={pending}
          aria-describedby="onb-title"
          onClick={onDismiss}
        >
          {pending ? 'Ocultando…' : 'Ocultar'}
        </button>
        <span role="status" className="sr-only">{pending ? 'Ocultando la tarjeta…' : ''}</span>
      </div>

      {error && <p role="alert" className="onb-error">{error}</p>}

      <div className="onb-progress">
        <span className="onb-progress-label">{`${done} de ${steps.length} listos`}</span>
        <span className="onb-track" aria-hidden><i style={{ width: `${Math.round((done / steps.length) * 100)}%` }} /></span>
      </div>

      {/* role: sin viñetas, Safari deja de anunciarla como lista. */}
      <ol className="onb-list" role="list">
        {steps.map(s => (
          <li key={s.id}>
            <Link href={s.href} className="onb-step" data-done={s.done || undefined}>
              <span className="onb-mark" aria-hidden>{s.done && <Check size={13} strokeWidth={3} />}</span>
              <span className="onb-main">
                <span className="onb-step-title">
                  {s.title}
                  <span className="sr-only">{s.done ? ' (Hecho)' : ' (Pendiente)'}</span>
                  {s.pendingLabel && <span className="pill" data-tone="gold">{s.pendingLabel}</span>}
                </span>
                <span className="onb-step-desc">{s.description}</span>
              </span>
              <LinkPendingSpinner />
              <ChevronRight size={15} className="onb-chevron" aria-hidden />
            </Link>
          </li>
        ))}
      </ol>
    </section>
  )
}
