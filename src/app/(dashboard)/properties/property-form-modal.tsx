'use client'

import { useState, useTransition } from 'react'
import Link from 'next/link'
import { unstable_rethrow } from 'next/navigation'
import { X, Upload, Globe, Sparkles, Trash2, Pencil } from 'lucide-react'
import type { Property, PropertyType, PropertyStatus } from '@/lib/data/properties'
import { createProperty, updateProperty, deleteProperty, deletePropertyMediaByUrls, deletePropertyFolder } from './actions'
import type { PropertyInput } from './actions'
import type { AiPropertyDraft } from './ai-actions'
import { FormSection } from '@/components/ui/form-section'
import { TYPE_LABELS, STATUS_CONFIG } from './property-labels'
import { Switch } from '@/components/ui/switch'
import { LANGUAGE_CONFIG, SUPPORTED_LANGUAGE_CODES } from '@/lib/config'
import { MAX_FILE_BYTES_PER_REQUEST } from '@/lib/uploads/limits'
import { mensajeArchivoGrande, postMedia, type UploadResult } from '@/lib/uploads/media-upload'
import { prepareImageForUpload } from '@/lib/uploads/prepare-image'
import { checkPropertyConsistency } from '@/lib/properties/consistency'
import {
  canRaisePhotoLimit, effectiveGalleryMax, GALLERY_HARD_MAX, photoLimitMessage, trimSelection,
} from '@/lib/subscriptions/photo-limit'
import {
  parseEmbedInput, commitEmbedDraft, replaceEmbedDraft, EMBED_PLACEMENTS, MAX_EMBEDS, EMPTY_EMBED_DRAFT,
  PLACEMENT_LABEL, PLACEMENT_HINT, PROVIDER_LABEL,
  type EmbedPlacement, type EmbedDraft,
} from '@/lib/services/property-embeds'

// Modal de crear/editar propiedad — extraído de properties-client para poder
// abrirlo también desde la página de detalle (/properties/[id]) sin volver a
// la lista. El caller lo monta condicionalmente; el estado se inicializa una
// sola vez desde props (editing | aiInit | vacío).

// Kebab-case slug from a free-text name (matches the server-side SLUG_RE).
function slugify(input: string): string {
  return input
    .normalize('NFD').replace(/[̀-ͯ]/g, '') // strip accents
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 120)
}

function splitLines(text: string): string[] {
  return text.split('\n').map(s => s.trim()).filter(Boolean)
}

// All media URLs referenced by a form — used to reconcile Storage on save/discard.
function mediaUrlsOf(f: PropertyInput): string[] {
  return [f.image_url, f.detail_pdf_url, ...(f.gallery ?? []), ...(f.floor_plans ?? [])]
    .filter((u): u is string => typeof u === 'string' && u.length > 0)
}

// Tope de planos (en sync con el Zod de actions.ts). El de la galería depende
// del plan: ver `galleryMax` y src/lib/subscriptions/photo-limit.ts.
const MAX_FLOOR_PLANS = 30

const EMPTY_FORM: PropertyInput = {
  address: '', city: null, mls_number: null,
  property_type: 'residential', list_price: null,
  bedrooms: null, sqft: null,
  year_built: null, status: 'available',
  external_url: null, notes: null, tenant_id: undefined,
  // Web listing
  name: null, slug: null, neighborhood: null, state: null,
  bathrooms_full: null, bathrooms_half: null,
  garage_spaces: null, lot_sqft: null,
  content_languages: ['en'], descriptions: {}, features_i18n: {},
  image_url: null, gallery: [], floor_plans: [],
  detail_pdf_url: null, web_embeds: [], published_to_web: false,
}

function formFromProperty(p: Property): PropertyInput {
  return {
    address:       p.address,
    city:          p.city,
    mls_number:    p.mlsNumber,
    property_type: p.propertyType,
    list_price:    p.listPrice,
    bedrooms:      p.bedrooms,
    sqft:          p.sqft,
    year_built:    p.yearBuilt,
    status:        p.status,
    external_url:  p.externalUrl,
    notes:         p.notes,
    tenant_id:     p.tenantId,
    name:            p.name,
    slug:            p.slug,
    neighborhood:    p.neighborhood,
    state:           p.state,
    bathrooms_full:  p.bathroomsFull,
    bathrooms_half:  p.bathroomsHalf,
    garage_spaces:   p.garageSpaces,
    lot_sqft:        p.lotSqft,
    content_languages: p.contentLanguages.length ? p.contentLanguages.slice(0, 3) : (Object.keys(p.descriptions).length ? Object.keys(p.descriptions).slice(0, 3) : ['en']),
    descriptions:      p.descriptions,
    features_i18n:     p.featuresI18n,
    image_url:       p.imageUrl,
    gallery:         p.gallery,
    floor_plans:     p.floorPlans,
    detail_pdf_url:  p.detailPdfUrl,
    web_embeds:      p.webEmbeds.map(e => ({ url: e.url, title: e.title, placement: e.placement })),
    published_to_web: p.publishedToWeb,
  }
}

export interface AiInit {
  draft:  AiPropertyDraft
  fields: string[]
}

interface Props {
  editing:       Property | null
  aiInit?:       AiInit | null
  initialError?: string | null
  tenants:       Array<{ id: string; name: string }>
  isSuperAdmin:  boolean
  allowDelete:   boolean
  /** Slugs de otras propiedades ya guardadas (decide la purga de carpeta al descartar un alta). */
  existingSlugs: string[]
  /** Tope de fotos de galería del plan (null = sin tope); la action vuelve a validar. */
  photoLimit:    number | null
  /** Sólo el owner ve el enlace para cambiar de plan. */
  canChangePlan: boolean
  onClose:       () => void
  onDeleted?:    () => void
}

