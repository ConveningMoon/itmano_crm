import { NextResponse } from 'next/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { getCurrentTenantContext } from '@/lib/auth/tenant-context'
import { canUseNewsletters } from '@/lib/access/newsletters'
import { columns } from '@/lib/supabase/columns'
import { MAX_FILE_BYTES_PER_REQUEST } from '@/lib/uploads/limits'
import { convertImageToWebp, webpBlob } from '@/lib/images/convert'
import { mensajeArchivoGrande } from '@/lib/uploads/media-upload'
import type { SubscriptionPlan } from '@/lib/subscriptions'

// Sube una imagen (portada de edición o bloque de imagen) al bucket público
// `newsletter-media` y devuelve su URL. Route Handler, NO Server Action, por
// el mismo motivo ya documentado en src/app/api/properties/media/route.ts:
// una Server Action hace POST a la ruta de la página (/newsletters/[id] o
// /newsletters/nueva), que src/proxy.ts (el guard de auth) intercepta, y
// pasar un File binario por esa capa corrompe la subida. /api/* está excluido
// del matcher del proxy, así que este handler recibe el multipart intacto.
//
// La Task 10 SÍ lo implementó como Server Action (`uploadNewsletterMedia` en
// actions.ts) porque el brief lo pedía así sin conocer este precedente; se
// corrigió en la revisión de esa misma tarea. NO lo vuelvas a convertir en
// Server Action — es exactamente el bug que este archivo existe para evitar.
//
// Se autogestiona el contexto (getCurrentTenantContext) y el gate de plan
// (canUseNewsletters) porque el proxy no cubre /api — es la misma comprobación
// que hace guard() en actions.ts, repetida aquí porque este endpoint HTTP no
// pasa por esa función.

// El techo es el del cuerpo de una función en Vercel (4.5 MB), no 8 MB: lo que
// lo supere ni llega aquí. El navegador reduce las fotos pesadas antes de
// enviar (src/lib/uploads/prepare-image.ts).
const MAX_MEDIA_BYTES = MAX_FILE_BYTES_PER_REQUEST
const ALLOWED_MEDIA  = ['image/png', 'image/jpeg', 'image/webp']

const SUBSCRIPTION_COLUMNS = columns('subscriptions', ['plan'])

export async function POST(request: Request): Promise<NextResponse> {
  const ctx = await getCurrentTenantContext()
  if (!ctx.tenant_id) {
    return NextResponse.json({ ok: false, error: 'Selecciona un tenant primero.' }, { status: 403 })
  }

  const db = createAdminClient()
  const { data: subRow } = await db
    .from('subscriptions').select(SUBSCRIPTION_COLUMNS).eq('tenant_id', ctx.tenant_id).maybeSingle()
  // reason: el cliente de Supabase no está tipado en este repo.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const plan = ((subRow as any)?.plan ?? 'esencial') as SubscriptionPlan
  if (!canUseNewsletters({ role: ctx.role }, plan)) {
    return NextResponse.json({ ok: false, error: 'Tu plan no incluye newsletters.' }, { status: 403 })
  }

  const formData = await request.formData()
  const file = formData.get('file')
  if (!(file instanceof File)) {
    return NextResponse.json({ ok: false, error: 'No llegó ningún archivo.' }, { status: 400 })
  }
  if (file.size > MAX_MEDIA_BYTES) {
    return NextResponse.json({ ok: false, error: mensajeArchivoGrande(file.size) }, { status: 400 })
  }
  if (!ALLOWED_MEDIA.includes(file.type)) {
    return NextResponse.json({ ok: false, error: 'Formato no admitido. Usa PNG, JPG o WebP.' }, { status: 400 })
  }

  // Toda imagen se guarda en WebP de 1920 px como mucho (src/lib/images/convert.ts),
  // igual que las fotos de propiedades. Las newsletters no viajan por correo: su
  // Open Graph sale de /api/img en JPEG, así que WebP no limita a nadie.
  let webp: Buffer
  try {
    webp = await convertImageToWebp(Buffer.from(await file.arrayBuffer()))
  } catch (err) {
    console.error(JSON.stringify({ service: 'newsletter-media-webp-convert', error: err instanceof Error ? err.message : 'unknown' }))
    return NextResponse.json(
      { ok: false, error: 'No se pudo procesar la imagen. Verifica que el archivo no esté dañado.' },
      { status: 422 },
    )
  }

  const path = `${ctx.tenant_id}/${crypto.randomUUID()}.webp`

  // El Buffer va dentro de un Blob: en Vercel un Buffer como cuerpo se corrompe
  // (ver src/app/api/properties/media/route.ts).
  const { error } = await db.storage
    .from('newsletter-media')
    .upload(path, webpBlob(webp), { contentType: 'image/webp', upsert: false })
  if (error) {
    return NextResponse.json({ ok: false, error: `No se pudo subir la imagen: ${error.message}` }, { status: 500 })
  }

  const { data } = db.storage.from('newsletter-media').getPublicUrl(path)
  return NextResponse.json({ ok: true, url: data.publicUrl })
}
