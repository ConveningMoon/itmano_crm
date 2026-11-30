import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const ctx = vi.fn()
vi.mock('@/lib/auth/tenant-context', () => ({ getCurrentTenantContext: () => ctx() }))
vi.mock('@/lib/supabase/admin', () => ({ createAdminClient: vi.fn() }))
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }))
const setWebhook = vi.fn()
vi.mock('@/lib/services/telegram', () => ({ setTelegramWebhook: (...a: unknown[]) => setWebhook(...a) }))

import { registerTelegramWebhook } from '@/app/(dashboard)/admin/operacion/actions'

function prodEnv() {
  vi.stubEnv('VERCEL_ENV', 'production')
  vi.stubEnv('VERCEL_PROJECT_PRODUCTION_URL', 'crm.example.com')
  vi.stubEnv('TELEGRAM_BOT_TOKEN', 't')
  vi.stubEnv('TELEGRAM_WEBHOOK_SECRET', 's')
}

beforeEach(() => { setWebhook.mockReset(); ctx.mockReset() })
afterEach(() => vi.unstubAllEnvs())

describe('registerTelegramWebhook', () => {
  it('rechaza a un agent_owner', async () => {
    ctx.mockResolvedValue({ role: 'agent_owner' })
    prodEnv()
    const r = await registerTelegramWebhook()
    expect(r.ok).toBe(false)
    expect(setWebhook).not.toHaveBeenCalled()
  })
  it('no llama a setTelegramWebhook si la guarda lo impide', async () => {
    ctx.mockResolvedValue({ role: 'super_admin' })
    vi.stubEnv('VERCEL_ENV', 'preview')
    const r = await registerTelegramWebhook()
    expect(r.ok).toBe(false)
    expect(setWebhook).not.toHaveBeenCalled()
  })
  it('registra con la URL y el secreto en producción', async () => {
    ctx.mockResolvedValue({ role: 'super_admin' })
    prodEnv()
    setWebhook.mockResolvedValue({ ok: true })
    expect(await registerTelegramWebhook()).toEqual({ ok: true })
    expect(setWebhook).toHaveBeenCalledWith('https://crm.example.com/api/webhooks/telegram', 's')
  })
})
