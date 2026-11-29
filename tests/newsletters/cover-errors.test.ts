import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))
const directScene = vi.fn()
vi.mock('@/lib/supabase/admin', () => ({ createAdminClient: vi.fn() }))
vi.mock('@/lib/services/ai-limit', () => ({ assertAiWithinLimit: async () => null }))
vi.mock('@/lib/services/ai-credit-alert', () => ({ sanitize: (s: string) => s }))
vi.mock('@/lib/services/ai-usage', () => ({ recordAiUsage: vi.fn() }))
vi.mock('@/lib/data/studio', () => ({ getStudioBrand: async () => ({ primary_color: '#000000' }) }))
vi.mock('@/lib/studio/prompt-director', () => ({ DIRECTOR_MODEL: 'm', directScene: (...a: unknown[]) => directScene(...a) }))
vi.mock('@/lib/studio/background', () => ({ resolveBackground: vi.fn() }))
vi.mock('@/lib/studio/finish-free-image', () => ({ finishFreeImage: vi.fn() }))

import { generateCover } from '@/lib/newsletters/ai/cover'

const ctx = { tenant_id: 't1', user_id: 'u1' } as never
const GENERIC = 'No se pudo generar la portada en este momento. Inténtalo más tarde.'

beforeEach(() => { directScene.mockReset(); vi.spyOn(console, 'error').mockImplementation(() => {}) })

describe('generateCover: errores hacia el tenant', () => {
  it('un error de saldo de Anthropic en el director no llega al tenant', async () => {
    directScene.mockRejectedValue(new Error('Your credit balance is too low to access the Anthropic API'))
    const r = await generateCover({ ctx, title: 'Mercado', topic: 'tasas' })
    expect(r).toEqual({ ok: false, error: GENERIC })
    expect(JSON.stringify(r)).not.toMatch(/credit|Anthropic/i)
  })
})
