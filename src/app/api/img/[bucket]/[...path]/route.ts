import sharp from 'sharp'
import {
  canonicalImageRoutePath,
  parseImageRoute,
  type ImageRouteBucket,
} from '@/lib/images/image-route'

// GET /api/img/<bucket>/<ruta>?w=<ancho>[&fmt=jpeg]
//
// Copia redimensionada (WebP, o JPEG con fondo blanco) de una imagen pública de
// Supabase Storage, servida desde el dominio de la app y cacheada en el CDN de
// Vercel por cabeceras: el original sale de Supabase una vez por variante y no
// una vez por visita. Diseño: docs/superpowers/specs/2026-11-30-fase-04-storage-design.md.
//
// Bajo /api a propósito: el matcher de src/proxy.ts la excluye, así que no pasa
// por el guard de sesión y funciona igual en app.itmano.com y en los
// subdominios alojados.
//
// Sin `use cache`: la caché es la del CDN (s-maxage). Lee `request.url` y
// `params`, así que Next la ejecuta siempre en cada petición y nunca la
// prerenderiza. Usa sharp: su ruta está en `outputFileTracingIncludes` con
// SHARP_NATIVE (next.config.ts) y scripts/check-sharp-tracing.mjs lo vigila.

/** Tope de descarga del original. Más grande → se redirige al original. */
const MAX_SOURCE_BYTES = 15 * 1024 * 1024
const FETCH_TIMEOUT_MS = 15_000
/**
 * Tope de píxeles de entrada (50 MP): una imagen pequeña en bytes pero enorme
 * en píxeles (bomba de descompresión) no llega a decodificarse.
 */
const SHARP_INPUT = { limitInputPixels: 50_000_000 } as const

// Rutas únicas por subida (crypto.randomUUID()): una URL nunca cambia de
// contenido, así que la variante puede vivir un año.
const CACHE_IMMUTABLE = 'public, max-age=31536000, s-maxage=31536000, immutable'
// El Estudio sobrescribe `final.png` en el mismo path: un día y revalidación
// en segundo plano.
const CACHE_STUDIO = 'public, max-age=86400, s-maxage=86400, stale-while-revalidate=604800'
const CACHE_NOT_FOUND = 'public, max-age=60, s-maxage=60'
const CACHE_PASSTHROUGH = 'public, max-age=3600, s-maxage=3600'
const NO_STORE = 'no-store'

function plain(status: number, cacheControl: string, body: string): Response {
  return new Response(body, {
    status,
    headers: {
      'Content-Type': 'text/plain; charset=utf-8',
      'Cache-Control': cacheControl,
      'X-Content-Type-Options': 'nosniff',
    },
  })
}

/**
 * Lo que no se transforma (GIF, SVG, animadas, enormes, lo que sharp no puede
 * leer) se sirve tal cual.
 */
function toOriginal(originalUrl: string): Response {
  return new Response(null, {
    status: 302,
    headers: { Location: originalUrl, 'Cache-Control': CACHE_PASSTHROUGH },
  })
}

function successCacheControl(bucket: ImageRouteBucket): string {
  return bucket === 'studio-images' ? CACHE_STUDIO : CACHE_IMMUTABLE
}

/**
 * Lee el cuerpo con tope: `null` si pasa de `max` bytes, sin bajar el resto.
 * Cubre el caso de un original sin Content-Length.
 */
async function readCapped(res: Response, max: number): Promise<Uint8Array | null> {
  if (!res.body) return new Uint8Array(await res.arrayBuffer())
  const reader = res.body.getReader()
  const chunks: Uint8Array[] = []
  let total = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    total += value.byteLength
    if (total > max) {
      await reader.cancel().catch(() => {})
      return null
    }
    chunks.push(value)
  }
  const out = new Uint8Array(total)
  let offset = 0
  for (const chunk of chunks) {
    out.set(chunk, offset)
    offset += chunk.byteLength
  }
  return out
}

