import 'server-only'
import sharp from 'sharp'
import { IMAGE_QUALITY, MAX_IMAGE_DIMENSION } from '@/lib/uploads/limits'

// Conversión única de las imágenes que suben los usuarios: fotos de
// propiedades, imágenes de newsletters (editor y portada con IA), imágenes de
// páginas alojadas y foto del agente. Todas acaban en WebP con el mismo techo
// para que ninguna superficie guarde más píxeles de los que alguien va a ver.
//
// - `rotate()` aplica la orientación EXIF y quita esa etiqueta.
// - Techo de `MAX_IMAGE_DIMENSION` (1920) por lado: la ficha pública mide 1080
//   px de ancho y la ruta `/api/img` sirve como mucho 1920, así que guardar más
//   sólo ocupaba Storage. `fit: 'inside'` conserva la proporción sin recortar y
//   `withoutEnlargement` deja intactas las más chicas.
// - Calidad `IMAGE_QUALITY` (78) con `effort: 6`, el máximo de compresión de
//   libwebp: la subida tarda un poco más y cada visita descarga menos.
// - Un GIF animado sigue animado (`animated: true`), y la transparencia se
//   conserva: WebP admite canal alfa.
//
// Los dos números viven en src/lib/uploads/limits.ts porque el navegador aplica
// el mismo recorte antes de enviar las fotos que no caben en una petición.

export async function convertImageToWebp(bytes: Buffer | Uint8Array): Promise<Buffer> {
  return sharp(bytes, { animated: true })
    .rotate()
    .resize({
      width: MAX_IMAGE_DIMENSION,
      height: MAX_IMAGE_DIMENSION,
      fit: 'inside',
      withoutEnlargement: true,
    })
    .webp({ quality: IMAGE_QUALITY, effort: 6 })
    .toBuffer()
}

/**
 * Cuerpo de subida a Storage. En el runtime de Vercel un `Buffer` como cuerpo de
 * fetch se corrompe (pasa por UTF-8 con pérdida); un `Blob` llega intacto. Ver
 * src/app/api/properties/media/route.ts.
 */
export function webpBlob(bytes: Buffer): Blob {
  return new Blob([new Uint8Array(bytes)], { type: 'image/webp' })
}
