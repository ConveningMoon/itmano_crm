// Ruta de imágenes propia: `/api/img/<bucket>/<ruta>?w=<ancho>[&fmt=jpeg]`.
//
// Sirve una copia redimensionada de una imagen pública de Supabase Storage
// desde el dominio de la app, cacheada en el CDN de Vercel. Así el visitante
// no descarga el original y cada imagen sale de Supabase una sola vez por
// variante, en vez de una vez por visita (egress). Diseño en
// docs/superpowers/specs/2026-11-30-fase-04-storage-design.md, sección 1.
//
// Este módulo es puro y se puede importar desde el cliente: el route handler
// (src/app/api/img/[bucket]/[...path]/route.ts) lo usa para validar y
// canonicalizar, y las páginas para construir las URLs.

/** Buckets públicos que la ruta acepta. Cualquier otro → 404. */
export const IMAGE_ROUTE_BUCKETS = [
  'property-media',
  'newsletter-media',
  'tenant-assets',
  'studio-images',
] as const

export type ImageRouteBucket = (typeof IMAGE_ROUTE_BUCKETS)[number]

/**
 * Anchos permitidos. Con `fmt` opcional, el CDN guarda como mucho 10 variantes
 * por imagen: variar la query no fuerza transformaciones ni descargas nuevas.
 */
export const IMAGE_ROUTE_WIDTHS = [320, 640, 960, 1280, 1920] as const

export const DEFAULT_IMAGE_ROUTE_WIDTH = 1280

/** Longitud máxima de la ruta del objeto dentro del bucket. */
export const IMAGE_ROUTE_MAX_PATH_LENGTH = 512

const STORAGE_PUBLIC_PREFIX = '/storage/v1/object/public/'

export type ImageRouteFormat = 'webp' | 'jpeg'

export type ParsedImageRoute =
  | {
      ok: true
      bucket: ImageRouteBucket
      /** Segmentos decodificados unidos con `/`. */
      objectPath: string
      width: number
      format: ImageRouteFormat
      /** `w=<ancho>` y, si es JPEG, `&fmt=jpeg`. Sin `?`. */
      canonicalQuery: string
      /** La query entrante ya es exactamente `canonicalQuery`. */
      isCanonical: boolean
    }
  | { ok: false; status: 404 }

function isBucket(value: string): value is ImageRouteBucket {
  return (IMAGE_ROUTE_BUCKETS as readonly string[]).includes(value)
}

/**
 * Ancho permitido para un valor cualquiera: el menor ancho permitido ≥ w, con
 * techo en el mayor. Ausente o inválido → `DEFAULT_IMAGE_ROUTE_WIDTH`.
 */
export function canonicalWidth(w: unknown): number {
  let n: number
  if (typeof w === 'number') n = w
  else if (typeof w === 'string' && w.trim() !== '') n = Number(w.trim())
  else return DEFAULT_IMAGE_ROUTE_WIDTH
  if (!Number.isFinite(n) || n <= 0) return DEFAULT_IMAGE_ROUTE_WIDTH
  for (const allowed of IMAGE_ROUTE_WIDTHS) {
    if (allowed >= n) return allowed
  }
  return IMAGE_ROUTE_WIDTHS[IMAGE_ROUTE_WIDTHS.length - 1]
}

function canonicalQueryFor(width: number, format: ImageRouteFormat): string {
  return format === 'jpeg' ? `w=${width}&fmt=jpeg` : `w=${width}`
}

/**
 * Ruta canónica `/api/img/<bucket>/<seg>/<seg>` para segmentos ya
 * decodificados: cada uno con `encodeURIComponent`. Una sola codificación por
 * objeto, para que `%61bc.webp` y `abc.webp` no sean dos claves de caché del
 * CDN. `imageRouteUrl()` emite exactamente esta forma y el route handler
 * redirige (308) cualquier otra.
 */
export function canonicalImageRoutePath(bucket: string, segments: readonly string[]): string {
  return `/api/img/${encodeURIComponent(bucket)}/${segments.map(encodeURIComponent).join('/')}`
}

/**
 * Valida `[bucket, ...segmentos]` (ya decodificados, como los da Next en
 * `params`) y la query. La ruta del objeto no admite segmentos vacíos, `.`,
 * `..`, `/` ni `\` dentro de un segmento, ni pasar de 512 caracteres.
 */
export function parseImageRoute(
  segments: string[],
  searchParams: URLSearchParams,
): ParsedImageRoute {
  const notFound = { ok: false, status: 404 } as const
  const [bucket, ...pathSegments] = segments
  if (!bucket || !isBucket(bucket)) return notFound
  if (pathSegments.length === 0) return notFound
  for (const segment of pathSegments) {
    if (
      segment === '' ||
      segment === '.' ||
      segment === '..' ||
      segment.includes('/') ||
      segment.includes('\\') ||
      segment.includes('\0')
    ) {
      return notFound
    }
  }
  const objectPath = pathSegments.join('/')
  if (objectPath.length > IMAGE_ROUTE_MAX_PATH_LENGTH) return notFound

  const width = canonicalWidth(searchParams.get('w') ?? undefined)
  const format: ImageRouteFormat = searchParams.get('fmt') === 'jpeg' ? 'jpeg' : 'webp'
  const canonicalQuery = canonicalQueryFor(width, format)

  return {
    ok: true,
    bucket,
    objectPath,
    width,
    format,
    canonicalQuery,
    isCanonical: searchParams.toString() === canonicalQuery,
  }
}

