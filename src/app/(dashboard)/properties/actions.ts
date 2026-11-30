'use server'

import { z } from 'zod'
import { revalidatePath, updateTag } from 'next/cache'
import { createAdminClient } from '@/lib/supabase/admin'
import { getCurrentTenantContext } from '@/lib/auth/tenant-context'
import { assertCanWriteProperty, resolveTargetTenant } from '@/lib/auth/guards'
import { MEDIA_BUCKET, sanitizeSlugFolder, objectPathFromPublicUrl } from '@/lib/services/property-media'
import { SUPPORTED_LANGUAGE_CODES } from '@/lib/config'
import {
  parseEmbedInput, toPropertyEmbeds, EMBED_PLACEMENTS, MAX_EMBEDS, MAX_EMBED_URL,
} from '@/lib/services/property-embeds'
import { assertEntitlement } from '@/lib/subscriptions/entitlements-server'
import { getPhotoLimit } from '@/lib/subscriptions/photo-limit-server'
import { allowedGalleryCount, photoLimitMessage } from '@/lib/subscriptions/photo-limit'
import { columns } from '@/lib/supabase/columns'
import { hostedTag } from '@/lib/hosted-cache'

// http(s)-only URL, empty string tolerated (normalized to null before insert).
const httpUrl = z
  .string()
  .trim()
  .max(500)
  .refine(
    (u) => u === '' || /^https?:\/\//i.test(u),
    'La URL debe comenzar con http:// o https://',
  )

// kebab-case: lowercase alphanumerics separated by single hyphens.
const SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/
const RESERVED_PROPERTY_SLUGS = new Set(['rsvp'])

const PropertySchema = z
  .object({
    // ── Internal / core ────────────────────────────────────────────────────────
    address:       z.string().trim().min(1, 'La dirección es obligatoria').max(300),
    city:          z.string().trim().max(100).optional().nullable(),
    mls_number:    z.string().trim().max(50).optional().nullable(),
    property_type: z.enum(['residential', 'condo', 'townhouse', 'land', 'commercial', 'multifamily']),
    list_price:    z.number().nonnegative().optional().nullable(),
    bedrooms:      z.number().int().nonnegative().max(50).optional().nullable(),
    sqft:          z.number().int().nonnegative().max(1000000).optional().nullable(),
    year_built:    z.number().int().optional().nullable(),
    status:        z.enum(['available', 'in_process', 'sold']).default('available'),
    external_url:  httpUrl.optional().nullable(),
    notes:         z.string().trim().max(2000).optional().nullable(),
    tenant_id:     z.string().optional(), // super_admin picks tenant

    // ── Web listing (migration 045) ─────────────────────────────────────────────
    name:           z.string().trim().max(200).optional().nullable(),
    slug:           z
      .string()
      .trim()
      .max(120)
      .refine((s) => s === '' || SLUG_RE.test(s), 'Slug inválido: usa minúsculas, números y guiones')
      // /web/<tenant>/rsvp/<token> es la página del RSVP de open houses: una
      // propiedad con ese slug quedaría inalcanzable.
      .refine((s) => !RESERVED_PROPERTY_SLUGS.has(s), 'Ese slug está reservado; elige otro')
      .optional()
      .nullable(),
    neighborhood:   z.string().trim().max(200).optional().nullable(),
    state:          z.string().trim().max(100).optional().nullable(),
    bathrooms_full: z.number().int().nonnegative().max(50).optional().nullable(),
    bathrooms_half: z.number().int().nonnegative().max(10).optional().nullable(),
    garage_spaces:  z.number().int().nonnegative().max(50).optional().nullable(),
    lot_sqft:       z.number().int().nonnegative().max(100000000).optional().nullable(),
    // ── Contenido multi-idioma (máx 3, migración 063) ───────────────────────────
    // content_languages: idiomas elegidos; descriptions/features_i18n keyed por
    // código de idioma. description_es/en y features_es/en se derivan de aquí
    // (se mantienen para compat con la web externa).
    content_languages: z.array(z.enum(SUPPORTED_LANGUAGE_CODES as [string, ...string[]])).max(3).optional().default([]),
    descriptions:      z.record(z.string(), z.string().trim().max(5000)).optional().default({}),
    features_i18n:     z.record(z.string(), z.array(z.string().trim().min(1).max(300)).max(30)).optional().default({}),
    image_url:      httpUrl.optional().nullable(),
    gallery:        z.array(httpUrl.min(1)).max(60).optional().default([]),
    floor_plans:    z.array(httpUrl.min(1)).max(30).optional().default([]),
    detail_pdf_url: httpUrl.optional().nullable(),
    // ── Embeds de terceros (migración 113) ──────────────────────────────────────
    // El cliente manda lo que el agente pegó; el proveedor NO viaja, se deriva
    // aquí. La url se revalida en el superRefine contra la lista blanca: que el
    // formulario ya la haya validado no la hace de fiar.
    web_embeds: z
      .array(z.object({
        url:       z.string().trim().min(1).max(MAX_EMBED_URL * 4),
        title:     z.string().trim().max(120).optional().nullable(),
        placement: z.enum(EMBED_PLACEMENTS),
      }))
      .max(MAX_EMBEDS, `Máximo ${MAX_EMBEDS} embeds por propiedad`)
      .optional()
      .default([]),
    published_to_web: z.boolean().optional().default(false),
  })
  .superRefine((data, ctx) => {
    // Los embeds se validan siempre, publicada o no: una url que no pasa la
    // lista blanca no debe llegar a la base en ningún caso.
    ;(data.web_embeds ?? []).forEach((embed, i) => {
      const parsed = parseEmbedInput(embed.url)
      if (!parsed.ok) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, message: parsed.error, path: ['web_embeds', i, 'url'] })
      }
    })

    // Web-required fields are only mandatory when the property is published.
    if (!data.published_to_web) return
    const requireField = (field: string, value: unknown, message: string) => {
      if (value === null || value === undefined || (typeof value === 'string' && value.trim() === '')) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, message, path: [field] })
      }
    }
    requireField('name', data.name, 'El nombre es obligatorio para publicar en la web')
    requireField('slug', data.slug, 'El slug es obligatorio para publicar en la web')
    requireField('neighborhood', data.neighborhood, 'El vecindario es obligatorio para publicar en la web')
    requireField('state', data.state, 'El estado es obligatorio para publicar en la web')
    requireField('image_url', data.image_url, 'La imagen de portada es obligatoria para publicar')
    // Al menos un idioma de contenido, y cada idioma elegido con descripción.
    if ((data.content_languages ?? []).length === 0) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'Elige al menos un idioma para la descripción', path: ['content_languages'] })
    }
    for (const lang of data.content_languages ?? []) {
      if (!(data.descriptions?.[lang] ?? '').trim()) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, message: `Falta la descripción en ${lang.toUpperCase()} para publicar`, path: ['descriptions'] })
      }
    }
  })

