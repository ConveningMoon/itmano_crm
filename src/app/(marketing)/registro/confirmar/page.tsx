import { Suspense } from 'react'
import type { Metadata } from 'next'
import Link from 'next/link'
import { Backdrop } from '@/components/marketing/backdrop'
import { Skeleton } from '@/components/ui/skeleton'
import { getPendingSignup } from '@/lib/signup/confirm'
import { createAdminClient } from '@/lib/supabase/admin'
import { ConfirmButton } from './confirm-button'

// La URL lleva el token: fuera de buscadores y del Referer, que sólo lleva el
// origen. No es no-referrer porque la política sigue en el documento al pasar por
// navegación de cliente a /pago o al dashboard.
export const metadata: Metadata = {
  title: 'Confirma tu cuenta — ITMANO',
  robots: { index: false, follow: false },
  referrer: 'strict-origin',
}

type SearchParams = Promise<{ [key: string]: string | string[] | undefined }>

// Shell estático; la solicitud se lee detrás de <Suspense>. Abrir el enlace no
// la modifica: los escáneres de correo lo siguen antes que la persona.
export default function ConfirmarRegistroPage({ searchParams }: { searchParams: SearchParams }) {
  return (
    <section style={{ position: 'relative' }}>
      <Backdrop intensity={0.6} />
      <div
        className="mk-container"
        style={{ position: 'relative', maxWidth: '640px', paddingTop: '136px', paddingBottom: '96px' }}
      >
        <h1 className="mk-h2" style={{ marginBottom: '32px' }}>Confirma tu cuenta</h1>
        <div className="mk-card" style={{ display: 'flex', flexDirection: 'column', gap: '20px', padding: '32px' }}>
          <Suspense fallback={<ConfirmSkeleton />}>
            <ConfirmContent searchParams={searchParams} />
          </Suspense>
        </div>
      </div>
    </section>
  )
}

async function ConfirmContent({ searchParams }: { searchParams: SearchParams }) {
  const { token } = await searchParams
  if (typeof token !== 'string') return <InvalidLink />

  let signup: Awaited<ReturnType<typeof getPendingSignup>>
  try {
    signup = await getPendingSignup(createAdminClient(), token)
  } catch (e) {
    console.error(JSON.stringify({ service: 'signup', error: 'read_pending_failed', detail: e instanceof Error ? e.message : 'unknown' }))
    return <p className="mk-body">No pudimos comprobar tu enlace. Recarga la página en unos minutos.</p>
  }
  if (!signup) return <InvalidLink />

  return (
    <>
      <p className="mk-body" style={{ overflowWrap: 'anywhere' }}>
        Vas a crear la cuenta de <strong style={{ color: 'var(--text-primary)' }}>{signup.businessName}</strong> con{' '}
        <strong style={{ color: 'var(--text-primary)' }}>{signup.email}</strong>
      </p>
      <ConfirmButton token={token} />
    </>
  )
}

function InvalidLink() {
  return (
    <>
      <p className="mk-body">
        Este enlace ya se usó o caducó. Si ya creaste tu cuenta,{' '}
        <Link href="/login" style={{ color: 'var(--text-primary)' }}>inicia sesión</Link>.
      </p>
      <div>
        <Link href="/registro" className="mk-btn-gold btn-cta">Volver a registrarme</Link>
      </div>
    </>
  )
}

function ConfirmSkeleton() {
  return (
    <div role="status" aria-label="Comprobando tu enlace" style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
      <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
        <Skeleton w="100%" h={15} />
        <Skeleton w="55%" h={15} />
      </div>
      <Skeleton w="170px" h={46} r={8} />
    </div>
  )
}
