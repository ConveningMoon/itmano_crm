'use client'

import { useRef, useState, useTransition } from 'react'
import Link from 'next/link'
import { useSearchParams } from 'next/navigation'
import { PLAN_ORDER, PLANS, TRIAL } from '@/lib/plans'
import { BILLING_CYCLE_LABELS, type BillingCycle } from '@/lib/subscriptions'
import { slugify, SLUG_MAX, SLUG_MIN } from '@/lib/tenants/slug'
import { signupPreset, type SignupPlan } from '@/lib/signup/preset'
import type { SignupInput, SignupResult } from '@/lib/signup/request'
import { requestSignup } from './actions'

type FieldErrors = NonNullable<Extract<SignupResult, { ok: false }>['fieldErrors']>

// El action puede no llegar a responder: sin red, o con el script de BotID
// bloqueado por una extensión del navegador.
const NO_RESPONSE = 'No pudimos enviar tu registro. Revisa tu conexión, desactiva los bloqueadores en esta página e inténtalo de nuevo.'

// El orden en que se enfoca el primer campo con error.
const FIELD_IDS: [keyof SignupInput, string][] = [
  ['businessName', 'su-business'],
  ['email', 'su-email'],
  ['slug', 'su-slug'],
  ['plan', 'su-plan-trial'],
  ['cycle', 'su-cycle-month'],
  ['acceptTerms', 'su-terms'],
]

export function SignupForm() {
  const params = useSearchParams()
  const preset = signupPreset(params.get('plan'), params.get('ciclo'))

  const [businessName, setBusinessName] = useState('')
  const [email, setEmail] = useState('')
  const [slug, setSlug] = useState('')
  const [slugTouched, setSlugTouched] = useState(false)
  const [plan, setPlan] = useState<SignupPlan>(preset.plan)
  const [cycle, setCycle] = useState<BillingCycle>(preset.cycle)
  const [acceptTerms, setAcceptTerms] = useState(false)

  const [errors, setErrors] = useState<FieldErrors>({})
  const [formError, setFormError] = useState<string | null>(null)
  const [sentTo, setSentTo] = useState<string | null>(null)
  const [pending, startTransition] = useTransition()
  const formRef = useRef<HTMLFormElement>(null)

  const effectiveSlug = slugTouched ? slug : slugify(businessName)

  function clearError(field: keyof SignupInput) {
    setErrors(prev => (prev[field] ? { ...prev, [field]: undefined } : prev))
  }

  function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (pending) return
    setFormError(null)
    setErrors({})

    startTransition(async () => {
      let result: SignupResult
      try {
        result = await requestSignup({
          businessName,
          email,
          slug: effectiveSlug,
          plan,
          cycle: plan === 'trial' ? null : cycle,
          // El servidor rechaza cualquier cosa que no sea true.
          acceptTerms: acceptTerms as true,
        })
      } catch {
        setFormError(NO_RESPONSE)
        return
      }
      if (result.ok) {
        setSentTo(result.email)
        return
      }
      const fieldErrors = result.fieldErrors ?? {}
      setErrors(fieldErrors)
      setFormError(result.error ?? null)
      const first = FIELD_IDS.find(([field]) => fieldErrors[field])
      if (first) formRef.current?.querySelector<HTMLElement>(`#${first[1]}`)?.focus()
    })
  }

  if (sentTo) {
    return (
      <div className="mk-card" role="status" style={{ display: 'flex', flexDirection: 'column', gap: '12px', padding: '32px' }}>
        <h2 className="mk-h3">Revisa tu correo</h2>
        <p className="mk-body" style={{ color: 'var(--text-primary)', overflowWrap: 'anywhere' }}>
          Te enviamos un correo a {sentTo}. Ábrelo para crear tu cuenta.
        </p>
        <p className="mk-body">¿No llegó? Revisa spam o vuelve a intentarlo en unos minutos.</p>
        <div>
          <button type="button" className="mk-btn-ghost" onClick={() => setSentTo(null)}>
            Volver al formulario
          </button>
        </div>
      </div>
    )
  }

  return (
    <form
      ref={formRef}
      className="mk-card"
      onSubmit={handleSubmit}
      style={{ display: 'flex', flexDirection: 'column', gap: '22px' }}
    >
      <div>
        <label className="mk-label" htmlFor="su-business">Nombre del negocio</label>
        <input
          id="su-business" className="mk-input" required minLength={2} maxLength={80} autoComplete="organization"
          value={businessName}
          onChange={e => { setBusinessName(e.target.value); clearError('businessName'); if (!slugTouched) clearError('slug') }}
          aria-invalid={!!errors.businessName} aria-describedby={errors.businessName ? 'su-business-error' : undefined}
        />
        <FieldError id="su-business-error" message={errors.businessName} />
      </div>

      <div>
        <label className="mk-label" htmlFor="su-email">Email</label>
        <input
          id="su-email" type="email" className="mk-input" required maxLength={254} autoComplete="email"
          value={email}
          onChange={e => { setEmail(e.target.value); clearError('email') }}
          aria-invalid={!!errors.email} aria-describedby={errors.email ? 'su-email-error' : undefined}
        />
        <FieldError id="su-email-error" message={errors.email} />
      </div>

      <div>
        <label className="mk-label" htmlFor="su-slug">Dirección</label>
        <input
          id="su-slug" className="mk-input" required minLength={SLUG_MIN} maxLength={SLUG_MAX}
          autoComplete="off" autoCapitalize="none" spellCheck={false}
          value={effectiveSlug}
          onChange={e => {
            const next = e.target.value.toLowerCase().replace(/\s+/g, '-')
            setSlug(next)
            // Vaciarla vuelve a sugerirla desde el nombre.
            setSlugTouched(next !== '')
            clearError('slug')
          }}
          aria-invalid={!!errors.slug}
          aria-describedby={errors.slug ? 'su-slug-preview su-slug-error' : 'su-slug-preview'}
        />
        <p id="su-slug-preview" style={{ marginTop: '6px', fontSize: '13px', color: 'var(--text-secondary)', overflowWrap: 'anywhere' }}>
          lm.itmano.com/{effectiveSlug || 'tu-negocio'}
        </p>
        <FieldError id="su-slug-error" message={errors.slug} />
      </div>

      <fieldset style={{ border: 'none', padding: 0, margin: 0, minWidth: 0 }}>
        <legend className="mk-label" style={{ padding: 0 }}>Plan</legend>
        <div style={{ display: 'grid', gap: '10px' }}>
          <Choice
            id="su-plan-trial" name="plan" checked={plan === 'trial'}
            onSelect={() => { setPlan('trial'); clearError('plan'); clearError('cycle') }}
            label={`Prueba ${TRIAL.days} días`} detail="Sin tarjeta"
          />
          {PLAN_ORDER.map(key => (
            <Choice
              key={key} id={`su-plan-${key}`} name="plan" checked={plan === key}
              onSelect={() => { setPlan(key); clearError('plan') }}
              label={PLANS[key].label}
              detail={cycle === 'year' ? PLANS[key].inversionAnual : PLANS[key].inversion}
            />
          ))}
        </div>
        <FieldError id="su-plan-error" message={errors.plan} />
      </fieldset>

      {plan !== 'trial' && (
        <fieldset style={{ border: 'none', padding: 0, margin: 0, minWidth: 0 }}>
          <legend className="mk-label" style={{ padding: 0 }}>Facturación</legend>
          <div className="mk-form-row">
            {(['month', 'year'] as const).map(c => (
              <Choice
                key={c} id={`su-cycle-${c}`} name="cycle" checked={cycle === c}
                onSelect={() => { setCycle(c); clearError('cycle') }}
                label={BILLING_CYCLE_LABELS[c]}
              />
            ))}
          </div>
          <FieldError id="su-cycle-error" message={errors.cycle} />
          <p style={{ marginTop: '10px', fontSize: '13px', lineHeight: 1.5, color: 'var(--text-secondary)' }}>
            El pago se abre después de confirmar tu correo. Si lo cierras sin pagar, tu cuenta
            queda en la prueba de {TRIAL.days} días.
          </p>
        </fieldset>
      )}

      <div>
        <label htmlFor="su-terms" style={{ display: 'flex', gap: '10px', alignItems: 'flex-start', fontSize: '14px', lineHeight: 1.5, color: 'var(--text-secondary)', cursor: 'pointer' }}>
          <input
            id="su-terms" type="checkbox" required checked={acceptTerms}
            onChange={e => { setAcceptTerms(e.target.checked); clearError('acceptTerms') }}
            style={{ marginTop: '4px', accentColor: 'var(--accent-gold)' }}
            aria-invalid={!!errors.acceptTerms} aria-describedby={errors.acceptTerms ? 'su-terms-error' : undefined}
          />
          <span>
            Acepto los{' '}
            <a href="/terminos" target="_blank" rel="noopener" style={{ color: 'var(--text-primary)' }}>Términos</a>
            {' '}y la{' '}
            <a href="/privacidad" target="_blank" rel="noopener" style={{ color: 'var(--text-primary)' }}>Privacidad</a>
          </span>
        </label>
        <FieldError id="su-terms-error" message={errors.acceptTerms} />
      </div>

      {formError && (
        <p role="alert" style={{ fontSize: '14px', lineHeight: 1.5, color: 'var(--accent-coral)' }}>{formError}</p>
      )}

      <button
        type="submit" className="mk-btn-gold btn-cta" disabled={pending}
        style={pending ? { opacity: 0.7, cursor: 'wait' } : undefined}
      >
        {pending ? 'Enviando…' : 'Crear mi cuenta'}
      </button>

      <p style={{ fontSize: '14px', color: 'var(--text-secondary)' }}>
        ¿Ya tienes cuenta? <Link href="/login" style={{ color: 'var(--text-primary)' }}>Inicia sesión</Link>
      </p>
    </form>
  )
}