export type PropertyInput = z.infer<typeof PropertySchema>

// Maps validated input → the shared property column set (everything except
// tenant_id and authorship, which the create path sets separately). Empty
// strings collapse to null; bathrooms is derived from the full/half split so the
// legacy numeric column stays coherent (full + 0.5 × half).
type ParsedProperty = z.infer<typeof PropertySchema>

function toColumns(data: ParsedProperty) {
  const nz = (v: string | null | undefined) => {
    const t = (v ?? '').trim()
    return t === '' ? null : t
  }
  const full = data.bathrooms_full ?? null
  const half = data.bathrooms_half ?? null
  const bathrooms =
    full === null && half === null ? null : (full ?? 0) + 0.5 * (half ?? 0)

  // Contenido i18n: se guarda solo para los idiomas elegidos y no vacíos.
  const langs = [...new Set(data.content_languages ?? [])].slice(0, 3)
  const descriptions: Record<string, string> = {}
  const featuresI18n: Record<string, string[]> = {}
  for (const l of langs) {
    const d = (data.descriptions?.[l] ?? '').trim()
    if (d) descriptions[l] = d
    const f = (data.features_i18n?.[l] ?? []).map(x => x.trim()).filter(Boolean)
    if (f.length) featuresI18n[l] = f
  }

  return {
    address:          data.address,
    city:             nz(data.city),
    mls_number:       nz(data.mls_number),
    property_type:    data.property_type,
    list_price:       data.list_price ?? null,
    bedrooms:         data.bedrooms ?? null,
    bathrooms,
    sqft:             data.sqft ?? null,
    year_built:       data.year_built ?? null,
    status:           data.status,
    external_url:     nz(data.external_url),
    notes:            nz(data.notes),
    // Web listing
    name:             nz(data.name),
    slug:             nz(data.slug),
    neighborhood:     nz(data.neighborhood),
    state:            nz(data.state),
    bathrooms_full:   full,
    bathrooms_half:   half,
    garage_spaces:    data.garage_spaces ?? null,
    lot_sqft:         data.lot_sqft ?? null,
    // i18n (fuente de verdad) + mirror es/en para la web externa.
    content_languages: langs,
    descriptions:      descriptions,
    features_i18n:     featuresI18n,
    description_en:    descriptions['en'] ?? null,
    description_es:    descriptions['es'] ?? null,
    features_en:       featuresI18n['en'] ?? [],
    features_es:       featuresI18n['es'] ?? [],
    image_url:        nz(data.image_url),
    gallery:          data.gallery ?? [],
    floor_plans:      data.floor_plans ?? [],
    detail_pdf_url:   nz(data.detail_pdf_url),
    // Guarda la url que devolvió el parser, no la que pegó el agente, y deriva
    // el proveedor del host. Lo que llega del navegador nunca decide qué se
    // embebe: es el mismo normalizador que usa la lectura.
    web_embeds:       toPropertyEmbeds(data.web_embeds ?? []),
    published_to_web: data.published_to_web ?? false,
  }
}

