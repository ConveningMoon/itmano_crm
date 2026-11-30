import { describe, it, expect, beforeEach, vi } from 'vitest'
import sharp from 'sharp'

const upload = vi.fn()

vi.mock('@/lib/auth/tenant-context', () => ({
  getCurrentTenantContext: async () => ({ tenant_id: 't1', user_id: 'u1', role: 'agent_owner' }),
}))
vi.mock('@/lib/access/newsletters', () => ({ canUseNewsletters: () => true }))
vi.mock('@/lib/supabase/admin', () => ({
  createAdminClient: () => ({
    from: () => ({
      select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { plan: 'pro' } }) }) }),
    }),
    storage: {
      from: () => ({
        upload: (...args: unknown[]) => upload(...args),
        getPublicUrl: (path: string) => ({ data: { publicUrl: `https://cdn.example.com/newsletter-media/${path}` } }),
      }),
    },
  }),
}))

import { POST } from '@/app/api/newsletters/media/route'

function peticion(file: File): Request {
  const fd = new FormData()
  fd.append('file', file)
  return new Request('https://app.example.com/api/newsletters/media', { method: 'POST', body: fd })
}

beforeEach(() => {
  upload.mockReset()
  upload.mockResolvedValue({ error: null })
})

describe('POST /api/newsletters/media', () => {
  it('guarda la imagen en WebP de 1920 px como mucho, dentro de un Blob', async () => {
    const png = await sharp({ create: { width: 3000, height: 2000, channels: 3, background: '#2266aa' } }).png().toBuffer()
    const res = await POST(peticion(new File([new Uint8Array(png)], 'portada.png', { type: 'image/png' })))
    const body = await res.json()

    expect(res.status).toBe(200)
    expect(body.ok).toBe(true)
    expect(body.url).toMatch(/\/newsletter-media\/t1\/[0-9a-f-]+\.webp$/)

    expect(upload).toHaveBeenCalledTimes(1)
    const [path, cuerpo, opciones] = upload.mock.calls[0] as [string, Blob, { contentType: string }]
    expect(path).toMatch(/^t1\/[0-9a-f-]+\.webp$/)
    expect(opciones.contentType).toBe('image/webp')
    // Un Buffer como cuerpo se corrompe en Vercel: tiene que ser un Blob.
    expect(cuerpo).toBeInstanceOf(Blob)
    expect(cuerpo.type).toBe('image/webp')

    const meta = await sharp(Buffer.from(await cuerpo.arrayBuffer())).metadata()
    expect(meta.format).toBe('webp')
    expect(meta.width).toBe(1920)
    expect(meta.height).toBe(1280)
  })

  it('un archivo dañado no se sube y devuelve 422', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const res = await POST(peticion(new File([new Uint8Array([1, 2, 3, 4])], 'rota.jpg', { type: 'image/jpeg' })))
    expect(res.status).toBe(422)
    expect(upload).not.toHaveBeenCalled()
  })

  it('sigue rechazando formatos no admitidos antes de procesar', async () => {
    const res = await POST(peticion(new File([new Uint8Array([1])], 'anim.gif', { type: 'image/gif' })))
    expect(res.status).toBe(400)
    expect(upload).not.toHaveBeenCalled()
  })
})
