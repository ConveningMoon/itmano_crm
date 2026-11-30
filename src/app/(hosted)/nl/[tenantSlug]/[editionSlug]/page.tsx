import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import Link from 'next/link'
import Image from 'next/image'
import { ArrowLeft } from 'lucide-react'
import { cacheLife, cacheTag } from 'next/cache'
import {
  getPublicTenant, getPublicEdition, getPublicNewsletterPaths, getPublicNewsletterChannel,
  getTenantCanonicalTemplate, getEditionSiblings,
} from '../shared'
import { formatDataAsOf, formatEditionDate } from '../nl-format'
import { EditionByline } from '../edition-byline'
import { pal, WRAP, DISPLAY, Masthead, Footer } from '../nl-chrome'
import { renderNewsletterHtml } from '@/lib/newsletters/render'
import { editionCanonicalUrl, editionAlternates } from '@/lib/newsletters/canonical'
import { SubscribeForm } from '../subscribe-form'
import { EditionViewBeacon } from './edition-view-beacon'
import { EditionJsonLd } from './edition-jsonld'
import { alMenosUnParametro, hostedTag } from '@/lib/hosted-cache'
import { imageRouteUrl } from '@/lib/images/image-route'

// instant = false a propósito: la página espera sus params fuera de un
// <Suspense> para poder responder 404 de verdad. Los slugs que lista
// generateStaticParams salen prerenderizados igual; uno nuevo se renderiza en
// su primera visita y queda cacheado desde ahí, como el ISR al que sustituye.
export const instant = false

// Lectura pública de una edición — news.itmano.com/<tenant-slug>/<edición>.
// La edición cuelga directamente del tenant: ya no hay serie de por medio.

// getPublicNewsletterPaths ya trae exactamente esta forma.
export async function generateStaticParams() {
  return alMenosUnParametro(await getPublicNewsletterPaths(), ['tenantSlug', 'editionSlug'])
}

type Params = Promise<{ tenantSlug: string; editionSlug: string }>

/**
 * Canonical y hreflang de una edición. Extraído para no calcularlos dos veces
 * a mano: Next invoca `generateMetadata` y el componente de página por
 * separado, así que las dos LLAMADAS son inevitables, pero la lógica de cada
 * una vive sólo aquí.
 */
async function seoDeLaEdicion(args: {
  tenantId: string
  tenantSlug: string
  editionSlug: string
  translationGroupId: string | null
}): Promise<{ canonical: string; languages: Record<string, string> }> {
  const [template, siblings] = await Promise.all([
    getTenantCanonicalTemplate(args.tenantId),
    getEditionSiblings(args.tenantId, args.translationGroupId),
  ])
  const canonical = editionCanonicalUrl({
    tenantSlug: args.tenantSlug, editionSlug: args.editionSlug, template,
  })
  const languages = editionAlternates({ tenantSlug: args.tenantSlug, template, siblings })
  return { canonical, languages }
}

/**
 * Todo lo que la edición lee de la base, en UNA entrada de caché: la comparten
 * generateMetadata y la página, así que el canonical y el hreflang también se
 * calculan una sola vez. Cacheada — mismo razonamiento que la portada.
 */
