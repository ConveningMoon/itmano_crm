import 'server-only'
import { z } from 'zod'
import { createAdminClient } from '@/lib/supabase/admin'
import { getTenantRow } from '@/lib/data/tenants'
import { columns } from '@/lib/supabase/columns'
import {
  CURRENCIES, COMMISSION_MODELS, EMPTY_PROFILE, type BusinessProfile,
} from '@/lib/business/profile'
import { parseCanonicalTemplate } from '@/lib/newsletters/canonical'
import { isValidTimeZone } from '@/lib/open-houses/schedule'

export const BUSINESS_PROFILE_COLUMNS = columns('tenants', [
  'currency', 'commission_model', 'commission_buy', 'commission_sell',
  'budget_entry_max', 'budget_premium_min', 'primary_areas', 'secondary_areas',
  'timezone', 'public_site_url', 'newsletter_canonical_template', 'postal_address',
])

// Los números llegan del formulario como string. `''` es "lo dejé vacío", que
// es distinto de 0: se guarda null, no cero.
const numeroOpcional = z.union([z.string(), z.number(), z.null()])
  .transform(v => {
    if (v === null || v === '' || v === undefined) return null
    const n = typeof v === 'number' ? v : Number(String(v).replace(',', '.'))
    return Number.isFinite(n) ? n : null
  })
  .refine(n => n === null || n >= 0, 'No puede ser negativo')

export const BusinessProfileSchema = z.object({
  currency:         z.enum(CURRENCIES).nullable(),
  commissionModel:  z.enum(COMMISSION_MODELS).nullable(),
  commissionBuy:    numeroOpcional,
  commissionSell:   numeroOpcional,
  budgetEntryMax:   numeroOpcional,
  budgetPremiumMin: numeroOpcional,
  primaryAreas:     z.array(z.string().trim().min(1).max(80)).max(30),
  secondaryAreas:   z.array(z.string().trim().min(1).max(80)).max(30),
  timezone: z.string().trim().max(64).nullable().refine(v => !v || isValidTimeZone(v), 'Zona horaria inválida'),
  publicSiteUrl: z.string().trim().max(300).nullable().superRefine((v, ctx) => {
    if (v === null || v === '') return
    if (!/^https?:\/\//i.test(v)) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'La dirección debe ser una URL absoluta que empiece por http:// o https://' })
      return
    }
    try {
      new URL(v)
    } catch {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'La dirección no es una URL válida.' })
    }
  }),
  // Misma columna y mismo tope (300) que `savePostalAddress` de los envíos
  // grupales, que exige que no esté vacía para enviar (CAN-SPAM).
  postalAddress: z.string().trim().max(300).nullable().optional(),
  // `.nullable()` en vez del `.optional()` del borrador original: BusinessProfile
  // declara este campo `string | null` (así llega de la base cuando no está
  // configurado), y ese tipo tiene que poder pasarse tal cual a este schema sin
  // que tsc se queje de que `null` no encaja en `string | undefined`.
  newsletterCanonicalTemplate: z.string().trim().max(500).nullable().superRefine((v, ctx) => {
    if (v === null) return
    const r = parseCanonicalTemplate(v)
    if (!r.ok) ctx.addIssue({ code: z.ZodIssueCode.custom, message: r.error })
  }),
})
  // Espeja el CHECK de la 086: sin esto se puede guardar un perfil donde el
  // rango medio no existe, y el bucket `mid` desaparece sin ningún aviso.
  .refine(
    p => p.budgetEntryMax === null || p.budgetPremiumMin === null || p.budgetEntryMax < p.budgetPremiumMin,
    { message: 'El tope de "entrada" tiene que ser menor que el piso de "premium"', path: ['budgetEntryMax'] },
  )
  // En porcentaje, un 30 es casi seguro un dedazo (nadie cobra el 30%). El tope
  // no protege la base — la protege a ella de un cero de más.
  .refine(
    p => p.commissionModel !== 'percentage'
      || ((p.commissionBuy ?? 0) <= 25 && (p.commissionSell ?? 0) <= 25),
    { message: 'Un porcentaje de comisión por encima de 25 parece un error', path: ['commissionBuy'] },
  )

export type BusinessProfileInput = z.input<typeof BusinessProfileSchema>

export async function getBusinessProfile(tenantId: string): Promise<BusinessProfile> {
  // Misma fila (y mismo round-trip) que el shell y la página: getTenantRow la
  // trae entera una vez por request.
  return mapBusinessProfile(await getTenantRow(tenantId))
}

/**
 * El perfil a partir de una fila de `tenants` que YA se leyó con
 * `BUSINESS_PROFILE_COLUMNS` incluidas. Existe para que una página que
 * necesita otras columnas de la misma fila (la ficha del lead, que lee la
 * identidad de envío) no pague una segunda consulta a la misma fila.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- cliente sin tipar
export function mapBusinessProfile(row: any): BusinessProfile {
  if (!row) return EMPTY_PROFILE
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- cliente sin tipar
  const r = row as any
  const num = (v: unknown) => (v === null || v === undefined ? null : Number(v))
  return {
    currency:         (r.currency ?? null) as BusinessProfile['currency'],
    commissionModel:  (r.commission_model ?? null) as BusinessProfile['commissionModel'],
    commissionBuy:    num(r.commission_buy),
    commissionSell:   num(r.commission_sell),
    budgetEntryMax:   num(r.budget_entry_max),
    budgetPremiumMin: num(r.budget_premium_min),
    primaryAreas:     (r.primary_areas   ?? []) as string[],
    secondaryAreas:   (r.secondary_areas ?? []) as string[],
    timezone:         (r.timezone ?? null) as string | null,
    publicSiteUrl:               (r.public_site_url ?? null) as string | null,
    newsletterCanonicalTemplate: (r.newsletter_canonical_template ?? null) as string | null,
    postalAddress:               (r.postal_address ?? null) as string | null,
  }
}

export async function saveBusinessProfile(
  tenantId: string,
  input: BusinessProfileInput,
): Promise<{ ok: true } | { ok: false; error: string }> {
  const parsed = BusinessProfileSchema.safeParse(input)
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? 'Datos inválidos' }
  }
  const p = parsed.data

  const supabase = createAdminClient()
  const { error } = await supabase
    .from('tenants')
    .update({
      currency:           p.currency,
      commission_model:   p.commissionModel,
      commission_buy:     p.commissionBuy,
      commission_sell:    p.commissionSell,
      budget_entry_max:   p.budgetEntryMax,
      budget_premium_min: p.budgetPremiumMin,
      primary_areas:      p.primaryAreas,
      secondary_areas:    p.secondaryAreas,
      timezone:           p.timezone || null,
      // Cadena vacía se normaliza a null: mismo significado ("sin configurar"),
      // una sola forma de guardarlo.
      public_site_url:               p.publicSiteUrl?.trim() || null,
      newsletter_canonical_template: p.newsletterCanonicalTemplate?.trim() || null,
      // Sólo si viene en la entrada: omitirla conserva la guardada (la edita
      // también el editor de envíos grupales). Vacía = null, como savePostalAddress.
      ...(p.postalAddress !== undefined ? { postal_address: p.postalAddress?.trim() || null } : {}),
    })
    .eq('id', tenantId)

  if (error) return { ok: false, error: error.message }
  return { ok: true }
}
