import { describe, it, expect, vi, beforeEach } from 'vitest'
import { PLANS, TRIAL } from '@/lib/plans'
import {
  allowedGalleryCount, canRaisePhotoLimit, effectiveGalleryMax, GALLERY_HARD_MAX,
  maxPhotosPerProperty, photoLimitMessage, trimSelection,
} from '@/lib/subscriptions/photo-limit'

// Tope de fotos de galería por propiedad (spec fase 4, sección 5).

const subscriptionRead = vi.fn()
vi.mock('@/lib/data/subscriptions', () => ({
  getSubscriptionRead: (...a: unknown[]) => subscriptionRead(...a),
}))

import { getPhotoLimit } from '@/lib/subscriptions/photo-limit-server'

describe('maxPhotosPerProperty', () => {
  const base = { billingExempt: false, isSuperAdmin: false }

  it('esencial 25, growth 25, partner 40', () => {
    expect(maxPhotosPerProperty({ ...base, plan: 'esencial' })).toBe(25)
    expect(maxPhotosPerProperty({ ...base, plan: 'growth' })).toBe(25)
    expect(maxPhotosPerProperty({ ...base, plan: 'partner' })).toBe(40)
  })

  it('la prueba es Growth y hereda su tope', () => {
    expect(maxPhotosPerProperty({ ...base, plan: TRIAL.plan })).toBe(PLANS.growth.limits.maxPhotosPerProperty)
  })

  it('cortesía y super_admin no tienen tope', () => {
    expect(maxPhotosPerProperty({ plan: 'partner', billingExempt: true, isSuperAdmin: false })).toBeNull()
    expect(maxPhotosPerProperty({ plan: 'esencial', billingExempt: false, isSuperAdmin: true })).toBeNull()
  })

  it('ningún tope de plan supera el techo técnico', () => {
    for (const plan of Object.values(PLANS)) {
      const cap = plan.limits.maxPhotosPerProperty
      if (cap !== null) expect(cap).toBeLessThanOrEqual(GALLERY_HARD_MAX)
    }
  })
})

describe('allowedGalleryCount / effectiveGalleryMax', () => {
  it('sin tope devuelve null y el formulario usa el techo técnico', () => {
    expect(allowedGalleryCount(null, 10)).toBeNull()
    expect(effectiveGalleryMax(null, 10)).toBe(GALLERY_HARD_MAX)
  })

  it('bajo el tope manda el tope', () => {
    expect(allowedGalleryCount(25, 3)).toBe(25)
    expect(effectiveGalleryMax(25, 3)).toBe(25)
  })

  it('lo que ya superaba el tope se conserva', () => {
    expect(allowedGalleryCount(25, 31)).toBe(31)
    expect(effectiveGalleryMax(25, 31)).toBe(31)
  })

  it('el formulario nunca pasa del techo técnico', () => {
    expect(effectiveGalleryMax(25, 70)).toBe(GALLERY_HARD_MAX)
  })
})

describe('trimSelection', () => {
  it('recorta a los huecos que quedan y cuenta lo descartado', () => {
    expect(trimSelection(['a', 'b', 'c', 'd'], 2)).toEqual({ kept: ['a', 'b'], dropped: 2 })
  })

  it('sin huecos (o negativos) no sube nada', () => {
    expect(trimSelection(['a', 'b'], 0)).toEqual({ kept: [], dropped: 2 })
    expect(trimSelection(['a', 'b'], -3)).toEqual({ kept: [], dropped: 2 })
  })

  it('con huecos de sobra no recorta', () => {
    expect(trimSelection(['a'], 5)).toEqual({ kept: ['a'], dropped: 0 })
  })
})

describe('mensajes y enlace de cambio de plan', () => {
  it('nombra el tope', () => {
    expect(photoLimitMessage(25)).toBe('Tu plan permite 25 fotos por propiedad.')
  })

  it('sólo se ofrece cambiar de plan si otro plan permite más', () => {
    expect(canRaisePhotoLimit(25)).toBe(true)
    expect(canRaisePhotoLimit(40)).toBe(false)
    expect(canRaisePhotoLimit(null)).toBe(false)
  })
})

describe('getPhotoLimit (servidor)', () => {
  beforeEach(() => subscriptionRead.mockReset())

  const sub = (over: Record<string, unknown>) => ({
    failed: false,
    subscription: { plan: 'growth', status: 'active', billingExempt: false, ...over },
  })

  it('lee el plan de la suscripción', async () => {
    subscriptionRead.mockResolvedValue(sub({ plan: 'partner' }))
    expect(await getPhotoLimit('t1', false)).toBe(40)
    expect(subscriptionRead).toHaveBeenCalledWith('t1')
  })

  it('prueba Growth → 25', async () => {
    subscriptionRead.mockResolvedValue(sub({ plan: 'growth', status: 'trial' }))
    expect(await getPhotoLimit('t1', false)).toBe(25)
  })

  it('cortesía → sin tope', async () => {
    subscriptionRead.mockResolvedValue(sub({ plan: 'partner', billingExempt: true }))
    expect(await getPhotoLimit('t1', false)).toBeNull()
  })

  it('super_admin → sin tope y sin leer la suscripción', async () => {
    expect(await getPhotoLimit('t1', true)).toBeNull()
    expect(subscriptionRead).not.toHaveBeenCalled()
  })

  it('sin fila de suscripción → Esencial', async () => {
    subscriptionRead.mockResolvedValue({ failed: false, subscription: null })
    expect(await getPhotoLimit('t1', false)).toBe(25)
  })

  it('lectura fallida → falla en abierto', async () => {
    subscriptionRead.mockResolvedValue({ failed: true, subscription: null })
    expect(await getPhotoLimit('t1', false)).toBeNull()
  })
})