async function loadEdition(tenantSlug: string, editionSlug: string) {
  'use cache'
  cacheLife('hosted')
  const tenant = await getPublicTenant(tenantSlug)
  if (!tenant) return { tenant: null, edition: null } as const
  cacheTag(hostedTag.nl(tenant.id))
  const edition = await getPublicEdition(tenant.id, editionSlug)
  if (!edition) return { tenant, edition: null } as const

  // El formulario de suscripción vive también aquí, no sólo en la portada
  // (hallazgo de la revisión): sin esto, quien llega directo a una edición
  // por un enlace compartido nunca ve dónde suscribirse, y edition_id nunca
  // se escribe — el conteo de suscriptores por edición se quedaba en cero
  // para siempre. Mismo `SubscribeForm` que la portada, con `editionId` para
  // que la atribución (getNewsletterStats/aggregateStats) sepa qué edición
  // captó al lector.
  const [channel, seo] = await Promise.all([
    getPublicNewsletterChannel(tenant.id),
    seoDeLaEdicion({
      tenantId: tenant.id, tenantSlug, editionSlug,
      translationGroupId: edition.translation_group_id,
    }),
  ])
  return { tenant, edition, channel, seo } as const
}

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
  const { tenantSlug, editionSlug } = await params
  const data = await loadEdition(tenantSlug, editionSlug)
  if (!data.tenant) return { title: 'Página no disponible' }
  if (!data.edition) return { title: 'Edición no disponible' }
  const { tenant, edition } = data
  const { canonical, languages } = data.seo

  return {
    title: `${edition.title} — ${tenant.name}`,
    description: edition.dek ?? `La newsletter de ${tenant.name}`,
    alternates: {
      canonical,
      ...(Object.keys(languages).length > 0 ? { languages } : {}),
    },
    openGraph: {
      type: 'article',
      title: edition.title,
      ...(edition.dek ? { description: edition.dek } : {}),
      url: canonical,
      // Absoluta, 1280 px y JPEG: WhatsApp, Facebook y LinkedIn no siempre
      // muestran WebP y algunos rechazan imágenes pesadas. El marcador
      // estático (`/itmano_banner.webp`) no es de Storage: queda relativo y se
      // resuelve contra metadataBase, como antes.
      images: [{
        url: imageRouteUrl(edition.cover_image_url, 1280, { absolute: true, format: 'jpeg' })
          ?? edition.cover_image_url,
      }],
      ...(edition.published_at ? { publishedTime: edition.published_at } : {}),
      // Las dos firmas cuando las hay: Open Graph acepta varios autores y la
      // edición puede llevar persona, agencia o ambas (113).
      ...(() => {
        const autores = [edition.author_name, edition.author_org_name]
          .map(a => a?.trim()).filter(Boolean) as string[]
        return autores.length > 0 ? { authors: autores } : {}
      })(),
    },
  }
}

