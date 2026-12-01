import 'server-only'
import type { createAdminClient } from '@/lib/supabase/admin'

// Criterio único para borrar un archivo de Storage (fase 4, "Borrar al
// borrar"): se borra sólo si ningún texto de la base lo menciona. Lo decide
// public.is_storage_object_referenced (migración
// 20261201120000_fase04_storage_referencias), el mismo criterio que usa la
// detección de huérfanos: el nombre aparece en cualquier columna de texto de
// public, tal cual o con los espacios como %20, y templates/ y mockups/ de
// studio-images siempre cuentan como usados.
//
// Cubre lo que una guarda por tabla no ve: una edición de newsletter que copió
// la foto del agente en su firma, una imagen del Estudio elegida de portada, la
// misma imagen alojada usada por otra fuente, etc.
//
// Se llama DESPUÉS de borrar o actualizar la fila dueña del archivo: antes, esa
// misma fila lo referencia y el archivo nunca se borraría.
//
// Deliberadamente cobarde: si la comprobación falla, el archivo se conserva.
// Un huérfano lo recoge el reporte de /admin/operacion; un archivo borrado que
// algo seguía mostrando no lo recupera nadie.

type Db = ReturnType<typeof createAdminClient>

/**
 * Los nombres de `names` (rutas dentro de `bucket`) que nada referencia y se
 * pueden borrar. Sin duplicados ni vacíos, en el orden de entrada. Las
 * comprobaciones van en paralelo; una que falla deja ese nombre fuera.
 */
export async function filterUnreferenced(
  db: Db,
  bucket: string,
  names: readonly string[],
): Promise<string[]> {
  const unique = [...new Set(names.filter(n => typeof n === 'string' && n !== ''))]
  if (unique.length === 0) return []

  const verdicts = await Promise.all(unique.map(async (name) => {
    try {
      const { data, error } = await db.rpc('is_storage_object_referenced', {
        p_bucket: bucket,
        p_name: name,
      })
      if (error) {
        console.error(JSON.stringify({
          service: 'storage-references', bucket, name, error: error.message,
        }))
        return false
      }
      return data === false
    } catch (e) {
      console.error(JSON.stringify({
        service: 'storage-references', bucket, name,
        error: e instanceof Error ? e.message : 'unknown',
      }))
      return false
    }
  }))

  return unique.filter((_, i) => verdicts[i])
}
