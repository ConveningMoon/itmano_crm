import { describe, it, expect, beforeAll, beforeEach, afterEach, vi } from 'vitest'
import sharp from 'sharp'
import { GET } from '@/app/api/img/[bucket]/[...path]/route'
import { imageRouteUrl } from '@/lib/images/image-route'

const SUPABASE = 'https://proj.supabase.co'
const ORIGIN = 'https://app.example.com'

let png: Buffer
let originalSupabaseUrl: string | undefined
let fetchMock: ReturnType<typeof vi.fn>

beforeAll(async () => {
  // 3000×2000 con canal alfa: comprueba también el aplanado a blanco del JPEG.
  png = await sharp({
    create: { width: 3000, height: 2000, channels: 4, background: { r: 200, g: 30, b: 30, alpha: 0.5 } },
  }).png().toBuffer()
})

beforeEach(() => {
  originalSupabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL
  process.env.NEXT_PUBLIC_SUPABASE_URL = SUPABASE
  fetchMock = vi.fn(async () => imageResponse(png, 'image/png'))
  vi.stubGlobal('fetch', fetchMock)
})

afterEach(() => {
  vi.unstubAllGlobals()
  if (originalSupabaseUrl === undefined) delete process.env.NEXT_PUBLIC_SUPABASE_URL
  else process.env.NEXT_PUBLIC_SUPABASE_URL = originalSupabaseUrl
})

function imageResponse(body: Buffer | string, contentType: string, status = 200): Response {
  const bytes = typeof body === 'string' ? new TextEncoder().encode(body) : new Uint8Array(body)
  return new Response(bytes, {
    status,
    headers: { 'Content-Type': contentType, 'Content-Length': String(bytes.byteLength) },
  })
}

async function call(bucket: string, path: string[], query: string): Promise<Response> {
  const encoded = path.map(encodeURIComponent).join('/')
  const request = new Request(`${ORIGIN}/api/img/${bucket}/${encoded}${query}`)
  return GET(request, { params: Promise.resolve({ bucket, path }) })
}

/**
 * Pide una URL tal cual (relativa o absoluta) como lo haría Next: `request.url`
 * conserva la codificación cruda y `params` llega con cada segmento
 * decodificado.
 */
