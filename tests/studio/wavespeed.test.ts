import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))
const report = vi.fn()
vi.mock('@/lib/services/ai-credit-alert', () => ({
  reportAiCreditError: (...a: unknown[]) => report(...a),
  sanitize: (s: string) => s.split('ws-test-key-123456').join('[redactado]').slice(0, 200),
}))

import { generateImage, isWaveSpeedCreditError, WaveSpeedError } from '@/lib/studio/wavespeed'
import { wavespeedImageCostUsd } from '@/lib/services/ai-usage'

const BASE = 'https://api.wavespeed.ai/api/v3'
const PNG = Buffer.from([137, 80, 78, 71, 1, 2, 3])
const fast = { timeoutMs: 1000, pollIntervalMs: 1 }

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
const submitOk = json({ code: 200, message: 'success', data: { id: 'pred_1', status: 'created' } })
const done = (extra: Record<string, unknown> = {}) =>
  json({ code: 200, data: { id: 'pred_1', status: 'completed', outputs: ['https://cdn.wavespeed.ai/out.png'], ...extra } })

type Handler = (url: string, init?: RequestInit) => Response | Promise<Response>
let calls: Array<{ url: string; init?: RequestInit }>
function mockFetch(handler: Handler) {
  calls = []
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
    calls.push({ url, init })
    return handler(url, init)
  }))
}
const happy: Handler = (url) => {
  if (url.endsWith('/result')) return done()
  if (url.includes('cdn.wavespeed.ai')) return new Response(PNG)
  if (url.includes('/media/upload/binary')) return json({ code: 200, data: { download_url: 'https://cdn.wavespeed.ai/ref.png' } })
  return submitOk.clone()
}

beforeEach(() => {
  report.mockReset()
  vi.stubEnv('WAVESPEED_API_KEY', 'ws-test-key-123456')
  vi.stubEnv('WAVESPEED_IMAGE_MODEL', '')
  vi.stubEnv('NODE_ENV', 'test')
})
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals() })