// ── Invalidación del catálogo público ────────────────────────────────────────
// /web/<tenant> y sus fichas se sirven cacheadas (perfil `hosted`, 5 minutos).
// Sin esta llamada, el cliente publica o corrige una propiedad y no la ve en su
// web hasta que expire la ventana — y eso destruye la confianza mucho más de lo
// que gana en velocidad. El plazo deja de ser el mecanismo de frescura y pasa a
// ser solo el techo para lo que cambie fuera de la app.
//
// updateTag y no revalidateTag: quien guarda suele abrir su web justo después,
// y tiene que ver su cambio, no la copia anterior. El tag es por tenant, así
// que cubre el catálogo y TODAS sus fichas —también la URL vieja de una
// propiedad que cambió de slug o se despublicó— sin tirar el caché de los demás.
function expirePublicCatalog(tenantId: string) {
  updateTag(hostedTag.web(tenantId))
}

// ── Tope de fotos por plan ───────────────────────────────────────────────────
// Cuenta sólo `gallery`. Permitido = máx(tope del plan, fotos ya guardadas):
// una propiedad que ya lo superaba conserva sus fotos y sólo se bloquea añadir.
// Si el guardado no añade por encima de lo guardado no hace falta leer el plan.
// El `.max(60)` del esquema sigue como techo técnico. Ver
// src/lib/subscriptions/photo-limit.ts.
async function assertGalleryWithinPlan(
  tenantId: string,
  isSuperAdmin: boolean,
  galleryCount: number,
  savedCount: number,
): Promise<{ ok: false; error: string } | null> {
  if (galleryCount <= savedCount) return null
  const limit = await getPhotoLimit(tenantId, isSuperAdmin)
  const allowed = allowedGalleryCount(limit, savedCount)
  if (limit === null || allowed === null || galleryCount <= allowed) return null
  return { ok: false, error: photoLimitMessage(limit) }
}

const UPDATE_GUARD_COLUMNS = columns('properties', ['tenant_id', 'created_by_user_id', 'published_to_web', 'gallery'])

export async function createProperty(
  input: PropertyInput,
): Promise<{ ok: true; id: string } | { ok: false; error: string }> {
  const ctx = await getCurrentTenantContext()

  const parsed = PropertySchema.safeParse(input)
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? 'Datos inválidos' }
  }

  const targetTenant = resolveTargetTenant(ctx, parsed.data.tenant_id)
  if (typeof targetTenant !== 'string') return { ok: false, error: targetTenant.error }

  const db = createAdminClient()

  const photoDenied = await assertGalleryWithinPlan(
    targetTenant, ctx.role === 'super_admin', (parsed.data.gallery ?? []).length, 0,
  )
  if (photoDenied) return photoDenied

  // Una propiedad nueva puede crearse sin publicar sin importar el modo de
  // facturación; el tope (plan y modo degradado) solo se evalúa si nace ya publicada.
  if (parsed.data.published_to_web) {
    const capDenied = await assertEntitlement(targetTenant, 'publishProperty', { isSuperAdmin: ctx.role === 'super_admin' })
    if (capDenied) return capDenied
  }

  // Resolve authorship: agent → their agent record; owner → look up linked agent
  // record by user_id (e.g. Adriana is both login user and agent-adriana);
  // super_admin → no individual author.
  let created_by_agent_id: string | null = null
  let created_by_user_id: string | null = null

  if (ctx.role === 'agent') {
    created_by_agent_id = ctx.agent_id
    created_by_user_id  = ctx.user_id
  } else if (ctx.role === 'agent_owner') {
    created_by_user_id = ctx.user_id
    const { data: linked } = await db
      .from('agents')
      .select('id')
      .eq('user_id', ctx.user_id)
      .eq('tenant_id', targetTenant)
      .maybeSingle()
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    created_by_agent_id = (linked as any)?.id ?? null
  }
  // super_admin: both remain null

  const { data, error } = await db
    .from('properties')
    .insert({
      tenant_id:          targetTenant,
      created_by_agent_id,
      created_by_user_id,
      ...toColumns(parsed.data),
    })
    .select('id')
    .single()

  if (error) return { ok: false, error: slugError(error.message) }

  revalidatePath('/properties')
  expirePublicCatalog(targetTenant)
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  return { ok: true, id: (data as any).id as string }
}

