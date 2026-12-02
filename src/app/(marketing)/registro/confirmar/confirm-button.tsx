'use client'

import { useState, useTransition } from 'react'
import Link from 'next/link'
import { unstable_rethrow } from 'next/navigation'
import type { ConfirmError } from '@/lib/signup/confirm'
import { confirmSignup } from './actions'

const LOGIN = { href: '/login', label: 'Iniciar sesión' }
const REGISTER = { href: '/registro', label: 'Volver a registrarme' }

type Problem = { text: string; links: { href: string; label: string }[] }

// Sin `links`: la solicitud no se llegó a usar y el botón sigue sirviendo.
const MESSAGES: Record<ConfirmError, Problem> = {
  used_or_expired: {
    text: 'Este enlace ya se usó o caducó. Si ya creaste tu cuenta, inicia sesión; si no, regístrate de nuevo.',
    links: [REGISTER, LOGIN],
  },
  account_exists: { text: 'Ya existe una cuenta con este correo, inicia sesión.', links: [LOGIN] },
  slug_taken:     { text: 'Esa dirección ya la tomó otra cuenta; regístrate de nuevo con otra.', links: [REGISTER] },
  unknown:        { text: 'No pudimos crear tu cuenta. Regístrate de nuevo en unos minutos.', links: [REGISTER] },
  retry:          { text: 'No pudimos crear tu cuenta ahora. Espera un momento e inténtalo de nuevo.', links: [] },
}

// El action puede no llegar a responder: sin red, o con el script de BotID
// bloqueado por una extensión del navegador. No se sabe si el servidor lo
// recibió: si lo hizo, el segundo intento dice que el enlace ya se usó.
const NO_RESPONSE = 'No pudimos conectar. Revisa tu conexión, desactiva los bloqueadores en esta página e inténtalo de nuevo.'

export function ConfirmButton({ token }: { token: string }) {
  const [pending, startTransition] = useTransition()
  const [problem, setProblem] = useState<Problem | null>(null)

  function handleClick() {
    if (pending) return
    setProblem(null)
    startTransition(async () => {
      try {
        const { error } = await confirmSignup(token)
        setProblem(MESSAGES[error])
      } catch (e) {
        // Con éxito el action redirige, y el redirect llega como excepción.
        unstable_rethrow(e)
        setProblem({ text: NO_RESPONSE, links: [] })
      }
    })
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-start', gap: '16px' }}>
      {problem && (
        <p role="alert" style={{ fontSize: '14px', lineHeight: 1.5, color: 'var(--accent-coral)' }}>{problem.text}</p>
      )}
      {problem && problem.links.length > 0 ? (
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '12px' }}>
          {problem.links.map((link, i) => (
            <Link key={link.href} href={link.href} className={i === 0 ? 'mk-btn-gold btn-cta' : 'mk-btn-ghost'}>
              {link.label}
            </Link>
          ))}
        </div>
      ) : (
        <button
          type="button" className="mk-btn-gold btn-cta" onClick={handleClick} disabled={pending}
          style={pending ? { opacity: 0.7, cursor: 'wait' } : undefined}
        >
          {pending && <span className="loading-spinner" aria-hidden="true" />}
          {pending ? 'Creando tu cuenta…' : 'Crear mi cuenta'}
        </button>
      )}
    </div>
  )
}
