import { describe, it, expect } from 'vitest'
import {
  appOrigin,
  canonicalWidth,
  DEFAULT_IMAGE_ROUTE_WIDTH,
  imageRouteSrcSet,
  imageRouteUrl,
  canonicalImageRoutePath,
  parseImageRoute,
} from '@/lib/images/image-route'

const SUPABASE = 'https://proj.supabase.co'
const PUBLIC = `${SUPABASE}/storage/v1/object/public`

const qs = (s: string) => new URLSearchParams(s)

describe('canonicalWidth', () => {
  it('ausente o inválido → 1280', () => {
    expect(canonicalWidth(undefined)).toBe(DEFAULT_IMAGE_ROUTE_WIDTH)
    expect(canonicalWidth(null)).toBe(1280)
    expect(canonicalWidth('')).toBe(1280)
    expect(canonicalWidth('abc')).toBe(1280)
    expect(canonicalWidth('0')).toBe(1280)
    expect(canonicalWidth(-5)).toBe(1280)
    expect(canonicalWidth(Number.NaN)).toBe(1280)
    expect(canonicalWidth({})).toBe(1280)
  })

  it('redondea al menor ancho permitido ≥ w', () => {
    expect(canonicalWidth(1)).toBe(320)
    expect(canonicalWidth(320)).toBe(320)
    expect(canonicalWidth('321')).toBe(640)
    expect(canonicalWidth(640)).toBe(640)
    expect(canonicalWidth(700)).toBe(960)
    expect(canonicalWidth('1280')).toBe(1280)
    expect(canonicalWidth(1500)).toBe(1920)
  })

  it('tope en 1920', () => {
    expect(canonicalWidth(1920)).toBe(1920)
    expect(canonicalWidth(4000)).toBe(1920)
    expect(canonicalWidth('99999')).toBe(1920)
  })
})

describe('parseImageRoute: validación', () => {
  const ok = ['property-media', 'tenant', 'casa', 'foto.webp']

  it('acepta una ruta válida', () => {
    const r = parseImageRoute(ok, qs('w=640'))
    expect(r).toEqual({
      ok: true,
      bucket: 'property-media',
      objectPath: 'tenant/casa/foto.webp',
      width: 640,
      format: 'webp',
      canonicalQuery: 'w=640',
      isCanonical: true,
    })
  })

  it('acepta los cuatro buckets', () => {
    for (const b of ['property-media', 'newsletter-media', 'tenant-assets', 'studio-images']) {
      expect(parseImageRoute([b, 'a.png'], qs('w=320')).ok).toBe(true)
    }
  })

  it('bucket desconocido → 404', () => {
    expect(parseImageRoute(['private-docs', 'a.png'], qs('w=640'))).toEqual({ ok: false, status: 404 })
    expect(parseImageRoute([], qs('w=640'))).toEqual({ ok: false, status: 404 })
  })

  it('sin ruta de objeto → 404', () => {
    expect(parseImageRoute(['property-media'], qs('w=640')).ok).toBe(false)
  })

  it("rechaza '..', '.', segmentos vacíos, '/' y '\\'", () => {
    const bad = [
      ['property-media', '..', 'secret.png'],
      ['property-media', 'a', '.', 'b.png'],
      ['property-media', 'a', '', 'b.png'],
      ['property-media', 'a/b.png'],
      ['property-media', 'a\\b.png'],
      ['property-media', 'a\0.png'],
    ]
    for (const segments of bad) {
      expect(parseImageRoute(segments, qs('w=640'))).toEqual({ ok: false, status: 404 })
    }
  })

  it('ruta de más de 512 caracteres → 404; 512 justos pasa', () => {
    const exact = 'a'.repeat(512)
    expect(parseImageRoute(['property-media', exact], qs('w=640')).ok).toBe(true)
    expect(parseImageRoute(['property-media', 'a'.repeat(300), 'b'.repeat(212)], qs('w=640')).ok).toBe(false)
  })

  it('admite espacios y caracteres no ASCII en el nombre', () => {
    const r = parseImageRoute(['property-media', 'mi foto ñ.jpg'], qs('w=640'))
    expect(r.ok && r.objectPath).toBe('mi foto ñ.jpg')
  })
})