export async function updateProperty(
  id: string,
  input: PropertyInput,
): Promise<{ ok: true } | { ok: false; error: string }> {
  const ctx = await getCurrentTenantContext()

  const parsed = PropertySchema.safeParse(input)
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? 'Datos inválidos' }
  }

  const db = createAdminClient()

  // La misma lectura trae la galería guardada (tope de fotos). Fuera del
  // super_admin, que opera sobre cualquier tenant, se filtra también por el
  // tenant del contexto: una propiedad ajena ni siquiera se lee.
  let existingQuery = db
    .from('properties')
    .select(UPDATE_GUARD_COLUMNS)
    .eq('id', id)
  if (ctx.role !== 'super_admin' && ctx.tenant_id) existingQuery = existingQuery.eq('tenant_id', ctx.tenant_id)
  const { data: existing } = await existingQuery.maybeSingle()

  if (!existing) return { ok: false, error: 'Propiedad no encontrada' }

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const existingRow = existing as any
  const denial = assertCanWriteProperty(ctx, {
    tenant_id:          existingRow.tenant_id as string,
    created_by_user_id: existingRow.created_by_user_id ?? null,
  })
  if (denial) return denial

  const savedGallery = Array.isArray(existingRow.gallery) ? (existingRow.gallery as unknown[]).length : 0
  const photoDenied = await assertGalleryWithinPlan(
    existingRow.tenant_id as string, ctx.role === 'super_admin', (parsed.data.gallery ?? []).length, savedGallery,
  )
  if (photoDenied) return photoDenied

  // El tope solo se evalúa cuando la propiedad PASA a publicarse en este
  // guardado. Una propiedad que ya estaba publicada y se sigue editando (o que
  // se está despublicando) no debe bloquearse — solo se limita la publicación
  // nueva.
  const wasPublished = existingRow.published_to_web === true
  if (parsed.data.published_to_web && !wasPublished) {
    const capDenied = await assertEntitlement(existingRow.tenant_id as string, 'publishProperty', { isSuperAdmin: ctx.role === 'super_admin' })
    if (capDenied) return capDenied
  }

  // Con el tenant de la fila leída (y ya autorizada): también acota al
  // super_admin, que opera sobre el tenant de la propiedad.
  const { error } = await db
    .from('properties')
    .update({
      ...toColumns(parsed.data),
      updated_at: new Date().toISOString(),
    })
    .eq('id', id)
    .eq('tenant_id', existingRow.tenant_id as string)

  if (error) return { ok: false, error: slugError(error.message) }

  revalidatePath('/properties')
  expirePublicCatalog(existingRow.tenant_id as string)
  return { ok: true }
}

export async function deleteProperty(
  id: string,
): Promise<{ ok: true } | { ok: false; error: string }> {
  const ctx = await getCurrentTenantContext()
  const db = createAdminClient()

  // Como en updateProperty: fuera del super_admin, una propiedad de otro tenant
  // ni siquiera se lee.
  let existingQuery = db
    .from('properties')
    .select('tenant_id, created_by_user_id, slug, image_url, gallery, floor_plans, detail_pdf_url')
    .eq('id', id)
  if (ctx.role !== 'super_admin' && ctx.tenant_id) existingQuery = existingQuery.eq('tenant_id', ctx.tenant_id)
  const { data: existing } = await existingQuery.maybeSingle()

  if (!existing) return { ok: false, error: 'Propiedad no encontrada' }

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const existingRow = existing as any
  const denial = assertCanWriteProperty(ctx, {
    tenant_id:          existingRow.tenant_id as string,
    created_by_user_id: existingRow.created_by_user_id ?? null,
  })
  if (denial) return denial

  const { error } = await db
    .from('properties')
    .delete()
    .eq('id', id)
    .eq('tenant_id', existingRow.tenant_id as string)

  if (error) return { ok: false, error: error.message }

  // Best-effort: remove the property's images/PDF and its slug folder from Storage.
  await removePropertyMedia(
    db,
    existingRow.tenant_id as string,
    existingRow.slug as string | null,
    [
      existingRow.image_url,
      ...((existingRow.gallery ?? []) as unknown[]),
      ...((existingRow.floor_plans ?? []) as unknown[]),
      existingRow.detail_pdf_url,
    ],
  )

  revalidatePath('/properties')
  expirePublicCatalog(existingRow.tenant_id as string)
  return { ok: true }
}

