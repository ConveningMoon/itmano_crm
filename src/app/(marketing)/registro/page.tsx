import { Suspense } from 'react'
import type { Metadata } from 'next'
import { Backdrop } from '@/components/marketing/backdrop'
import { Skeleton } from '@/components/ui/skeleton'
import { TRIAL } from '@/lib/plans'
import { SignupForm } from './signup-form'

export const metadata: Metadata = {
  title: 'Crea tu cuenta — ITMANO',
  description: `Prueba ITMANO ${TRIAL.days} días sin tarjeta, o empieza con el plan que necesita tu equipo.`,
}

// Shell estático: `?plan=` y `?ciclo=` los lee el formulario en el navegador
// (useSearchParams), así que sólo él queda fuera del prerender.
export default function RegistroPage() {
  return (
    <section style={{ position: 'relative' }}>
      <Backdrop intensity={0.6} />
      <div
        className="mk-container"
        style={{ position: 'relative', maxWidth: '640px', paddingTop: '136px', paddingBottom: '96px' }}
      >
        <h1 className="mk-h2" style={{ marginBottom: '12px' }}>Crea tu cuenta</h1>
        <p className="mk-body" style={{ marginBottom: '32px' }}>
          Prueba {TRIAL.days} días sin tarjeta, o elige un plan. Te enviamos un correo para
          confirmar tu dirección y la cuenta queda lista.
        </p>
        <Suspense fallback={<SignupFormSkeleton />}>
          <SignupForm />
        </Suspense>
      </div>
    </section>
  )
}

function SignupFormSkeleton() {
  return (
    <div className="mk-card" aria-hidden style={{ display: 'flex', flexDirection: 'column', gap: '22px' }}>
      {[0, 1, 2].map(i => (
        <div key={i}>
          <Skeleton w="120px" h={12} style={{ marginBottom: '8px' }} />
          <Skeleton w="100%" h={44} />
        </div>
      ))}
      <div style={{ display: 'grid', gap: '10px' }}>
        {[0, 1, 2, 3].map(i => <Skeleton key={i} w="100%" h={62} r={10} />)}
      </div>
      <Skeleton w="70%" h={18} />
      <Skeleton w="100%" h={46} />
    </div>
  )
}
