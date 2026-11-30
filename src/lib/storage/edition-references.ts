import 'server-only'
import type { createAdminClient } from '@/lib/supabase/admin'
import { columns } from '@/lib/supabase/columns'

// Guarda compartida para la limpieza de Storage al borrar (fase 4, "Borrar al
// borrar"). Una edición de newsletter copia la URL de la imagen en su propia
// fila —la foto del agente en `author_avatar_url`, una imagen del Estudio en
// `cover_image_url`— y sigue mostrándola aunque el origen desaparezca. Borrar
// el archivo rompería una edición ya publicada.
//
// Deliberadamente cobarde: ante un error de lectura responde "sí, se usa" y el
// archivo se conserva. Un huérfano lo recoge el reporte de huérfanos; una
// portada rota en una edición publicada no la arregla nadie.

type Db = ReturnType<typeof createAdminClient>

export type EditionImageColumn = 'author_avatar_url' | 'cover_image_url'

/** Coincidencia exacta con la URL guardada, o por sufijo (ruta del objeto). */
export type EditionUrlMatch = { equals: string } | { endsWith: string }

const ID_COLUMNS = columns('newsletter_editions', ['id'])

/**
 * ¿Alguna edición del tenant usa esta imagen en `column`?
 *
 * `endsWith` existe para el Estudio: su URL pública se arma con la URL del
 * proyecto en el momento de elegirla, y casar por `/<bucket>/<ruta>` sigue
 * funcionando si ese dominio cambia. Los comodines de LIKE en la ruta sólo
 * pueden ampliar la coincidencia, nunca reducirla — el error va hacia
 * conservar.
 */
export async function isUrlReferencedByEdition(
  db: Db,
  tenantId: string,
  column: EditionImageColumn,
  match: EditionUrlMatch,
): Promise<boolean> {
  try {
    let q = db
      .from('newsletter_editions')
      .select(ID_COLUMNS)
      .eq('tenant_id', tenantId)
    q = 'equals' in match ? q.eq(column, match.equals) : q.like(column, `%${match.endsWith}`)
    const { data, error } = await q.limit(1)
    if (error) return true
    return (data ?? []).length > 0
  } catch {
    return true
  }
}
