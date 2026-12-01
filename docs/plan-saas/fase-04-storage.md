# Fase 4 — Storage: optimización y limpieza

**Objetivo:** que cada cliente ocupe la mitad o menos de lo que ocupa hoy, sin
basura acumulada y sin perder calidad visible, para llegar a Supabase Pro
(fase 11) con margen y aguantar mientras tanto en el plan Free.

## Situación (2026-11-18)

- A&J ocupa ~220 MB de 1 GB: 13 propiedades × ~35 fotos × ~433 KB (WebP 2560 px,
  calidad 82). **Un cliente nuevo con 50 propiedades así ocuparía ~750 MB y
  no cabría en Free.**
- 61 archivos huérfanos (24 MB, 11%).
- Las webs externas de los clientes cargan las fotos directo desde Supabase
  Storage a tamaño completo: eso gasta **egress** (Free 5 GB/mes, Pro 250 GB),
  que puede llegar antes que el límite de almacenamiento.

## ¿Supabase Pro es suficiente?

Sí, con mucho margen para almacenamiento: 100 GB caben ~450 clientes del
tamaño de A&J hoy, o ~900 después de esta fase. La base (8 GB contra 21 MB)
no es problema. Lo que hay que vigilar es el **egress**: medirlo en el panel
de Supabase antes y después de esta fase y añadirlo a `provider_settings`.

## Decisiones (Dylan, 2026-11-30)

- Huérfanos: detección diaria y botón manual "Borrar huérfanos" en
  `/admin/operacion`; nada se borra solo.
- Fotos nuevas: 1920 px, calidad 78 (newsletters e imágenes de páginas
  alojadas también pasan a WebP; el logo no, porque va en correos).
- Fotos existentes: no se recomprimen.
- Tope de fotos por propiedad: Growth 25, Partner 40; Esencial y prueba 25;
  cortesía sin tope. Lo que ya lo supere se conserva.
- Egress: ruta propia `/api/img/<bucket>/<ruta>?w=` cacheada en el CDN de
  Vercel; la usan las páginas propias, los correos de open house y los prompts.
  Las webs existentes no cambian hasta migrarlas.

## Tareas

- [x] **Medir egress** (2026-12-01, captura de Supabase → Usage de
      producción, 15–30 nov, lectura aproximada de la gráfica): egress sin
      caché ~195 MB en 16 días (~12 MB/día, ~0,4 GB/mes; pico de ~31 MB el
      29 nov), más ~75 MB de egress cacheado en el mismo periodo. Es < 10 % de
      los 5 GB/mes de Free: hoy el egress no es el límite. Línea base para
      comparar cuando la web de A&J pase a `/api/img`.
- [x] **Huérfanos** (2026-12-01): `find_storage_orphans()` recorre todas las
      columnas de texto, `text[]` y `json(b)` de `public` (más las rutas del
      Estudio) y marca como huérfano sólo lo que ningún texto menciona, con más
      de 7 días. El cron diario `platform-ops` refresca `storage_orphans`;
      `/admin/operacion` los lista y el botón "Borrar huérfanos" recomprueba
      cada nombre (`storage_objects_still_orphaned`) antes de borrarlo. Nada se
      borra solo. Primera detección en producción: 56 objetos, 26 MB; Dylan
      los borró desde el panel el 2026-12-01. Después quedaron 499 objetos
      (217 MB), 0 huérfanos, y ninguna de las 490 URLs de Storage que guarda
      la base apunta a un archivo inexistente.
- [x] **Borrar al borrar:** agentes (foto), canales (imágenes de su página) e
      imágenes del Estudio borran sus archivos tras borrar la fila, sólo si
      `is_storage_object_referenced()` dice que nadie más los usa. Propiedades,
      ediciones y logo ya borraban sus archivos.
- [x] **Fotos más ligeras:** 1920 px, calidad 78 (`limits.ts`,
      `src/lib/images/convert.ts`). Medido en 20 fotos de A&J: −53 %, 153 KB
      de media. Newsletters, imágenes de páginas alojadas y foto de agente
      pasan a WebP; el logo no (va en correos).
- [x] **Recompresión de lo existente:** descartada por Dylan.
- [x] **Tope por propiedad según plan:** Growth y Esencial 25, Partner 40;
      cortesía y super_admin sin tope; lo ya guardado se conserva.
- [x] **Egress:** ruta propia `/api/img/<bucket>/<ruta>?w=` (sharp + CDN de
      Vercel, URL canónica obligatoria). La usan `/hp`, RSVP, `/nl`, el Open
      Graph de `/nl` y los correos de open house (JPEG 640 px). El prompt de
      newsletters y `docs/agents/domains.md` explican cómo migrar webs
      externas; la de A&J sigue con URLs de Supabase hasta migrarla.
      Verificado en producción tras el merge (PR #322): la primera petición
      da `x-vercel-cache: MISS` y las siguientes `HIT`, igual con `fmt=jpeg`;
      un ancho no canónico (`w=600`) responde 308 a `w=640`.
- [x] **Storage por tenant:** el panel ya lo tenía; Configuración muestra
      "Tu almacenamiento" al owner (`tenant_storage_usage`).

## Pendientes conocidos

- La web externa de A&J sigue cargando las fotos desde Supabase a tamaño
  completo; migrarla a `/api/img` (guía en `docs/agents/domains.md`) cumple el
  criterio "la web pública no descarga el original" también fuera del CRM.

- El logo (`removeOldLogoObject`) y `removePropertyMedia` borran sin pasar por
  `is_storage_object_referenced()`: una foto de propiedad o un logo pegado en
  otra parte se perdería al borrar el original.
- `find_storage_orphans` e `is_storage_object_referenced` buscan con `strpos`
  sobre todos los textos: bien con cientos de objetos, lento con decenas de
  miles. Si el cron empieza a fallar por tiempo, extraer los nombres a un set.
- `tenant_storage_usage` recorre `storage.objects` completo en cada visita a
  Configuración (aceptable hoy).

## Criterio de terminado

- Huérfanos reportados en el panel; borrado automático sólo si Dylan lo aprobó.
- Una foto nueva típica pesa ≤ 250 KB sin pérdida visible.
- La web pública de una propiedad no descarga el original de Supabase.
- `tests/uploads` actualizado y en verde.