// Translates the (tenant_id, slug) unique-index violation into a friendly
// message; passes any other DB error through unchanged.
function slugError(message: string): string {
  if (/properties_tenant_slug_key|duplicate key/i.test(message)) {
    return 'Ya existe otra propiedad con ese slug. Usa uno distinto.'
  }
  return message
}

// ── Media ─────────────────────────────────────────────────────────────────────
// Upload lives in a Route Handler (src/app/api/properties/media/route.ts), not a
// Server Action — see that file for why. Constants/helpers shared with it live in
// src/lib/services/property-media.ts.

// Removes every stored file a property references, plus anything left in its
// slug folder. Best-effort — failures are logged, never thrown.
async function removePropertyMedia(
  db: ReturnType<typeof createAdminClient>,
  tenantId: string,
  slug: string | null | undefined,
  urls: unknown[],
): Promise<void> {
  const bucket = db.storage.from(MEDIA_BUCKET)
  const paths = new Set<string>()

  // Referenced files (robust to slug renames / legacy paths).
  for (const url of urls) {
    const p = objectPathFromPublicUrl(url)
    if (p) paths.add(p)
  }

  // Everything still sitting in the property's slug folder.
  const folder = sanitizeSlugFolder(slug)
  if (folder) {
    const prefix = `${tenantId}/${folder}`
    const { data: list } = await bucket.list(prefix, { limit: 1000 })
    for (const obj of list ?? []) paths.add(`${prefix}/${obj.name}`)
  }

  if (paths.size === 0) return
  const { error } = await bucket.remove([...paths])
  if (error) {
    console.error(JSON.stringify({ service: 'delete-property-media', tenant_id: tenantId, error: error.message }))
  }
}

// Deletes an entire property media folder (every file under
// `<tenant>/<slug>/`). Used when a brand-new property is abandoned: its folder
// holds only this session's uploads, so purging the whole folder cleans up even
// files that weren't tracked in the client's session list (e.g. an upload the
// tab was closed on). The CALLER must ensure the slug is not shared with an
// existing property — this action does not check that, it just empties the
// folder. Tenant-scoped and best-effort.
export async function deletePropertyFolder(
  slug: string,
  tenantId?: string,
): Promise<{ ok: true }> {
  const ctx = await getCurrentTenantContext()
  const resolved = resolveTargetTenant(ctx, tenantId)
  const tenantFolder = typeof resolved === 'string' ? resolved : null
  if (!tenantFolder) return { ok: true }

  const folder = sanitizeSlugFolder(slug)
  if (!folder) return { ok: true }

  const db = createAdminClient()
  const prefix = `${tenantFolder}/${folder}`
  const { data: list } = await db.storage.from(MEDIA_BUCKET).list(prefix, { limit: 1000 })
  const paths = (list ?? []).map(obj => `${prefix}/${obj.name}`)
  if (paths.length === 0) return { ok: true }

  const { error } = await db.storage.from(MEDIA_BUCKET).remove(paths)
  if (error) {
    console.error(JSON.stringify({ service: 'delete-property-folder', tenant_id: tenantFolder, folder, error: error.message }))
  }
  return { ok: true }
}

// Deletes specific media objects by their public URLs. Used to reconcile
// Storage when the form is saved (removed files) or discarded (files uploaded
// during the session but never persisted). Scoped to the caller's tenant folder
// so a user can only delete media within their own tenant. Best-effort.
export async function deletePropertyMediaByUrls(
  urls: string[],
  tenantId?: string,
): Promise<{ ok: true }> {
  const ctx = await getCurrentTenantContext()
  const resolved = resolveTargetTenant(ctx, tenantId)
  const tenantFolder = typeof resolved === 'string' ? resolved : null
  if (!tenantFolder) return { ok: true }

  const paths: string[] = []
  for (const url of urls) {
    const p = objectPathFromPublicUrl(url)
    // Security: only allow deleting within the caller's tenant folder.
    if (p && p.startsWith(`${tenantFolder}/`)) paths.push(p)
  }
  if (paths.length === 0) return { ok: true }

  const db = createAdminClient()
  const { error } = await db.storage.from(MEDIA_BUCKET).remove(paths)
  if (error) {
    console.error(JSON.stringify({ service: 'delete-property-media-urls', tenant_id: tenantFolder, error: error.message }))
  }
  return { ok: true }
}