export default async function PublicNewsletterEditionPage({ params }: { params: Params }) {
  const { tenantSlug, editionSlug } = await params
  const data = await loadEdition(tenantSlug, editionSlug)
  // Sin contenido parseable (jsonb roto o vacío) la edición no es renderizable:
  // mejor 404 que pintarla a medias. parseNewsletterContent ya corrió dentro
  // de getPublicEdition (shared.ts) — aquí sólo se comprueba el resultado.
  if (!data.tenant || !data.edition) notFound()
  const { tenant, edition, channel } = data
  if (!edition.content) notFound()
  const { canonical } = data.seo

  const P = pal(tenant.primary_color || '#C9A96E')
  // Único caller server-side de renderNewsletterHtml para esta página: el HTML
  // que produce ya viene con todo texto de usuario/IA escapado (render.ts,
  // Task 7) — es lo que hace seguro el dangerouslySetInnerHTML de abajo.
  const html = renderNewsletterHtml(edition.content, edition.sources)

  return (
    <div style={{ background: P.paper, color: P.ink, minHeight: '100vh' }}>
      <EditionJsonLd edition={edition} tenant={tenant} canonicalUrl={canonical} />
      <EditionViewBeacon editionId={edition.id} />
      <style>{`
        .nl-article h2 { font-size: 22px; font-weight: 700; letter-spacing: -0.01em; color: ${P.ink}; margin: 36px 0 14px; }
        .nl-article h3 { font-size: 18px; font-weight: 700; letter-spacing: -0.01em; color: ${P.ink}; margin: 28px 0 12px; }
        .nl-article p { font-size: 16px; color: ${P.textSoft}; line-height: 1.8; margin: 0 0 18px; }
        .nl-article ul, .nl-article ol { font-size: 16px; color: ${P.textSoft}; line-height: 1.8; margin: 0 0 18px; padding-left: 22px; }
        .nl-article li { margin-bottom: 6px; }
        .nl-article figure { margin: 0 0 24px; }
        .nl-article img { width: 100%; border-radius: 14px; display: block; }
        .nl-article figcaption { font-size: 12px; color: ${P.textFaint}; margin-top: 8px; text-align: center; }
        .nl-article blockquote { margin: 0 0 24px; padding: 4px 0 4px 20px; border-left: 3px solid ${P.accent}; font-style: italic; color: ${P.ink}; font-size: 18px; line-height: 1.6; }
        .nl-article cite { display: block; margin-top: 8px; font-size: 12px; color: ${P.textFaint}; font-style: normal; }
        .nl-callout { display: block; margin: 0 0 20px; padding: 16px 18px; border-radius: 12px; font-size: 14.5px; line-height: 1.7; }
        .nl-callout-info { background: rgba(91,142,201,0.08); border: 1px solid rgba(91,142,201,0.25); color: ${P.ink}; }
        .nl-callout-warning { background: rgba(201,169,110,0.1); border: 1px solid rgba(201,169,110,0.3); color: ${P.ink}; }
        .nl-stat { display: flex; flex-direction: column; gap: 2px; margin: 0 0 20px; padding: 16px 18px; background: ${P.paperAlt}; border-radius: 12px; }
        .nl-stat-value { font-size: 30px; font-weight: 800; color: ${P.accent}; letter-spacing: -0.01em; }
        .nl-stat-label { font-size: 13px; color: ${P.textFaint}; }
        .nl-sources { margin-top: 32px; padding-top: 20px; border-top: 1px solid ${P.line}; }
        .nl-sources h2 { font-size: 11px; text-transform: uppercase; letter-spacing: 0.1em; color: ${P.textFaint}; margin: 0 0 12px; font-weight: 700; }
        .nl-sources ol { font-size: 13px; color: ${P.textSoft}; padding-left: 20px; margin: 0; line-height: 1.7; }
        .nl-sources a { color: ${P.accent}; }
      `}</style>

      <Masthead tenant={tenant} P={P} />

      <main style={{ ...WRAP, paddingTop: '26px', paddingBottom: '72px' }}>
        <Link href={`/nl/${tenant.slug}`} style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', fontSize: '13px', fontWeight: 600, color: P.textFaint, textDecoration: 'none', marginBottom: '24px' }}>
          <ArrowLeft size={14} /> La newsletter de {tenant.name}
        </Link>

        {/* lang por edición: la señal que un buscador necesita para el idioma
            del contenido, sin tocar el <html> compartido de (hosted)/layout. */}
        <div lang={edition.language}>
          <div style={{ position: 'relative', width: '100%', aspectRatio: '16 / 9', borderRadius: '18px', overflow: 'hidden', background: P.paperAlt, marginBottom: '28px' }}>
            <Image
              src={edition.cover_image_url}
              alt={edition.title}
              fill
              sizes="(max-width: 900px) 100vw, 852px"
              style={{ objectFit: 'cover' }}
              priority
            />
          </div>

          <h1 style={{ ...DISPLAY, fontSize: 'clamp(28px, 5vw, 42px)', margin: 0, color: P.ink }}>
            {edition.title}
          </h1>
          {edition.dek && (
            <p style={{ fontSize: '17px', color: P.textSoft, lineHeight: 1.6, margin: '14px 0 0' }}>
              {edition.dek}
            </p>
          )}
          {/* Sin segunda línea de author_title: sale de agents.specialty, que
              es un código de segmento de audiencia, no un cargo (ver ruling
              de Task 5) — hoy es siempre null. La firma pública son los dos
              nombres (persona y agencia) y la foto de la persona. */}
          <EditionByline edition={edition} P={P} size={28} fontSize={13} />

          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '14px', fontSize: '12.5px', color: P.textFaint, marginTop: '18px', paddingBottom: '28px', borderBottom: `1px solid ${P.line}` }}>
            {edition.published_at && <span>Publicado el {formatEditionDate(edition.published_at)}</span>}
            {edition.data_as_of && <span>· Datos al {formatDataAsOf(edition.data_as_of)}</span>}
          </div>

          {/*
            El HTML de abajo lo produce SIEMPRE renderNewsletterHtml (src/lib/newsletters/render.ts),
            que escapa todo texto de usuario o IA antes de interpolarlo — nunca se guarda HTML en la
            base (newsletter_editions.content son bloques validados por zod). Es seguro inyectarlo
            así, y SÓLO aquí: cualquier otro dangerouslySetInnerHTML de este repo necesita la misma
            garantía explícita antes de copiarse.
          */}
          <div className="nl-article" style={{ marginTop: '28px' }} dangerouslySetInnerHTML={{ __html: html }} />
        </div>

        {channel && (
          <div style={{ marginTop: '40px' }}>
            <SubscribeForm publicId={channel.publicId} tenantName={tenant.name} P={P} editionId={edition.id} />
          </div>
        )}

        <Footer tenant={tenant} P={P} />
      </main>
    </div>
  )
}