describe('generateImage', () => {
  it('sin referencias: texto a imagen, sondeo y descarga', async () => {
    mockFetch(happy)
    const r = await generateImage('una sala luminosa', [], fast)
    expect(r.data.equals(PNG)).toBe(true)
    expect(r.model).toBe('wavespeed/google/nano-banana/text-to-image')
    expect(r.costUsd).toBe(wavespeedImageCostUsd('google/nano-banana/text-to-image'))
    const submit = calls[0]
    expect(submit.url).toBe(`${BASE}/google/nano-banana/text-to-image`)
    expect((submit.init!.headers as Record<string, string>).Authorization).toBe('Bearer ws-test-key-123456')
    const body = JSON.parse(submit.init!.body as string)
    expect(body.prompt).toBe('una sala luminosa')
    expect(body.images).toBeUndefined()
    expect(calls[1].url).toBe(`${BASE}/predictions/pred_1/result`)
  })

  it('con referencias: las sube y usa el endpoint de edición con sus URLs', async () => {
    mockFetch(happy)
    const r = await generateImage('cambia el sofá', [
      { data: Buffer.from('a'), mimeType: 'image/png' },
      { data: Buffer.from('b'), mimeType: 'image/jpeg' },
    ], fast)
    expect(r.model).toBe('wavespeed/google/nano-banana/edit')
    expect(calls.filter(c => c.url.includes('/media/upload/binary'))).toHaveLength(2)
    const submit = calls.find(c => c.url === `${BASE}/google/nano-banana/edit`)!
    expect(JSON.parse(submit.init!.body as string).images).toEqual([
      'https://cdn.wavespeed.ai/ref.png', 'https://cdn.wavespeed.ai/ref.png',
    ])
  })

  it('WAVESPEED_IMAGE_MODEL fija la familia (con o sin sufijo)', async () => {
    vi.stubEnv('WAVESPEED_IMAGE_MODEL', 'google/nano-banana-pro/edit')
    mockFetch(happy)
    const r = await generateImage('x', [], fast)
    expect(r.model).toBe('wavespeed/google/nano-banana-pro/text-to-image')
    expect(r.costUsd).toBe(0.14)
  })

  it('sigue sondeando mientras la tarea está en curso', async () => {
    let polls = 0
    mockFetch((url, init) => {
      if (url.endsWith('/result')) return ++polls < 3 ? json({ data: { status: 'processing' } }) : done()
      return happy(url, init)
    })
    await generateImage('x', [], fast)
    expect(polls).toBe(3)
  })

  it('502 al ENVIAR: una sola petición POST (no se reenvía) y error claro', async () => {
    mockFetch(() => new Response('bad gateway', { status: 502 }))
    await expect(generateImage('x', [], fast)).rejects.toThrow(/WaveSpeed falló \(502\)/)
    expect(calls.filter(c => c.init?.method === 'POST')).toHaveLength(1)
    expect(report).not.toHaveBeenCalled()
  })

  it('503 al sondear: sigue sondeando hasta completar', async () => {
    let polls = 0
    mockFetch((url, init) => {
      if (url.endsWith('/result')) return ++polls < 2 ? new Response('unavailable', { status: 503 }) : done()
      return happy(url, init)
    })
    await expect(generateImage('x', [], fast)).resolves.toBeTruthy()
    expect(polls).toBe(2)
  })

  it('timeout del sondeo: error claro, sin alerta de crédito', async () => {
    mockFetch((url, init) => url.endsWith('/result') ? json({ data: { status: 'processing' } }) : happy(url, init))
    const p = generateImage('x', [], { timeoutMs: 30, pollIntervalMs: 5 })
    await expect(p).rejects.toThrow(WaveSpeedError)
    await expect(generateImage('x', [], { timeoutMs: 30, pollIntervalMs: 5 })).rejects.toThrow(/tardó más de/)
    expect(report).not.toHaveBeenCalled()
  })

  it('tarea fallida: lanza con el detalle', async () => {
    mockFetch((url, init) => url.endsWith('/result')
      ? json({ data: { status: 'failed', error: 'boom', code: 1403 } }) : happy(url, init))
    await expect(generateImage('x', [], fast)).rejects.toThrow(/failed.*boom/)
    expect(report).not.toHaveBeenCalled()
  })

  it('moderación de contenido (1200): mensaje propio', async () => {
    mockFetch((url, init) => url.endsWith('/result')
      ? json({ data: { status: 'failed', error: 'sensitive', code: 1200 } }) : happy(url, init))
    await expect(generateImage('x', [], fast)).rejects.toThrow(/moderación/)
  })

  it('saldo agotado al enviar: alerta wavespeed y error claro', async () => {
    mockFetch(() => json({ code: 1407, message: 'insufficient_credits' }, 400))
    await expect(generateImage('x', [], fast)).rejects.toThrow(/sin saldo/)
    expect(report).toHaveBeenCalledTimes(1)
    expect(report.mock.calls[0][0]).toBe('wavespeed')
  })

  it('saldo agotado detectado en la tarea: alerta wavespeed', async () => {
    mockFetch((url, init) => url.endsWith('/result')
      ? json({ data: { status: 'failed', code: 1407, error: 'insufficient credits' } }) : happy(url, init))
    await expect(generateImage('x', [], fast)).rejects.toThrow(/sin saldo/)
    expect(report).toHaveBeenCalledWith('wavespeed', expect.any(String))
  })

  it('sin WAVESPEED_API_KEY: error claro y ninguna petición', async () => {
    vi.stubEnv('WAVESPEED_API_KEY', '')
    mockFetch(happy)
    await expect(generateImage('x', [], fast)).rejects.toThrow('Falta WAVESPEED_API_KEY')
    expect(calls).toHaveLength(0)
  })

  it('ALLOW_LOCAL_AI_SPEND: en local sin autorizar no hay ninguna petición', async () => {
    vi.stubEnv('NODE_ENV', 'development')
    vi.stubEnv('ALLOW_LOCAL_AI_SPEND', '')
    mockFetch(happy)
    await expect(generateImage('x', [], fast)).rejects.toThrow(/Gasto de IA bloqueado/)
    expect(calls).toHaveLength(0)
  })

  it('ALLOW_LOCAL_AI_SPEND=1 deja pasar en local', async () => {
    vi.stubEnv('NODE_ENV', 'development')
    vi.stubEnv('ALLOW_LOCAL_AI_SPEND', '1')
    mockFetch(happy)
    await expect(generateImage('x', [], fast)).resolves.toBeTruthy()
  })

  it('respuesta completada sin salida: error claro', async () => {
    mockFetch((url, init) => url.endsWith('/result') ? json({ data: { status: 'completed', outputs: [] } }) : happy(url, init))
    await expect(generateImage('x', [], fast)).rejects.toThrow(/no contenía datos/)
  })
})

describe('isWaveSpeedCreditError', () => {
  it('código 1407, 402 y texto equivalente', () => {
    expect(isWaveSpeedCreditError(400, '{"code":1407,"message":"x"}')).toBe(true)
    expect(isWaveSpeedCreditError(402, '')).toBe(true)
    expect(isWaveSpeedCreditError(400, 'Insufficient credits')).toBe(true)
  })
  it('otros errores no lo son', () => {
    expect(isWaveSpeedCreditError(401, '{"message":"invalid api key"}')).toBe(false)
    expect(isWaveSpeedCreditError(429, 'rate limit')).toBe(false)
    expect(isWaveSpeedCreditError(400, '{"code":1401}')).toBe(false)
  })
})

describe('wavespeedImageCostUsd', () => {
  it('modelo conocido, con o sin prefijo, y desconocido (el más caro)', () => {
    expect(wavespeedImageCostUsd('google/nano-banana/edit')).toBe(0.038)
    expect(wavespeedImageCostUsd('wavespeed/google/nano-banana-pro/edit')).toBe(0.14)
    expect(wavespeedImageCostUsd('otro/modelo')).toBe(0.14)
  })
})