describe('parseImageRoute: URL canónica', () => {
  const seg = ['property-media', 'a.png']
  const parse = (q: string) => {
    const r = parseImageRoute(seg, qs(q))
    if (!r.ok) throw new Error('esperaba ok')
    return r
  }

  it('canónicas', () => {
    expect(parse('w=320').isCanonical).toBe(true)
    expect(parse('w=1920').isCanonical).toBe(true)
    const jpeg = parse('w=640&fmt=jpeg')
    expect(jpeg).toMatchObject({ isCanonical: true, format: 'jpeg', canonicalQuery: 'w=640&fmt=jpeg' })
  })

  it('w ausente → no canónica, 1280', () => {
    expect(parse('')).toMatchObject({ isCanonical: false, width: 1280, canonicalQuery: 'w=1280' })
  })

  it('w no permitido → no canónica, redondeado', () => {
    expect(parse('w=700')).toMatchObject({ isCanonical: false, width: 960, canonicalQuery: 'w=960' })
    expect(parse('w=5000')).toMatchObject({ isCanonical: false, width: 1920 })
    expect(parse('w=0640')).toMatchObject({ isCanonical: false, width: 640 })
  })

  it('parámetros extra → no canónica', () => {
    expect(parse('w=640&x=1')).toMatchObject({ isCanonical: false, canonicalQuery: 'w=640' })
    expect(parse('w=640&w=320').isCanonical).toBe(false)
  })

  it('fmt distinto de jpeg → no canónica, WebP', () => {
    expect(parse('w=640&fmt=png')).toMatchObject({ isCanonical: false, format: 'webp', canonicalQuery: 'w=640' })
    expect(parse('w=640&fmt=webp').isCanonical).toBe(false)
  })

  it('orden distinto → no canónica', () => {
    expect(parse('fmt=jpeg&w=640')).toMatchObject({ isCanonical: false, canonicalQuery: 'w=640&fmt=jpeg' })
  })
})

describe('appOrigin', () => {
  it('NEXT_PUBLIC_APP_URL sin barra final', () => {
    expect(appOrigin({ NEXT_PUBLIC_APP_URL: 'https://crm.example.com/', VERCEL_PROJECT_PRODUCTION_URL: 'x.vercel.app' }))
      .toBe('https://crm.example.com')
  })
  it('VERCEL_PROJECT_PRODUCTION_URL', () => {
    expect(appOrigin({ VERCEL_PROJECT_PRODUCTION_URL: 'itmano-crm-sandbox.vercel.app' }))
      .toBe('https://itmano-crm-sandbox.vercel.app')
  })
  it('por defecto app.itmano.com', () => {
    expect(appOrigin({})).toBe('https://app.itmano.com')
    expect(appOrigin({ NEXT_PUBLIC_APP_URL: '  ' })).toBe('https://app.itmano.com')
  })
})