export function PropertyFormModal({
  editing, aiInit, initialError, tenants, isSuperAdmin, allowDelete, existingSlugs,
  photoLimit, canChangePlan, onClose, onDeleted,
}: Props) {
  const editingId = editing?.id ?? null
  // Fotos de galería que esta propiedad puede tener: el tope del plan, o lo ya
  // guardado si era más (se conserva), nunca por encima del techo técnico.
  const galleryMax = effectiveGalleryMax(photoLimit, editing?.gallery.length ?? 0)
  // El plan es lo que limita (no el techo técnico): ahí tiene sentido su
  // mensaje y, si otro plan permite más, el enlace a cambiarlo.
  const planLimitNotice = photoLimit !== null && galleryMax < GALLERY_HARD_MAX ? photoLimitMessage(photoLimit) : null

  const [form, setForm] = useState<PropertyInput>(() => {
    if (editing) return formFromProperty(editing)
    if (aiInit) {
      const { descriptions, features_i18n, content_languages, ...scalar } = aiInit.draft
      return {
        ...EMPTY_FORM,
        ...scalar,
        content_languages: content_languages.length ? content_languages : ['es', 'en'],
        descriptions,
        features_i18n,
        tenant_id: isSuperAdmin ? (tenants[0]?.id ?? undefined) : undefined,
        published_to_web: false, // never auto-publish AI drafts
      }
    }
    return { ...EMPTY_FORM, tenant_id: isSuperAdmin ? (tenants[0]?.id ?? undefined) : undefined }
  })
  // Free-text mirrors of the features arrays (one item per line) for smooth typing.
  const [featuresText, setFeaturesText] = useState<Record<string, string>>(() => {
    const src = editing?.featuresI18n ?? aiInit?.draft.features_i18n ?? {}
    return Object.fromEntries(Object.entries(src).map(([l, arr]) => [l, (arr ?? []).join('\n')]))
  })
  const [formError, setFormError] = useState<string | null>(initialError ?? null)
  // Media model: files upload to Storage immediately on selection and their URL
  // goes straight into the form. Storage is reconciled at save/discard so files
  // that were removed (or uploaded then abandoned) don't linger.
  const [uploadingField, setUploadingField] = useState<string | null>(null)
  const [uploadProgress, setUploadProgress] = useState<{ done: number; total: number } | null>(null)
  const [sessionUrls, setSessionUrls] = useState<string[]>(() =>
    // El PDF de la IA ya está en Storage — se limpia si el borrador se descarta.
    aiInit?.draft.detail_pdf_url ? [aiInit.draft.detail_pdf_url] : [])
  const [initialUrls] = useState<string[]>(() => editing ? mediaUrlsOf(formFromProperty(editing)) : [])
  const [galleryNames, setGalleryNames] = useState<Set<string>>(new Set())
  const [floorNames, setFloorNames] = useState<Set<string>>(new Set())
  // Aviso junto a la galería cuando una selección se recortó por el tope.
  const [galleryNotice, setGalleryNotice] = useState<string | null>(null)
  const galleryCount = (form.gallery ?? []).length
  const galleryFull = galleryCount >= galleryMax
  // Slug is auto-derived from name until the user edits it by hand.
  const [slugTouched, setSlugTouched] = useState(() => !!editing || !!aiInit)
  // Fields prefilled by "Crear con IA" — flagged for review until the user edits them.
  const [aiFields, setAiFields] = useState<Set<string>>(() => new Set(aiInit?.fields ?? []))
  // Unsaved-changes tracking → confirm before an accidental outside-click close.
  const [dirty, setDirty] = useState(() => !!aiInit) // an unsaved AI draft counts as unsaved changes
  const [confirmingClose, setConfirmingClose] = useState(false)
  const [confirmingDelete, setConfirmingDelete] = useState(false)
  const [isPending, startTransition] = useTransition()

  // Fire-and-forget Storage cleanup; never blocks the UI.
  function fireDeleteMedia(urls: string[], tenantId?: string) {
    if (urls.length === 0) return
    void deletePropertyMediaByUrls(urls, tenantId ?? form.tenant_id)
  }

  // Discard: nothing was persisted, so this session's uploads must be removed
  // from Storage. For a brand-new property whose slug isn't already taken by an
  // existing property, its folder holds ONLY this session's uploads → purge the
  // whole folder. Otherwise only this session's tracked uploads are removed.
  function discardAndClose() {
    const isNew = editingId === null
    const slug = (form.slug ?? '').trim()
    const tenantId = form.tenant_id
    const urls = [...sessionUrls]
    const slugTakenByExisting = existingSlugs.includes(slug)

    onClose()

    if (isNew && slug && !slugTakenByExisting) {
      void deletePropertyFolder(slug, tenantId)
    } else {
      fireDeleteMedia(urls, tenantId)
    }
  }

  // Outside-click on the modal: confirm if there are unsaved changes, else close.
  function requestClose() {
    if (dirty) setConfirmingClose(true)
    else onClose()
  }

  // Clear a field's AI-review flag once the user edits it by hand.
  function clearAiFlag(key: string) {
    setAiFields(prev => {
      if (!prev.has(key)) return prev
      const next = new Set(prev)
      next.delete(key)
      return next
    })
  }

  // El borrador de embed vive AQUÍ y no dentro del campo: al guardar hay que
  // poder incorporarlo. Cuando era estado interno del componente, pegar y darle
  // a Guardar sin pulsar "Agregar embed" lo descartaba en silencio.
  const [embedDraft, setEmbedDraft] = useState<EmbedDraft>(EMPTY_EMBED_DRAFT)

  function updateEmbedDraft(next: EmbedDraft) {
    setEmbedDraft(next)
    if (next.raw.trim()) setDirty(true)
  }

  function setField<K extends keyof PropertyInput>(key: K, value: PropertyInput[K]) {
    setForm(prev => ({ ...prev, [key]: value }))
    clearAiFlag(key as string)
    setDirty(true)
  }

  // Amber-highlight fields the AI prefilled (until edited); plain otherwise.
  function fieldStyle(key: string, select = false): React.CSSProperties {
    const base = select ? selectStyle : inputStyle
    return aiFields.has(key)
      ? { ...base, borderColor: 'var(--gold-2)', boxShadow: '0 0 0 1px color-mix(in srgb, var(--gold-2) 40%, transparent)' }
      : base
  }

  // Name → slug auto-fill (only while the slug hasn't been hand-edited).
  function onNameChange(value: string) {
    setForm(prev => ({
      ...prev,
      name: value || null,
      slug: slugTouched ? prev.slug : (slugify(value) || null),
    }))
    clearAiFlag('name')
    setDirty(true)
  }

  // Uploads one file to Storage immediately and returns its result. This is a
  // plain fetch to a Route Handler, not a Server Action call: Server Actions
  // POST to the page route itself, which src/proxy.ts (the auth middleware)
  // intercepts — and passing a binary File through that layer corrupted the
  // upload. /api/* is excluded from the proxy matcher, so the route handler
  // receives the raw multipart body untouched.
  //
  // Vercel rechaza (413, texto plano) cualquier cuerpo de más de 4.5 MB antes de
  // que corra el handler, así que las fotos pesadas se reducen aquí, antes de
  // enviar, y los PDF que no caben se avisan sin gastar la subida. Ver
  // src/lib/uploads/limits.ts.
  async function uploadOne(file: File, kind: 'image' | 'pdf'): Promise<UploadResult> {
    let toSend = file
    if (kind === 'image') {
      const prepared = await prepareImageForUpload(file)
      if (!prepared.ok) return prepared
      toSend = prepared.file
    } else if (file.size > MAX_FILE_BYTES_PER_REQUEST) {
      return { ok: false, error: `${mensajeArchivoGrande(file.size)} Comprime el PDF e inténtalo de nuevo.` }
    }
    const fd = new FormData()
    fd.set('file', toSend)
    fd.set('kind', kind)
    if (form.tenant_id) fd.set('tenant_id', form.tenant_id)
    // Media is stored per-property under a folder named by the slug.
    fd.set('slug', form.slug ?? '')
    return postMedia('/api/properties/media', fd)
  }

  // Uploads the selected files right away and stores their URLs on the form.
  // Gallery/floor lists enforce a per-list cap and a same-name dedup guard.
  async function uploadFiles(
    files: FileList | null,
    kind: 'image' | 'pdf',
    target: 'image_url' | 'detail_pdf_url' | 'gallery' | 'floor_plans',
  ) {
    if (!files || files.length === 0) return
    if (!(form.slug ?? '').trim()) {
      setFormError('Agrega el nombre de la propiedad antes de subir archivos.')
      return
    }
    setFormError(null)
    const arr = Array.from(files)

    // ── Single slots: cover / PDF ──────────────────────────────────────────────
    if (target === 'image_url' || target === 'detail_pdf_url') {
      setUploadingField(target)
      try {
        const r = await uploadOne(arr[0], kind)
        if (!r.ok) { setFormError(r.error); return }
        // The previous value (session upload or saved URL) is reconciled on save.
        setField(target, r.url)
        setSessionUrls(prev => [...prev, r.url])
      } catch (err) {
        console.error('[properties] upload threw', err)
        setFormError('Ocurrió un error inesperado al subir el archivo. Intenta de nuevo.')
      } finally {
        setUploadingField(null)
      }
      return
    }

    // ── Lists: gallery / floor_plans ───────────────────────────────────────────
    const max = target === 'gallery' ? galleryMax : MAX_FLOOR_PLANS
    const namesState = target === 'gallery' ? galleryNames : floorNames
    const seen = new Set(namesState)
    const unique: File[] = []
    const dups: string[] = []
    for (const f of arr) {
      if (seen.has(f.name)) { dups.push(f.name); continue }
      seen.add(f.name)
      unique.push(f)
    }
    // Se recorta ANTES de subir: nada que no se pueda guardar llega a Storage.
    const { kept: toUpload, dropped } = trimSelection(unique, max - (form[target] ?? []).length)
    if (target === 'gallery') setGalleryNotice(null)

    const notes: string[] = []
    if (dups.length > 0) {
      notes.push(dups.length === 1
        ? `"${dups[0]}" ya está en la lista; no se agregó de nuevo.`
        : `${dups.length} imágenes repetidas se omitieron.`)
    }
    if (dropped > 0) {
      if (target === 'gallery') {
        const reason = planLimitNotice ?? `Máximo ${max} imágenes.`
        setGalleryNotice(toUpload.length > 0
          ? `${reason} Se subirán ${toUpload.length} de las ${unique.length} seleccionadas.`
          : reason)
      } else {
        notes.push(`Máximo ${max} planos.`)
      }
    }
    if (notes.length > 0) setFormError(notes.join(' '))
    if (toUpload.length === 0) return

    setUploadingField(target)
    setUploadProgress({ done: 0, total: toUpload.length })
    try {
      let done = 0
      const results = await Promise.all(toUpload.map(async f => {
        const r = await uploadOne(f, 'image')
        done += 1
        setUploadProgress({ done, total: toUpload.length })
        return r
      }))

      const urls: string[] = []
      const okNames: string[] = []
      let firstErr: string | null = null
      results.forEach((r, i) => {
        if (r.ok) { urls.push(r.url); okNames.push(toUpload[i].name) }
        else if (!firstErr) firstErr = r.error
      })
      if (firstErr) setFormError(firstErr)
      if (urls.length === 0) return

      const setNames = target === 'gallery' ? setGalleryNames : setFloorNames
      setNames(prev => { const n = new Set(prev); okNames.forEach(x => n.add(x)); return n })
      setForm(prev => ({ ...prev, [target]: [...(prev[target] ?? []), ...urls] }))
      setSessionUrls(prev => [...prev, ...urls])
      setDirty(true)
    } catch (err) {
      console.error('[properties] batch upload threw', err)
      setFormError('Ocurrió un error inesperado al subir los archivos. Intenta de nuevo.')
    } finally {
      setUploadingField(null)
      setUploadProgress(null)
    }
  }

  // If `url` was uploaded during THIS session (never persisted), delete it from
  // Storage the moment it's removed from the form — no orphan left behind if the
  // user later abandons the form. Previously-saved images are left untouched
  // (save-reconcile handles them) so cancelling an edit keeps them intact.
  function dropSessionUpload(url: string | null | undefined) {
    if (!url) return
    if (sessionUrls.includes(url) && !initialUrls.includes(url)) {
      setSessionUrls(prev => prev.filter(u => u !== url))
      fireDeleteMedia([url])
    }
  }

  function removeCover() { dropSessionUpload(form.image_url); setField('image_url', null) }
  function removePdf() { dropSessionUpload(form.detail_pdf_url); setField('detail_pdf_url', null) }

  // Remove a stored gallery/floor-plan URL from the form. Session uploads are
  // deleted from Storage immediately; saved images are reconciled on save.
  function removeFromArray(target: 'gallery' | 'floor_plans', url: string) {
    dropSessionUpload(url)
    if (target === 'gallery') setGalleryNotice(null)
    setForm(prev => ({ ...prev, [target]: (prev[target] ?? []).filter(u => u !== url) }))
    setDirty(true)
  }

  function submitForm() {
    setFormError(null)

    // Lo que quedó escrito en el campo de embeds entra ahora. Si no es válido,
    // el guardado se detiene con el motivo: perderlo callando fue el bug.
    const embeds = commitEmbedDraft(form.web_embeds ?? [], embedDraft)
    if (!embeds.ok) {
      setFormError(embeds.error)
      return
    }

    startTransition(async () => {
      // Características por idioma desde el texto libre (solo idiomas elegidos).
      const langs = form.content_languages ?? []
      const features_i18n: Record<string, string[]> = {}
      for (const l of langs) {
        const lines = splitLines(featuresText[l] ?? '')
        if (lines.length) features_i18n[l] = lines
      }
      const payload: PropertyInput = {
        ...form,
        content_languages: langs,
        features_i18n,
        web_embeds: embeds.embeds,
      }
      try {
        const result = editingId
          ? await updateProperty(editingId, payload)
          : await createProperty(payload)
        if (!result.ok) {
          setFormError(result.error)
          setConfirmingClose(false) // return to the form so the error is visible
          return
        }
        // Reconcile Storage: delete files that were saved before or uploaded
        // this session but are no longer referenced by the saved property.
        setForm(prev => ({ ...prev, web_embeds: embeds.embeds }))
        setEmbedDraft(EMPTY_EMBED_DRAFT)
        const finalUrls = mediaUrlsOf(payload)
        const orphans = [...new Set([...initialUrls, ...sessionUrls])].filter(u => !finalUrls.includes(u))
        fireDeleteMedia(orphans)
        onClose()
      } catch (err) {
        unstable_rethrow(err)
        console.error('[properties] save threw', err)
        const detail = err instanceof Error && err.message ? ` (${err.message})` : ''
        setFormError(`No se pudo guardar la propiedad. Intenta de nuevo.${detail}`)
        setConfirmingClose(false)
      }
    })
  }

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    submitForm()
  }

  function handleDelete() {
    if (!editingId) return
    setConfirmingDelete(false)
    startTransition(async () => {
      await deleteProperty(editingId)
      onDeleted?.()
      onClose()
    })
  }

  return (
    <>
      <div
        role="dialog"
        aria-modal="true"
        style={{
          position: 'fixed', inset: 0, zIndex: 50,
          background: 'color-mix(in srgb, var(--bg-base) 75%, transparent)',
          display: 'flex', alignItems: 'center', justifyContent: 'center',
          padding: '16px',
        }}
        onClick={e => { if (e.target === e.currentTarget) requestClose() }}
      >
        <div style={{
          background: 'var(--bg-surface)',
          border: '1px solid var(--border-subtle)',
          borderRadius: '12px',
          padding: '28px',
          width: '100%',
          maxWidth: '560px',
          maxHeight: '90vh',
          overflowY: 'auto',
        }}>
          {/* Modal header */}
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '24px' }}>
            <h2 style={{ fontSize: '16px', fontWeight: 500, color: 'var(--text-primary)', margin: 0 }}>
              {editingId ? 'Editar propiedad' : 'Nueva propiedad'}
            </h2>
            <button
              onClick={discardAndClose}
              style={{
                background: 'none', border: 'none', cursor: 'pointer',
                color: 'var(--text-muted)', padding: '4px',
                display: 'flex', alignItems: 'center',
              }}
            >
              <X size={16} />
            </button>
          </div>

          <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
            {aiFields.size > 0 && (
              <div style={{
                display: 'flex', alignItems: 'flex-start', gap: '8px',
                fontSize: '12px', color: 'var(--text-secondary)',
                background: 'color-mix(in srgb, var(--gold-2) 10%, transparent)', border: '1px solid color-mix(in srgb, var(--gold-2) 40%, transparent)',
                borderRadius: '8px', padding: '10px 12px',
              }}>
                <Sparkles size={14} color="var(--gold-2)" style={{ flexShrink: 0, marginTop: '1px' }} />
                <span>
                  Prellenado con IA desde el PDF. Los campos resaltados en dorado son sugerencias —
                  revísalos y corrige antes de guardar. La publicación en web queda desactivada hasta que confirmes.
                </span>
              </div>
            )}
            <FormSection title="Básico" first>
            {/* Tenant selector — super_admin only */}
            {isSuperAdmin && !editingId && tenants.length > 0 && (
              <label style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                <span style={{ fontSize: '11px', fontWeight: 500, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.06em' }}>
                  Tenant *
                </span>
                <select
                  value={form.tenant_id ?? ''}
                  onChange={e => setField('tenant_id', e.target.value || undefined)}
                  required
                  style={selectStyle}
                >
                  <option value="">Selecciona un tenant…</option>
                  {tenants.map(t => (
                    <option key={t.id} value={t.id}>{t.name}</option>
                  ))}
                </select>
              </label>
            )}

            {/* Address */}
            <label style={labelStyle}>
              <span style={labelTextStyle}>Dirección *</span>
              <input
                type="text"
                value={form.address}
                onChange={e => setField('address', e.target.value)}
                placeholder="123 Main St"
                required
                style={fieldStyle('address')}
              />
            </label>

            {/* City + MLS */}
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
              <label style={labelStyle}>
                <span style={labelTextStyle}>Ciudad</span>
                <input
                  type="text"
                  value={form.city ?? ''}
                  onChange={e => setField('city', e.target.value || null)}
                  placeholder="Ej. Ciudad"
                  style={fieldStyle('city')}
                />
              </label>
              <label style={labelStyle}>
                <span style={labelTextStyle}>MLS #</span>
                <input
                  type="text"
                  value={form.mls_number ?? ''}
                  onChange={e => setField('mls_number', e.target.value || null)}
                  placeholder="10234567"
                  style={fieldStyle('mls_number')}
                />
              </label>
            </div>

            {/* Type + Status */}
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
              <label style={labelStyle}>
                <span style={labelTextStyle}>Tipo *</span>
                <select
                  value={form.property_type}
                  onChange={e => setField('property_type', e.target.value as PropertyType)}
                  required
                  style={fieldStyle('property_type', true)}
                >
                  {Object.entries(TYPE_LABELS).map(([v, l]) => (
                    <option key={v} value={v}>{l}</option>
                  ))}
                </select>
              </label>
              <label style={labelStyle}>
                <span style={labelTextStyle}>Estado</span>
                <select
                  value={form.status}
                  onChange={e => setField('status', e.target.value as PropertyStatus)}
                  style={selectStyle}
                >
                  {Object.entries(STATUS_CONFIG).map(([v, s]) => (
                    <option key={v} value={v}>{s.label}</option>
                  ))}
                </select>
              </label>
            </div>
            </FormSection>

            <FormSection title="Precio y especificaciones">
            {/* Price + Year */}
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
              <label style={labelStyle}>
                <span style={labelTextStyle}>Precio de lista ($)</span>
                <input
                  type="number"
                  min={0}
                  step="any"
                  value={form.list_price ?? ''}
                  onChange={e => setField('list_price', e.target.value ? Number(e.target.value) : null)}
                  placeholder="350000"
                  style={fieldStyle('list_price')}
                />
              </label>
              <label style={labelStyle}>
                <span style={labelTextStyle}>Año de construcción</span>
                <input
                  type="number"
                  step="any"
                  value={form.year_built ?? ''}
                  onChange={e => setField('year_built', e.target.value ? Number(e.target.value) : null)}
                  placeholder="2005"
                  style={fieldStyle('year_built')}
                />
              </label>
            </div>

            {/* Bedrooms + Bathrooms (full / half) */}
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: '12px' }}>
              <label style={labelStyle}>
                <span style={labelTextStyle}>Habitaciones</span>
                <input
                  type="number"
                  min={0}
                  max={50}
                  step={1}
                  value={form.bedrooms ?? ''}
                  onChange={e => setField('bedrooms', e.target.value ? Number(e.target.value) : null)}
                  placeholder="3"
                  style={fieldStyle('bedrooms')}
                />
              </label>
              <label style={labelStyle}>
                <span style={labelTextStyle}>Baños completos</span>
                <input
                  type="number"
                  min={0}
                  max={50}
                  step={1}
                  value={form.bathrooms_full ?? ''}
                  onChange={e => setField('bathrooms_full', e.target.value ? Number(e.target.value) : null)}
                  placeholder="2"
                  style={fieldStyle('bathrooms_full')}
                />
              </label>
              <label style={labelStyle}>
                <span style={labelTextStyle}>Medios baños</span>
                <input
                  type="number"
                  min={0}
                  max={10}
                  step={1}
                  value={form.bathrooms_half ?? ''}
                  onChange={e => setField('bathrooms_half', e.target.value ? Number(e.target.value) : null)}
                  placeholder="1"
                  style={fieldStyle('bathrooms_half')}
                />
              </label>
            </div>

            {/* Sqft + Lot + Garage */}
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: '12px' }}>
              <label style={labelStyle}>
                <span style={labelTextStyle}>Sqft (interior)</span>
                <input
                  type="number"
                  min={0}
                  max={1000000}
                  step={1}
                  value={form.sqft ?? ''}
                  onChange={e => setField('sqft', e.target.value ? Number(e.target.value) : null)}
                  placeholder="1800"
                  style={fieldStyle('sqft')}
                />
              </label>
              <label style={labelStyle}>
                <span style={labelTextStyle}>Lote (sqft)</span>
                <input
                  type="number"
                  min={0}
                  step={1}
                  value={form.lot_sqft ?? ''}
                  onChange={e => setField('lot_sqft', e.target.value ? Number(e.target.value) : null)}
                  placeholder="6000"
                  style={fieldStyle('lot_sqft')}
                />
              </label>
              <label style={labelStyle}>
                <span style={labelTextStyle}>Garaje (autos)</span>
                <input
                  type="number"
                  min={0}
                  max={50}
                  step={1}
                  value={form.garage_spaces ?? ''}
                  onChange={e => setField('garage_spaces', e.target.value ? Number(e.target.value) : null)}
                  placeholder="2"
                  style={fieldStyle('garage_spaces')}
                />
              </label>
            </div>
            </FormSection>

            <FormSection title="Contenido web" description="Se muestra en el sitio público. Obligatorio solo si publicas la propiedad.">
            {/* Name + slug */}
            <label style={labelStyle}>
              <span style={labelTextStyle}>Nombre de la propiedad</span>
              <input
                type="text"
                value={form.name ?? ''}
                onChange={e => onNameChange(e.target.value)}
                placeholder="Oakmont Manor"
                style={fieldStyle('name')}
              />
            </label>
            <label style={labelStyle}>
              <span style={labelTextStyle}>Slug (URL: /houses/&lt;slug&gt;)</span>
              <input
                type="text"
                value={form.slug ?? ''}
                onChange={e => { setSlugTouched(true); setField('slug', e.target.value || null) }}
                placeholder="oakmont-manor"
                style={fieldStyle('slug')}
              />
            </label>

            {/* Neighborhood + State */}
            <div style={{ display: 'grid', gridTemplateColumns: '2fr 1fr', gap: '12px' }}>
              <label style={labelStyle}>
                <span style={labelTextStyle}>Vecindario</span>
                <input
                  type="text"
                  value={form.neighborhood ?? ''}
                  onChange={e => setField('neighborhood', e.target.value || null)}
                  placeholder="Ej. barrio o subdivisión"
                  style={fieldStyle('neighborhood')}
                />
              </label>
              <label style={labelStyle}>
                <span style={labelTextStyle}>Estado</span>
                <input
                  type="text"
                  value={form.state ?? ''}
                  onChange={e => setField('state', e.target.value || null)}
                  placeholder="VA"
                  style={fieldStyle('state')}
                />
              </label>
            </div>

            {/* Idiomas del contenido (máx 3) + descripción y características por idioma */}
            <div style={labelStyle}>
              <span style={labelTextStyle}>Idiomas de la descripción (máx 3)</span>
              <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap', marginTop: '2px' }}>
                {SUPPORTED_LANGUAGE_CODES.map(l => {
                  const on = (form.content_languages ?? []).includes(l)
                  const atMax = (form.content_languages ?? []).length >= 3
                  return (
                    <button
                      key={l}
                      type="button"
                      disabled={!on && atMax}
                      onClick={() => {
                        const cur = form.content_languages ?? []
                        const next = on ? cur.filter(x => x !== l) : [...cur, l]
                        setField('content_languages', next)
                      }}
                      style={{
                        padding: '5px 10px', fontSize: '12px', fontWeight: 500, cursor: (!on && atMax) ? 'default' : 'pointer', borderRadius: '999px',
                        background: on ? 'color-mix(in srgb, var(--gold-2) 15%, transparent)' : 'transparent',
                        border: `1px solid ${on ? 'var(--gold-2)' : 'var(--border-subtle)'}`,
                        color: on ? 'var(--gold-2)' : 'var(--text-muted)',
                        opacity: (!on && atMax) ? 0.4 : 1,
                      }}
                    >
                      {LANGUAGE_CONFIG[l].label}
                    </button>
                  )
                })}
              </div>
            </div>

            {(form.content_languages ?? []).map(l => (
              <div key={l} style={{ border: '1px solid var(--border-subtle)', borderRadius: '10px', padding: '14px', display: 'flex', flexDirection: 'column', gap: '12px', background: 'var(--bg-elevated)' }}>
                <div style={{ fontSize: '12px', fontWeight: 600, color: 'var(--gold-2)', letterSpacing: '0.04em' }}>
                  {LANGUAGE_CONFIG[l as keyof typeof LANGUAGE_CONFIG]?.label ?? l}
                </div>
                <label style={labelStyle}>
                  <span style={labelTextStyle}>Descripción</span>
                  <textarea
                    value={form.descriptions?.[l] ?? ''}
                    onChange={e => { setField('descriptions', { ...(form.descriptions ?? {}), [l]: e.target.value }); clearAiFlag('descriptions') }}
                    rows={4}
                    placeholder="Bienvenido a…"
                    style={{ ...fieldStyle('descriptions'), resize: 'vertical', minHeight: '88px' }}
                  />
                </label>
                <label style={labelStyle}>
                  <span style={labelTextStyle}>Características — una por línea</span>
                  <textarea
                    value={featuresText[l] ?? ''}
                    onChange={e => { setFeaturesText(prev => ({ ...prev, [l]: e.target.value })); clearAiFlag('features_i18n'); setDirty(true) }}
                    rows={4}
                    placeholder={'Cocina renovada\nGaraje para dos autos\nPisos de madera'}
                    style={{ ...fieldStyle('features_i18n'), resize: 'vertical', minHeight: '88px' }}
                  />
                </label>
              </div>
            ))}
            </FormSection>

            <FormSection title="Multimedia" description="Cada archivo se sube al seleccionarlo. Acepta JPG, PNG, WebP, GIF, AVIF, BMP, TIFF y PDF. Las imágenes se reducen y convierten a WebP automáticamente, sin importar su peso; los PDF y GIF no pueden pasar de 4 MB.">
            {/* Cover image */}
            <div style={labelStyle}>
              <span style={labelTextStyle}>Imagen de portada</span>
              {form.image_url && (
                <div style={mediaRowStyle}>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={form.image_url} alt="Portada" style={thumbStyle} />
                  <a href={form.image_url} target="_blank" rel="noopener noreferrer" style={mediaLinkStyle}>Ver</a>
                  <button type="button" onClick={removeCover} style={mediaRemoveStyle}>
                    <X size={13} />
                  </button>
                </div>
              )}
              <UploadButton
                label={form.image_url ? 'Reemplazar portada' : 'Subir portada'}
                busy={uploadingField === 'image_url'}
                accept="image/*"
                onFiles={files => uploadFiles(files, 'image', 'image_url')}
              />
            </div>

            {/* Gallery */}
            <div style={labelStyle}>
              <span style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', gap: '8px' }}>
                <span style={labelTextStyle}>Galería</span>
                <span style={{ fontSize: '11px', color: galleryFull ? 'var(--text-secondary)' : 'var(--text-muted)' }}>
                  {galleryCount} de {galleryMax} fotos
                </span>
              </span>
              {(form.gallery ?? []).length > 0 && (
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px' }}>
                  {(form.gallery ?? []).map(url => (
                    <div key={url} style={{ position: 'relative' }}>
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={url} alt="" style={thumbStyle} />
                      <button type="button" onClick={() => removeFromArray('gallery', url)} style={thumbRemoveStyle}>
                        <X size={11} />
                      </button>
                    </div>
                  ))}
                </div>
              )}
              <UploadButton
                label={galleryFull ? 'Límite de fotos alcanzado' : 'Agregar imágenes'}
                busy={uploadingField === 'gallery'}
                disabled={galleryFull}
                progress={uploadingField === 'gallery' ? uploadProgress : null}
                accept="image/*"
                multiple
                onFiles={files => uploadFiles(files, 'image', 'gallery')}
              />
              {(galleryNotice || (galleryFull && planLimitNotice)) && (
                <div role="status" style={{ fontSize: '12px', color: 'var(--text-secondary)' }}>
                  {galleryNotice ?? planLimitNotice}
                  {canChangePlan && planLimitNotice && canRaisePhotoLimit(photoLimit) && (
                    <>
                      {' '}
                      {/* Pestaña nueva: salir del modal perdería lo no guardado. */}
                      <Link href="/settings?tab=cuenta" target="_blank" rel="noopener noreferrer" style={mediaLinkStyle}>
                        Cambiar de plan
                      </Link>
                    </>
                  )}
                </div>
              )}
            </div>

            {/* Floor plans */}
            <div style={labelStyle}>
              <span style={labelTextStyle}>Planos</span>
              {(form.floor_plans ?? []).length > 0 && (
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px' }}>
                  {(form.floor_plans ?? []).map(url => (
                    <div key={url} style={{ position: 'relative' }}>
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={url} alt="" style={thumbStyle} />
                      <button type="button" onClick={() => removeFromArray('floor_plans', url)} style={thumbRemoveStyle}>
                        <X size={11} />
                      </button>
                    </div>
                  ))}
                </div>
              )}
              <UploadButton
                label="Agregar planos"
                busy={uploadingField === 'floor_plans'}
                progress={uploadingField === 'floor_plans' ? uploadProgress : null}
                accept="image/*"
                multiple
                onFiles={files => uploadFiles(files, 'image', 'floor_plans')}
              />
            </div>

            {/* Detail PDF */}
            <div style={labelStyle}>
              <span style={labelTextStyle}>PDF de detalles</span>
              {form.detail_pdf_url && (
                <div style={mediaRowStyle}>
                  <a href={form.detail_pdf_url} target="_blank" rel="noopener noreferrer" style={mediaLinkStyle}>
                    Ver PDF
                  </a>
                  <button type="button" onClick={removePdf} style={mediaRemoveStyle}>
                    <X size={13} />
                  </button>
                </div>
              )}
              <UploadButton
                label={form.detail_pdf_url ? 'Reemplazar PDF' : 'Subir PDF'}
                busy={uploadingField === 'detail_pdf_url'}
                accept="application/pdf"
                onFiles={files => uploadFiles(files, 'pdf', 'detail_pdf_url')}
              />
            </div>
            </FormSection>

            <FormSection title="Recorridos y video" description="Pega el código que te da el botón de compartir del proveedor, o su enlace. Se admiten Zillow 3D Home, Matterport, iGuide, YouTube, Vimeo y Google Maps.">
              <EmbedsField
                value={form.web_embeds ?? []}
                onChange={next => setField('web_embeds', next)}
                draft={embedDraft}
                onDraftChange={updateEmbedDraft}
              />
            </FormSection>

            <FormSection title="Publicación">
            <div style={{ display: 'flex', alignItems: 'flex-start', gap: '12px' }}>
              <Switch
                checked={form.published_to_web ?? false}
                onChange={next => setField('published_to_web', next)}
                aria-label="Publicar en la web"
              />
              <span>
                <span style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '13px', fontWeight: 500, color: 'var(--text-primary)' }}>
                  <Globe size={13} /> Publicar en la web
                </span>
                <span style={{ display: 'block', fontSize: '12px', color: 'var(--text-muted)', marginTop: '2px' }}>
                  Al activarlo, la propiedad aparece en el sitio público. Requiere nombre, slug,
                  vecindario, estado, ambas descripciones y una imagen de portada.
                </span>
              </span>
            </div>
            </FormSection>

            <FormSection title="Enlaces y notas">
            {/* External URL */}
            <label style={labelStyle}>
              <span style={labelTextStyle}>Enlace externo (MLS / Zillow / etc.)</span>
              <input
                type="url"
                value={form.external_url ?? ''}
                onChange={e => setField('external_url', e.target.value || null)}
                placeholder="https://…"
                style={inputStyle}
              />
            </label>

            {/* Notes */}
            <label style={labelStyle}>
              <span style={labelTextStyle}>Notas internas</span>
              <textarea
                value={form.notes ?? ''}
                onChange={e => setField('notes', e.target.value || null)}
                rows={3}
                placeholder="Observaciones para el equipo…"
                style={{ ...inputStyle, resize: 'vertical', minHeight: '72px' }}
              />
            </label>
            </FormSection>

            {/* Coherencia ficha ↔ texto. Aviso, no bloqueo: la persona decide
                cuál de los dos está bien (ver lib/properties/consistency.ts). */}
            {(() => {
              const warnings = checkPropertyConsistency(
                {
                  year_built: form.year_built, sqft: form.sqft, bedrooms: form.bedrooms,
                  bathrooms_full: form.bathrooms_full, garage_spaces: form.garage_spaces,
                },
                [...Object.values(form.descriptions ?? {}), ...Object.values(featuresText)],
              )
              if (warnings.length === 0) return null
              return (
                <div role="status" style={{
                  fontSize: '12px', lineHeight: 1.5, color: 'var(--text-primary)',
                  background: 'color-mix(in srgb, var(--gold-2) 10%, transparent)',
                  border: '1px solid color-mix(in srgb, var(--gold-2) 30%, transparent)',
                  borderRadius: '6px', padding: '8px 12px',
                }}>
                  <strong>Revisa antes de guardar:</strong> la ficha y el texto no coinciden.
                  <ul style={{ margin: '4px 0 0', paddingLeft: '18px' }}>
                    {warnings.map(w => (
                      <li key={w.field}>
                        {w.label}: la ficha dice <strong>{w.value ?? 0}</strong>, el texto dice “{w.snippet}”.
                      </li>
                    ))}
                  </ul>
                </div>
              )
            })()}

            {/* Error */}
            {formError && (
              <div style={{
                fontSize: '12px', color: 'var(--alert)',
                background: 'color-mix(in srgb, var(--alert) 10%, transparent)', borderRadius: '6px', padding: '8px 12px',
              }}>
                {formError}
              </div>
            )}

            {/* Actions */}
            <div style={{ display: 'flex', gap: '8px', justifyContent: 'flex-end', marginTop: '8px' }}>
              {editingId && allowDelete && (
                <button
                  type="button"
                  onClick={() => setConfirmingDelete(true)}
                  style={{
                    marginRight: 'auto', display: 'inline-flex', alignItems: 'center', gap: '6px',
                    padding: '8px 14px', fontSize: '13px', fontWeight: 500,
                    background: 'transparent', color: 'var(--alert)',
                    borderRadius: '8px', border: '1px solid color-mix(in srgb, var(--alert) 30%, transparent)', cursor: 'pointer',
                  }}
                >
                  <Trash2 size={13} /> Eliminar
                </button>
              )}
              <button
                type="button"
                onClick={discardAndClose}
                style={{
                  padding: '8px 16px', fontSize: '13px', fontWeight: 500,
                  background: 'var(--bg-elevated)', color: 'var(--text-secondary)',
                  borderRadius: '8px', border: '1px solid var(--border-subtle)', cursor: 'pointer',
                }}
              >
                Cancelar
              </button>
              <button className="btn btn-primary"
                type="submit"
                disabled={isPending}
              >
                {isPending ? 'Guardando…' : editingId ? 'Guardar cambios' : 'Agregar propiedad'}
              </button>
            </div>
          </form>
        </div>
      </div>

      {/* ── Unsaved-changes confirmation (accidental outside-click) ───────────── */}
      {confirmingClose && (
        <div
          style={{
            position: 'fixed', inset: 0, zIndex: 60,
            background: 'color-mix(in srgb, var(--bg-base) 75%, transparent)',
            display: 'flex', alignItems: 'center', justifyContent: 'center',
            padding: '16px',
          }}
          onClick={e => { if (e.target === e.currentTarget) setConfirmingClose(false) }}
        >
          <div style={{
            background: 'var(--bg-surface)',
            border: '1px solid var(--border-subtle)',
            borderRadius: '12px',
            padding: '28px',
            width: '100%',
            maxWidth: '420px',
          }}>
            <h2 style={{ fontSize: '15px', fontWeight: 500, color: 'var(--text-primary)', marginBottom: '8px' }}>
              Tienes cambios sin guardar
            </h2>
            <p style={{ fontSize: '13px', color: 'var(--text-muted)', marginBottom: '20px' }}>
              ¿Quieres guardar los cambios de esta propiedad antes de cerrar?
            </p>
            <div style={{ display: 'flex', gap: '8px', justifyContent: 'flex-end', flexWrap: 'wrap' }}>
              <button
                onClick={() => setConfirmingClose(false)}
                style={{
                  padding: '8px 16px', fontSize: '13px', fontWeight: 500,
                  background: 'var(--bg-elevated)', color: 'var(--text-secondary)',
                  borderRadius: '8px', border: '1px solid var(--border-subtle)', cursor: 'pointer',
                }}
              >
                Seguir editando
              </button>
              <button
                onClick={discardAndClose}
                style={{
                  padding: '8px 16px', fontSize: '13px', fontWeight: 500,
                  background: 'var(--bg-elevated)', color: 'var(--alert)',
                  borderRadius: '8px', border: '1px solid var(--border-subtle)', cursor: 'pointer',
                }}
              >
                Descartar
              </button>
              <button className="btn btn-primary"
                onClick={submitForm}
                disabled={isPending}
              >
                {isPending ? 'Guardando…' : 'Guardar cambios'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── Delete confirmation ──────────────────────────────────────────────── */}
      {confirmingDelete && editing && (
        <div
          style={{
            position: 'fixed', inset: 0, zIndex: 60,
            background: 'color-mix(in srgb, var(--bg-base) 75%, transparent)',
            display: 'flex', alignItems: 'center', justifyContent: 'center',
            padding: '16px',
          }}
          onClick={e => { if (e.target === e.currentTarget) setConfirmingDelete(false) }}
        >
          <div style={{
            background: 'var(--bg-surface)',
            border: '1px solid var(--border-subtle)',
            borderRadius: '12px',
            padding: '28px',
            width: '100%',
            maxWidth: '400px',
          }}>
            <h2 style={{ fontSize: '15px', fontWeight: 500, color: 'var(--text-primary)', marginBottom: '8px' }}>
              Eliminar propiedad
            </h2>
            <p style={{ fontSize: '13px', color: 'var(--text-muted)', marginBottom: '20px' }}>
              ¿Eliminar <strong style={{ color: 'var(--text-primary)' }}>{editing.address}</strong>? Esta acción no se puede deshacer.
            </p>
            <div style={{ display: 'flex', gap: '8px', justifyContent: 'flex-end' }}>
              <button
                onClick={() => setConfirmingDelete(false)}
                style={{
                  padding: '8px 16px', fontSize: '13px', fontWeight: 500,
                  background: 'var(--bg-elevated)', color: 'var(--text-secondary)',
                  borderRadius: '8px', border: '1px solid var(--border-subtle)', cursor: 'pointer',
                }}
              >
                Cancelar
              </button>
              <button className="btn btn-danger-solid"
                onClick={handleDelete}
                disabled={isPending}
              >
                {isPending ? 'Eliminando…' : 'Eliminar'}
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  )
}

// ─── Upload button ─────────────────────────────────────────────────────────────
// A styled file picker that delegates the selected files to the parent's upload
// handler. Resets its input value so re-selecting the same file still fires.

interface UploadButtonProps {
  label:    string
  busy:     boolean
  /** Deshabilitado sin estar subiendo (p. ej. galería llena). */
  disabled?: boolean
  progress?: { done: number; total: number } | null
  accept:   string
  multiple?: boolean
  onFiles:  (files: FileList | null) => void
}

function UploadButton({ label, busy, disabled = false, progress, accept, multiple = false, onFiles }: UploadButtonProps) {
  const busyLabel = progress && progress.total > 0
    ? `Subiendo ${progress.done}/${progress.total} (${Math.round((progress.done / progress.total) * 100)}%)`
    : 'Subiendo…'
  return (
    <label
      style={{
        display: 'inline-flex', alignItems: 'center', gap: '6px', alignSelf: 'flex-start',
        padding: '7px 14px', fontSize: '12px', fontWeight: 500,
        background: 'var(--bg-elevated)', color: 'var(--text-secondary)',
        border: '1px solid var(--border-subtle)', borderRadius: '8px',
        cursor: busy || disabled ? 'default' : 'pointer', opacity: busy || disabled ? 0.6 : 1,
      }}
      aria-disabled={busy || disabled || undefined}
    >
      <Upload size={13} />
      {busy ? busyLabel : label}
      <input
        type="file"
        accept={accept}
        multiple={multiple}
        disabled={busy || disabled}
        onChange={e => { onFiles(e.target.files); e.target.value = '' }}
        style={{ display: 'none' }}
      />
    </label>
  )
}

// ─── Embeds de terceros ──────────────────────────────────────────────────────
// El agente pega el snippet del proveedor; aquí se valida con el MISMO parser
// que usa la server action, así el error aparece al agregar y no al guardar. Lo
// que se guarda es la url, nunca el HTML (ver src/lib/services/property-embeds).

type EmbedRow = NonNullable<PropertyInput['web_embeds']>[number]

function EmbedsField({ value, onChange, draft, onDraftChange }: {
  value: EmbedRow[]
  onChange: (next: EmbedRow[]) => void
  draft: EmbedDraft
  onDraftChange: (next: EmbedDraft) => void
}) {
  const [error, setError] = useState<string | null>(null)
  const [editingIndex, setEditingIndex] = useState<number | null>(null)
  const [editError, setEditError] = useState<string | null>(null)

  const { raw, title, placement } = draft
  const full = value.length >= MAX_EMBEDS

  function updateRow(index: number, patch: Partial<EmbedRow>) {
    onChange(value.map((embed, i) => i === index ? { ...embed, ...patch } : embed))
    setEditError(null)
  }

  function finishEditing(index: number) {
    const embed = value[index]
    if (!embed) { setEditingIndex(null); return }

    const result = replaceEmbedDraft(value, index, {
      raw: embed.url,
      title: embed.title ?? '',
      placement: embed.placement,
    })
    if (!result.ok) { setEditError(result.error); return }

    onChange(result.embeds)
    setEditingIndex(null)
    setEditError(null)
  }

  // Agregar sigue existiendo para encadenar varios y ver el proveedor al vuelo,
  // pero ya no es obligatorio: al guardar, lo que quede aquí se incorpora igual.
  function add() {
    const parsed = parseEmbedInput(raw)
    if (!parsed.ok) { setError(parsed.error); return }
    if (value.some(e => e.url === parsed.url)) { setError('Ese embed ya está agregado.'); return }
    onChange([...value, { url: parsed.url, title: title.trim() || null, placement }])
    onDraftChange(EMPTY_EMBED_DRAFT)
    setError(null)
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
      {value.length > 0 && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
          {value.map((embed, i) => {
            const parsed = parseEmbedInput(embed.url)
            const editing = editingIndex === i
            return (
              <div
                key={i}
                style={{
                  ...mediaRowStyle,
                  alignItems: editing ? 'stretch' : 'center',
                  flexDirection: editing ? 'column' : 'row',
                  justifyContent: 'space-between',
                  border: '1px solid var(--border-subtle)', borderRadius: '8px',
                  padding: '9px 12px', background: 'var(--bg-elevated)', gap: '10px',
                }}
              >
                {editing ? (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '10px', width: '100%' }}>
                    <label style={labelStyle}>
                      <span style={labelTextStyle}>Código o enlace</span>
                      <textarea
                        value={embed.url}
                        onChange={e => updateRow(i, { url: e.target.value })}
                        rows={3}
                        style={{ ...inputStyle, resize: 'vertical', minHeight: '72px', fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace', fontSize: '12px' }}
                      />
                    </label>
                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: '12px' }}>
                      <label style={labelStyle}>
                        <span style={labelTextStyle}>Dónde se muestra</span>
                        <select
                          value={embed.placement}
                          onChange={e => updateRow(i, { placement: e.target.value as EmbedPlacement })}
                          style={selectStyle}
                        >
                          {EMBED_PLACEMENTS.map(p => (
                            <option key={p} value={p}>{PLACEMENT_LABEL[p]} — {PLACEMENT_HINT[p].toLowerCase()}</option>
                          ))}
                        </select>
                      </label>
                      <label style={labelStyle}>
                        <span style={labelTextStyle}>Título (opcional)</span>
                        <input
                          type="text"
                          value={embed.title ?? ''}
                          onChange={e => updateRow(i, { title: e.target.value })}
                          maxLength={120}
                          style={inputStyle}
                        />
                      </label>
                    </div>
                    {editError && <span style={{ fontSize: '12px', color: 'var(--alert)' }}>{editError}</span>}
                  </div>
                ) : (
                  <span style={{ minWidth: 0 }}>
                    <span style={{ display: 'block', fontSize: '12px', fontWeight: 600, color: 'var(--text-primary)' }}>
                      {embed.title || (parsed.ok ? PROVIDER_LABEL[parsed.provider] : 'Embed')}
                      <span style={{ fontWeight: 400, color: 'var(--text-muted)' }}> · {PLACEMENT_LABEL[embed.placement]}</span>
                    </span>
                    <span style={{ display: 'block', fontSize: '11px', color: 'var(--text-muted)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      {embed.url}
                    </span>
                  </span>
                )}
                <span style={{ display: 'flex', alignItems: 'center', justifyContent: 'flex-end', gap: '8px', flexShrink: 0 }}>
                  {parsed.ok && <a href={parsed.url} target="_blank" rel="noopener noreferrer" style={mediaLinkStyle}>Ver</a>}
                  {editing ? (
                    <button type="button" onClick={() => finishEditing(i)} style={{ ...mediaLinkButtonStyle, color: 'var(--gold-2)' }}>
                      Listo
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => { setEditingIndex(i); setEditError(null) }}
                      style={{ ...mediaRemoveStyle, color: 'var(--gold-2)' }}
                      aria-label="Editar embed"
                      title="Editar embed"
                    >
                      <Pencil size={12} />
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => { onChange(value.filter((_, j) => j !== i)); setEditingIndex(null); setEditError(null) }}
                    style={mediaRemoveStyle}
                    aria-label="Quitar embed"
                  >
                    <X size={13} />
                  </button>
                </span>
              </div>
            )
          })}
        </div>
      )}

      {full ? (
        <span style={{ fontSize: '12px', color: 'var(--text-muted)' }}>
          Llegaste al máximo de {MAX_EMBEDS} embeds. Quita uno para agregar otro.
        </span>
      ) : (
        <>
          <label style={labelStyle}>
            <span style={labelTextStyle}>Código o enlace</span>
            <textarea
              value={raw}
              onChange={e => { onDraftChange({ ...draft, raw: e.target.value }); setError(null) }}
              rows={3}
              placeholder={'<iframe src="https://www.zillow.com/view-imx/…"></iframe>'}
              style={{ ...inputStyle, resize: 'vertical', minHeight: '72px', fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace', fontSize: '12px' }}
            />
          </label>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: '12px' }}>
            <label style={labelStyle}>
              <span style={labelTextStyle}>Dónde se muestra</span>
              <select
                value={placement}
                onChange={e => onDraftChange({ ...draft, placement: e.target.value as EmbedPlacement })}
                style={selectStyle}
              >
                {EMBED_PLACEMENTS.map(p => (
                  <option key={p} value={p}>{PLACEMENT_LABEL[p]} — {PLACEMENT_HINT[p].toLowerCase()}</option>
                ))}
              </select>
            </label>
            <label style={labelStyle}>
              <span style={labelTextStyle}>Título (opcional)</span>
              <input
                type="text"
                value={title}
                onChange={e => onDraftChange({ ...draft, title: e.target.value })}
                maxLength={120}
                placeholder="Recorrido 3D — planta baja"
                style={inputStyle}
              />
            </label>
          </div>

          {error && (
            <span style={{ fontSize: '12px', color: 'var(--alert)' }}>{error}</span>
          )}

          <button
            type="button"
            onClick={add}
            disabled={!raw.trim()}
            style={{
              alignSelf: 'flex-start', padding: '8px 14px', fontSize: '12px', fontWeight: 600,
              borderRadius: '8px', border: '1px solid var(--border-subtle)',
              background: 'var(--bg-elevated)', color: 'var(--text-primary)',
              cursor: raw.trim() ? 'pointer' : 'not-allowed', opacity: raw.trim() ? 1 : 0.5,
            }}
          >
            Agregar embed
          </button>

          <span style={{ fontSize: '11px', color: 'var(--text-muted)' }}>
            Si guardas con algo escrito aquí, se agrega solo.
          </span>
        </>
      )}
    </div>
  )
}

// ─── Shared style tokens ──────────────────────────────────────────────────────

const labelStyle: React.CSSProperties = { display: 'flex', flexDirection: 'column', gap: '6px' }
const labelTextStyle: React.CSSProperties = {
  fontSize: '11px', fontWeight: 500, color: 'var(--text-muted)',
  textTransform: 'uppercase', letterSpacing: '0.06em',
}
const inputStyle: React.CSSProperties = {
  background: 'var(--bg-elevated)', border: '1px solid var(--border-subtle)',
  borderRadius: '8px', padding: '8px 12px', fontSize: '13px',
  color: 'var(--text-primary)', width: '100%', boxSizing: 'border-box',
  outline: 'none',
}
const selectStyle: React.CSSProperties = { ...inputStyle, cursor: 'pointer' }

const thumbStyle: React.CSSProperties = {
  width: '56px', height: '56px', objectFit: 'cover', borderRadius: '8px',
  border: '1px solid var(--border-subtle)', display: 'block',
}
const thumbRemoveStyle: React.CSSProperties = {
  position: 'absolute', top: '-6px', right: '-6px',
  width: '18px', height: '18px', borderRadius: '50%', border: 'none', cursor: 'pointer',
  background: 'var(--alert)', color: 'var(--bg-base)',
  display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 0,
}
const mediaRowStyle: React.CSSProperties = {
  display: 'flex', alignItems: 'center', gap: '10px',
}
const mediaLinkStyle: React.CSSProperties = {
  fontSize: '12px', color: 'var(--gold-1)', textDecoration: 'none',
}
const mediaLinkButtonStyle: React.CSSProperties = {
  padding: 0, border: 'none', background: 'transparent', cursor: 'pointer',
  fontSize: '12px', fontFamily: 'inherit',
}
const mediaRemoveStyle: React.CSSProperties = {
  padding: '4px', borderRadius: '6px', border: 'none', cursor: 'pointer',
  background: 'var(--bg-elevated)', color: 'var(--alert)',
  display: 'flex', alignItems: 'center',
}