async function callHref(href: string): Promise<Response> {
  const url = new URL(href, ORIGIN)
  const rest = url.pathname.replace(/^\/api\/img\//, '')
  const [bucket, ...path] = rest.split('/').map((s) => decodeURIComponent(s))
  return GET(new Request(url), { params: Promise.resolve({ bucket, path }) })
}

async function bodyMeta(res: Response) {
  return sharp(Buffer.from(await res.arrayBuffer())).metadata()
}

describe('GET /api/img', () => {
  it('WebP de 1920 px para w=1920 con caché inmutable', async () => {
    const res = await call('property-media', ['t1', 'casa', 'foto uno.png'], '?w=1920')
    expect(res.status).toBe(200)
    expect(res.headers.get('content-type')).toBe('image/webp')
    expect(res.headers.get('cache-control')).toBe('public, max-age=31536000, s-maxage=31536000, immutable')
    expect(res.headers.get('x-content-type-options')).toBe('nosniff')
    const meta = await bodyMeta(res)
    expect(meta.format).toBe('webp')
    expect(meta.width).toBe(1920)
    expect(meta.height).toBe(1280)
  })

  it('descarga el original del Storage público con cada segmento codificado', async () => {
    await call('property-media', ['t1', 'casa', 'foto uno.png'], '?w=640')
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(fetchMock.mock.calls[0][0]).toBe(
      `${SUPABASE}/storage/v1/object/public/property-media/t1/casa/foto%20uno.png`,
    )
  })

  it('JPEG con fmt=jpeg, sin alfa', async () => {
    const res = await call('newsletter-media', ['a.png'], '?w=640&fmt=jpeg')
    expect(res.status).toBe(200)
    expect(res.headers.get('content-type')).toBe('image/jpeg')
    const meta = await bodyMeta(res)
    expect(meta.format).toBe('jpeg')
    expect(meta.width).toBe(640)
    expect(meta.hasAlpha).toBe(false)
  })

  it('no agranda imágenes más chicas que el ancho pedido', async () => {
    const small = await sharp({
      create: { width: 200, height: 100, channels: 3, background: '#0000ff' },
    }).jpeg().toBuffer()
    fetchMock.mockResolvedValueOnce(imageResponse(small, 'image/jpeg'))
    const res = await call('tenant-assets', ['logo.jpg'], '?w=1920')
    expect((await bodyMeta(res)).width).toBe(200)
  })

  it('studio-images: caché de un día con stale-while-revalidate', async () => {
    const res = await call('studio-images', ['t1', 'final.png'], '?w=960')
    expect(res.status).toBe(200)
    expect(res.headers.get('cache-control')).toBe(
      'public, max-age=86400, s-maxage=86400, stale-while-revalidate=604800',
    )
  })

  it('308 a la URL canónica si la query no lo es', async () => {
    for (const [query, expected] of [
      ['?w=700', '?w=960'],
      ['', '?w=1280'],
      ['?w=640&utm=x', '?w=640'],
      ['?fmt=jpeg&w=640', '?w=640&fmt=jpeg'],
      ['?w=640&fmt=png', '?w=640'],
      ['?w=640&', '?w=640'],
    ]) {
      const res = await call('property-media', ['a b.png'], query)
      expect(res.status, query).toBe(308)
      expect(res.headers.get('location'), query).toBe(`/api/img/property-media/a%20b.png${expected}`)
    }
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('308 a la ruta canónica si un segmento viene codificado de otra forma', async () => {
    for (const [raw, expected] of [
      ['/api/img/property-media/T/s/%61bc.webp?w=640', '/api/img/property-media/T/s/abc.webp?w=640'],
      ['/api/img/property-media/a%2bb.png?w=640', '/api/img/property-media/a%2Bb.png?w=640'],
      ['/api/img/property-media/a+b.png?w=640', '/api/img/property-media/a%2Bb.png?w=640'],
      ['/api/img/property-%6Dedia/a.png?w=640', '/api/img/property-media/a.png?w=640'],
      ['/api/img/property-media/caf%C3%A9.png?w=640', null],
    ] as const) {
      const res = await callHref(raw)
      if (expected === null) {
        expect(res.status, raw).toBe(200)
        continue
      }
      expect(res.status, raw).toBe(308)
      expect(res.headers.get('location'), raw).toBe(expected)
      expect(res.headers.get('cache-control')).toBe('public, max-age=3600, s-maxage=3600')
    }
  })

  it('ruta y query no canónicas → un solo 308 que corrige ambas', async () => {
    const res = await callHref('/api/img/property-media/T/%61bc.webp?fmt=jpeg&w=700')
    expect(res.status).toBe(308)
    expect(res.headers.get('location')).toBe('/api/img/property-media/T/abc.webp?w=960&fmt=jpeg')
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('sin bucles: seguir el 308 lleva a un 200 en un solo salto', async () => {
    for (const raw of [
      '/api/img/property-media/T/%61bc.webp',
      '/api/img/property-media/a+b@c,d;e=f$g&h.png?w=1',
      "/api/img/property-media/(par)%20!'*~.png?fmt=jpeg",
      '/api/img/property-media/a[b]|c^d.png?w=640',
      '/api/img/tenant-assets/%e3%81%82%e3%81%84.png?w=320&x=1',
    ]) {
      const first = await callHref(raw)
      expect(first.status, raw).toBe(308)
      const location = first.headers.get('location')!
      const second = await callHref(location)
      expect(second.status, `${raw} → ${location}`).toBe(200)
    }
  })

  it('las URLs de imageRouteUrl() se sirven sin redirección', async () => {
    const opts = { supabaseUrl: SUPABASE }
    const names = [
      // Lo que devuelve getPublicUrl() de supabase-js: encodeURI de la ruta.
      'property-media/7f9c2b1e-3d4a-4b5c-8d6e-0f1a2b3c4d5e/casa-en-la-playa-3-recamaras/0b8f6c1a-2d3e-4f50-9a1b-2c3d4e5f6a7b.webp',
      'tenant-assets/7f9c2b1e-3d4a-4b5c-8d6e-0f1a2b3c4d5e/agents/foto de perfil.jpg',
      'newsletter-media/t1/a+b@c (1).png',
      'studio-images/t1/estudio/final.png',
    ]
    for (const name of names) {
      const src = encodeURI(`${SUPABASE}/storage/v1/object/public/${name}`)
      for (const format of [undefined, 'jpeg'] as const) {
        const href = imageRouteUrl(src, 640, { ...opts, format })!
        expect(href.startsWith('/api/img/'), href).toBe(true)
        const res = await callHref(href)
        expect(res.status, href).toBe(200)
      }
    }
  })

  it('404 para bucket no permitido o ruta inválida, sin tocar Storage', async () => {
    for (const [bucket, path] of [
      ['private-docs', ['a.png']],
      ['property-media', ['..', 'a.png']],
      ['property-media', []],
    ] as const) {
      const res = await call(bucket, [...path], '?w=640')
      expect(res.status).toBe(404)
      expect(res.headers.get('cache-control')).toBe('public, max-age=60, s-maxage=60')
    }
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('404 con caché corta si el original no existe', async () => {
    fetchMock.mockResolvedValueOnce(new Response('{"error":"not_found"}', { status: 404 }))
    const res = await call('property-media', ['nope.png'], '?w=640')
    expect(res.status).toBe(404)
    expect(res.headers.get('cache-control')).toBe('public, max-age=60, s-maxage=60')
  })

  it('502 no-store si Storage responde con error', async () => {
    fetchMock.mockResolvedValueOnce(new Response('boom', { status: 500 }))
    const res = await call('property-media', ['a.png'], '?w=640')
    expect(res.status).toBe(502)
    expect(res.headers.get('cache-control')).toBe('no-store')
  })

  it('502 no-store si la descarga falla', async () => {
    fetchMock.mockRejectedValueOnce(new TypeError('fetch failed'))
    const res = await call('property-media', ['a.png'], '?w=640')
    expect(res.status).toBe(502)
    expect(res.headers.get('cache-control')).toBe('no-store')
  })

  it('302 al original si no es imagen, GIF o SVG', async () => {
    const original = `${SUPABASE}/storage/v1/object/public/property-media/doc.pdf`
    for (const type of ['application/pdf', 'image/gif', 'image/svg+xml; charset=utf-8']) {
      fetchMock.mockResolvedValueOnce(imageResponse('x', type))
      const res = await call('property-media', ['doc.pdf'], '?w=640')
      expect(res.status, type).toBe(302)
      expect(res.headers.get('location')).toBe(original)
      expect(res.headers.get('cache-control')).toBe('public, max-age=3600, s-maxage=3600')
    }
  })

  it('302 al original si pasa de 15 MB', async () => {
    const big = new Response('x', {
      headers: { 'Content-Type': 'image/png', 'Content-Length': String(16 * 1024 * 1024) },
    })
    fetchMock.mockResolvedValueOnce(big)
    const res = await call('property-media', ['huge.png'], '?w=640')
    expect(res.status).toBe(302)
  })

  it('302 al original si pasa de 15 MB sin Content-Length', async () => {
    const chunk = new Uint8Array(1024 * 1024)
    let sent = 0
    const stream = new ReadableStream<Uint8Array>({
      pull(controller) {
        if (sent++ >= 16) controller.close()
        else controller.enqueue(chunk)
      },
    })
    fetchMock.mockResolvedValueOnce(new Response(stream, { headers: { 'Content-Type': 'image/png' } }))
    const res = await call('property-media', ['huge.png'], '?w=640')
    expect(res.status).toBe(302)
  })

  it('302 al original si la imagen es animada', async () => {
    const frame = { create: { width: 10, height: 10, channels: 4 as const, background: '#ff0000' } }
    const animated = await sharp([
      await sharp(frame).png().toBuffer(),
      await sharp({ create: { ...frame.create, background: '#00ff00' } }).png().toBuffer(),
    ], { join: { animated: true } }).webp().toBuffer()
    fetchMock.mockResolvedValueOnce(imageResponse(animated, 'image/webp'))
    const res = await call('property-media', ['anim.webp'], '?w=640')
    expect(res.status).toBe(302)
  })

  it('302 al original con caché de passthrough si sharp no puede leer la imagen', async () => {
    fetchMock.mockResolvedValueOnce(imageResponse('no soy una imagen', 'image/png'))
    const res = await call('property-media', ['broken.png'], '?w=640')
    expect(res.status).toBe(302)
    expect(res.headers.get('location')).toBe(`${SUPABASE}/storage/v1/object/public/property-media/broken.png`)
    expect(res.headers.get('cache-control')).toBe('public, max-age=3600, s-maxage=3600')
  })

  it('302 al original si la imagen pasa de 50 MP', async () => {
    // 7100 × 7100 ≈ 50,4 MP: pocos bytes (color liso) pero por encima del tope.
    const huge = await sharp({
      create: { width: 7100, height: 7100, channels: 3, background: '#336699' },
    }).jpeg({ quality: 10 }).toBuffer()
    fetchMock.mockResolvedValueOnce(imageResponse(huge, 'image/jpeg'))
    const res = await call('property-media', ['bomba.jpg'], '?w=640')
    expect(res.status).toBe(302)
    expect(res.headers.get('cache-control')).toBe('public, max-age=3600, s-maxage=3600')
  }, 30_000)
})