describe('imageRouteUrl', () => {
  const src = `${PUBLIC}/property-media/t1/casa/foto%20uno.webp`
  const opts = { supabaseUrl: SUPABASE }

  it('relativa por defecto, ancho canonicalizado', () => {
    expect(imageRouteUrl(src, 640, opts)).toBe('/api/img/property-media/t1/casa/foto%20uno.webp?w=640')
    expect(imageRouteUrl(src, 700, opts)).toBe('/api/img/property-media/t1/casa/foto%20uno.webp?w=960')
  })

  it('absoluta con el origen de la app', () => {
    expect(imageRouteUrl(src, 1280, { ...opts, absolute: true, origin: 'https://app.example.com/' }))
      .toBe('https://app.example.com/api/img/property-media/t1/casa/foto%20uno.webp?w=1280')
  })

  it('absoluta sin origin usa appOrigin()', () => {
    const r = imageRouteUrl(src, 640, { ...opts, absolute: true })
    expect(r).toBe(`${appOrigin()}/api/img/property-media/t1/casa/foto%20uno.webp?w=640`)
  })

  it('jpeg añade fmt=jpeg', () => {
    expect(imageRouteUrl(src, 640, { ...opts, format: 'jpeg' }))
      .toBe('/api/img/property-media/t1/casa/foto%20uno.webp?w=640&fmt=jpeg')
  })

  it('descarta query y hash del original', () => {
    expect(imageRouteUrl(`${src}?t=123#x`, 320, opts)).toBe('/api/img/property-media/t1/casa/foto%20uno.webp?w=320')
  })

  it('URL de otro proyecto o dominio → igual', () => {
    const other = 'https://otro.supabase.co/storage/v1/object/public/property-media/a.webp'
    expect(imageRouteUrl(other, 640, opts)).toBe(other)
    expect(imageRouteUrl('https://cdn.example.com/a.jpg', 640, opts)).toBe('https://cdn.example.com/a.jpg')
    expect(imageRouteUrl('/local/a.png', 640, opts)).toBe('/local/a.png')
  })

  it('bucket no permitido u otra ruta de Storage → igual', () => {
    const otherBucket = `${PUBLIC}/private-docs/a.webp`
    expect(imageRouteUrl(otherBucket, 640, opts)).toBe(otherBucket)
    const signed = `${SUPABASE}/storage/v1/object/sign/property-media/a.webp?token=x`
    expect(imageRouteUrl(signed, 640, opts)).toBe(signed)
    const bucketOnly = `${PUBLIC}/property-media/`
    expect(imageRouteUrl(bucketOnly, 640, opts)).toBe(bucketOnly)
  })

  it('recodifica cada segmento con encodeURIComponent (forma canónica de la ruta)', () => {
    expect(imageRouteUrl(`${PUBLIC}/property-media/t1/a+b@c%2Cd.webp`, 640, opts))
      .toBe('/api/img/property-media/t1/a%2Bb%40c%2Cd.webp?w=640')
    expect(imageRouteUrl(`${PUBLIC}/property-media/t1/%61bc.webp`, 640, opts))
      .toBe('/api/img/property-media/t1/abc.webp?w=640')
    expect(canonicalImageRoutePath('property-media', ['t1', 'foto uno.webp']))
      .toBe('/api/img/property-media/t1/foto%20uno.webp')
  })

  it('ruta con % mal formado → igual', () => {
    const broken = `${PUBLIC}/property-media/t1/100%.webp`
    expect(imageRouteUrl(broken, 640, opts)).toBe(broken)
  })

  it('null/undefined → null', () => {
    expect(imageRouteUrl(null, 640, opts)).toBeNull()
    expect(imageRouteUrl(undefined, 640, opts)).toBeNull()
  })

  it('sin URL de Supabase configurada → igual', () => {
    expect(imageRouteUrl(src, 640, { supabaseUrl: '' })).toBe(src)
  })
})

describe('imageRouteSrcSet', () => {
  const src = `${PUBLIC}/tenant-assets/logo.png`
  const opts = { supabaseUrl: SUPABASE }

  it('un candidato por ancho canónico, deduplicado y ordenado', () => {
    expect(imageRouteSrcSet(src, [640, 320, 300], opts)).toBe(
      '/api/img/tenant-assets/logo.png?w=320 320w, /api/img/tenant-assets/logo.png?w=640 640w',
    )
  })

  it('respeta absolute y jpeg', () => {
    expect(imageRouteSrcSet(src, [320], { ...opts, absolute: true, origin: 'https://a.example.com', format: 'jpeg' }))
      .toBe('https://a.example.com/api/img/tenant-assets/logo.png?w=320&fmt=jpeg 320w')
  })

  it('URL no reescribible → undefined', () => {
    expect(imageRouteSrcSet('https://cdn.example.com/a.jpg', [320], opts)).toBeUndefined()
    expect(imageRouteSrcSet(null, [320], opts)).toBeUndefined()
    expect(imageRouteSrcSet(src, [], opts)).toBeUndefined()
  })
})