export async function GET(
  request: Request,
  { params }: { params: Promise<{ bucket: string; path: string[] }> },
): Promise<Response> {
  const { bucket, path } = await params
  const url = new URL(request.url)
  const route = parseImageRoute([bucket, ...(path ?? [])], url.searchParams)
  if (!route.ok) return plain(404, CACHE_NOT_FOUND, 'Not found')

  // URL canónica obligatoria: el CDN sólo ve una ruta y 10 variantes por
  // imagen. Next entrega `params` decodificados, así que `%61bc.webp` y
  // `abc.webp` llegarían al mismo objeto con otra clave de caché: la ruta se
  // recodifica con `encodeURIComponent` por segmento (la misma forma que emite
  // `imageRouteUrl()`) y se compara la ruta y la query crudas. Un único 308
  // corrige ambas. Sin bucle: la ruta canónica sólo contiene caracteres que el
  // parser de URL deja intactos, así que la petición redirigida ya coincide.
  const canonicalPath = canonicalImageRoutePath(route.bucket, route.objectPath.split('/'))
  if (
    url.pathname !== canonicalPath ||
    !route.isCanonical ||
    url.search !== `?${route.canonicalQuery}`
  ) {
    return new Response(null, {
      status: 308,
      headers: {
        Location: `${canonicalPath}?${route.canonicalQuery}`,
        'Cache-Control': CACHE_PASSTHROUGH,
      },
    })
  }

  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL?.replace(/\/+$/, '')
  if (!supabaseUrl) return plain(502, NO_STORE, 'Storage no configurado')

  // Host fijo: sólo se descarga del Storage público del proyecto. Cada
  // segmento se vuelve a codificar (Next los entrega decodificados).
  const encodedPath = route.objectPath.split('/').map(encodeURIComponent).join('/')
  const originalUrl = `${supabaseUrl}/storage/v1/object/public/${route.bucket}/${encodedPath}`

  let upstream: Response
  try {
    upstream = await fetch(originalUrl, {
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
      cache: 'no-store',
    })
  } catch {
    return plain(502, NO_STORE, 'Bad gateway')
  }

  if (upstream.status === 404) {
    await upstream.body?.cancel().catch(() => {})
    return plain(404, CACHE_NOT_FOUND, 'Not found')
  }
  if (!upstream.ok) {
    await upstream.body?.cancel().catch(() => {})
    return plain(502, NO_STORE, 'Bad gateway')
  }

  const contentType = (upstream.headers.get('content-type') ?? '').split(';')[0].trim().toLowerCase()
  if (
    !contentType.startsWith('image/') ||
    contentType === 'image/gif' ||
    contentType === 'image/svg+xml'
  ) {
    await upstream.body?.cancel().catch(() => {})
    return toOriginal(originalUrl)
  }

  const declaredLength = Number(upstream.headers.get('content-length'))
  if (Number.isFinite(declaredLength) && declaredLength > MAX_SOURCE_BYTES) {
    await upstream.body?.cancel().catch(() => {})
    return toOriginal(originalUrl)
  }

  let source: Uint8Array | null
  try {
    source = await readCapped(upstream, MAX_SOURCE_BYTES)
  } catch {
    return plain(502, NO_STORE, 'Bad gateway')
  }
  if (!source) return toOriginal(originalUrl)

  // Cualquier fallo de sharp (formato no soportado, más píxeles que el tope,
  // archivo dañado) sirve el original: el navegador quizá sí lo muestre, y un
  // 502 no-store haría que cada visita volviera a descargarlo y procesarlo.
  let output: Buffer
  try {
    const metadata = await sharp(source, SHARP_INPUT).metadata()
    // Animada (WebP/AVIF con varios frames): redimensionarla perdería la
    // animación, así que se sirve el original.
    if ((metadata.pages ?? 1) > 1) return toOriginal(originalUrl)

    const pipeline = sharp(source, SHARP_INPUT)
      .rotate()
      .resize({ width: route.width, withoutEnlargement: true })
    output =
      route.format === 'jpeg'
        ? await pipeline.flatten({ background: '#ffffff' }).jpeg({ quality: 78, mozjpeg: true }).toBuffer()
        : await pipeline.webp({ quality: 75 }).toBuffer()
  } catch {
    return toOriginal(originalUrl)
  }

  // Uint8Array y no el Buffer directo: ver src/app/api/properties/media/route.ts.
  return new Response(new Uint8Array(output), {
    status: 200,
    headers: {
      'Content-Type': route.format === 'jpeg' ? 'image/jpeg' : 'image/webp',
      'Content-Length': String(output.byteLength),
      'Cache-Control': successCacheControl(route.bucket),
      'X-Content-Type-Options': 'nosniff',
    },
  })
}
