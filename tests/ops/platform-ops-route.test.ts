import { afterEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/ops/heartbeat', () => ({ withHeartbeat: (_j: string, h: unknown) => h }))
const run = vi.fn()
vi.mock('@/lib/services/platform-ops', () => ({ runPlatformOps: () => run() }))

import { GET } from '@/app/api/cron/platform-ops/route'

const call = () => (GET as unknown as (r: Request) => Promise<Response>)(
  new Request('http://x', { headers: { authorization: 'Bearer s3' } }),
)
afterEach(() => vi.unstubAllEnvs())

describe('cron platform-ops', () => {
  it('sólo warnings devuelve 200', async () => {
    vi.stubEnv('CRON_SECRET', 's3')
    run.mockResolvedValue({ errors: [], warnings: ['anthropic: sin_llave'] })
    expect((await call()).status).toBe(200)
  })
  it('errors devuelve 500', async () => {
    vi.stubEnv('CRON_SECRET', 's3')
    run.mockResolvedValue({ errors: ['x'], warnings: [] })
    expect((await call()).status).toBe(500)
  })
})