function FieldError({ id, message }: { id: string; message: string | undefined }) {
  if (!message) return null
  return (
    <p id={id} role="alert" style={{ marginTop: '6px', fontSize: '13px', lineHeight: 1.5, color: 'var(--accent-coral)' }}>
      {message}
    </p>
  )
}

function Choice({ id, name, checked, onSelect, label, detail }: {
  id: string; name: string; checked: boolean; onSelect: () => void; label: string; detail?: string
}) {
  return (
    <label
      htmlFor={id}
      style={{
        display: 'flex', alignItems: 'center', gap: '12px', flexWrap: 'wrap', cursor: 'pointer',
        padding: '14px 16px', borderRadius: '10px',
        border: `1px solid ${checked ? 'var(--border-gold-hover)' : 'var(--border-subtle)'}`,
        backgroundColor: checked ? 'color-mix(in srgb, var(--accent-gold) 10%, transparent)' : 'var(--bg-elevated)',
        transition: 'border-color var(--dur-fast), background-color var(--dur-fast)',
      }}
    >
      <input type="radio" id={id} name={name} checked={checked} onChange={onSelect} style={{ accentColor: 'var(--accent-gold)' }} />
      <span className="mk-item-title" style={{ flex: 1 }}>{label}</span>
      {detail && <span className="mk-num" style={{ fontSize: '14px', color: 'var(--text-secondary)' }}>{detail}</span>}
    </label>
  )
}