type AppOriginEnv = {
  NEXT_PUBLIC_APP_URL?: string
  VERCEL_PROJECT_PRODUCTION_URL?: string
}

/**
 * Origen público de la app, para URLs absolutas (Open Graph, correos):
 * `NEXT_PUBLIC_APP_URL` → `https://${VERCEL_PROJECT_PRODUCTION_URL}` →
 * `https://app.itmano.com`.
 *
 * El default lee cada variable con su nombre literal para que Next las pueda
 * incrustar en el bundle; en el navegador sólo existe `NEXT_PUBLIC_APP_URL`,
 * así que las URLs absolutas conviene construirlas en el servidor.
 */
export function appOrigin(
  env: AppOriginEnv = {
    NEXT_PUBLIC_APP_URL: process.env.NEXT_PUBLIC_APP_URL,
    VERCEL_PROJECT_PRODUCTION_URL: process.env.VERCEL_PROJECT_PRODUCTION_URL,
  },
): string {
  const explicit = env.NEXT_PUBLIC_APP_URL?.trim()
  if (explicit) return explicit.replace(/\/+$/, '')
  const vercel = env.VERCEL_PROJECT_PRODUCTION_URL?.trim()
  if (vercel) return `https://${vercel.replace(/\/+$/, '')}`
  return 'https://app.itmano.com'
}

export type ImageRouteUrlOptions = {
  /** Antepone el origen de la app (Open Graph, correos). Por defecto relativa. */
  absolute?: boolean
  /** JPEG con fondo blanco, para donde WebP no se ve (correos, Open Graph). */
  format?: 'jpeg'
  /** Override de `NEXT_PUBLIC_SUPABASE_URL` (tests). */
  supabaseUrl?: string
  /** Override de `appOrigin()` para URLs absolutas. */
  origin?: string
}

/**
 * `{ bucket, path }` si la URL es de Storage público del proyecto actual y de
 * un bucket permitido; `null` si no. `path` queda codificado tal cual viene;
 * `imageRouteUrl()` lo decodifica y lo vuelve a codificar en forma canónica.
 */
function parseStoragePublicUrl(
  url: string,
  supabaseUrl: string | undefined,
): { bucket: ImageRouteBucket; path: string } | null {
  if (!supabaseUrl) return null
  let source: URL
  let project: URL
  try {
    source = new URL(url)
    project = new URL(supabaseUrl)
  } catch {
    return null
  }
  if (source.host !== project.host) return null
  if (!source.pathname.startsWith(STORAGE_PUBLIC_PREFIX)) return null
  const rest = source.pathname.slice(STORAGE_PUBLIC_PREFIX.length)
  const slash = rest.indexOf('/')
  if (slash <= 0) return null
  const bucket = rest.slice(0, slash)
  const path = rest.slice(slash + 1)
  if (!isBucket(bucket) || path === '') return null
  return { bucket, path }
}

/**
 * Segmentos decodificados de una ruta de Storage, como los entregaría Next en
 * `params`; `null` si alguno trae un `%` mal formado.
 */
function decodePathSegments(path: string): string[] | null {
  try {
    return path.split('/').map((segment) => decodeURIComponent(segment))
  } catch {
    return null
  }
}

/**
 * Reescribe una URL pública de Storage del proyecto actual a la ruta de
 * imágenes. Cualquier otra URL se devuelve igual; `null`/`undefined` → `null`.
 * Relativa por defecto, para que local y previews usen su propia ruta.
 */
export function imageRouteUrl(
  url: string | null | undefined,
  width: number,
  opts: ImageRouteUrlOptions = {},
): string | null {
  if (url == null) return null
  const parsed = parseStoragePublicUrl(
    url,
    opts.supabaseUrl ?? process.env.NEXT_PUBLIC_SUPABASE_URL,
  )
  if (!parsed) return url
  const segments = decodePathSegments(parsed.path)
  if (!segments) return url
  const query = canonicalQueryFor(canonicalWidth(width), opts.format === 'jpeg' ? 'jpeg' : 'webp')
  const relative = `${canonicalImageRoutePath(parsed.bucket, segments)}?${query}`
  if (!opts.absolute) return relative
  return `${(opts.origin ?? appOrigin()).replace(/\/+$/, '')}${relative}`
}

/**
 * `srcset` con un candidato por ancho permitido (deduplicados y en orden), o
 * `undefined` si la URL no es reescribible.
 */
export function imageRouteSrcSet(
  url: string | null | undefined,
  widths: readonly number[],
  opts: ImageRouteUrlOptions = {},
): string | undefined {
  if (url == null) return undefined
  const parsed = parseStoragePublicUrl(url, opts.supabaseUrl ?? process.env.NEXT_PUBLIC_SUPABASE_URL)
  if (!parsed || !decodePathSegments(parsed.path)) return undefined
  const canonical = [...new Set(widths.map(canonicalWidth))].sort((a, b) => a - b)
  if (canonical.length === 0) return undefined
  return canonical.map((w) => `${imageRouteUrl(url, w, opts)} ${w}w`).join(', ')
}
