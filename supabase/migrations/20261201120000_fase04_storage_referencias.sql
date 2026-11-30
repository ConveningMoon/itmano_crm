-- Fase 4: un solo criterio de "referenciado" para todo borrado de Storage.
--   * is_storage_object_referenced(p_bucket, p_name): lo usan los flujos que
--     borran el archivo al borrar su fila (agentes, fuentes, Estudio) antes de
--     cada remove; si devuelve true, el objeto se conserva.
--   * storage_objects_still_orphaned(p_bucket, p_names, min_age): lo usa el
--     botón "Borrar huérfanos" de /admin/operacion para recomprobar sólo los
--     nombres revisados, por bucket y en lotes, en vez de recalcular todos los
--     huérfanos (la respuesta de find_storage_orphans se corta en max_rows).
--
-- Mismo criterio que find_storage_orphans (20261130120000_fase04_storage.sql):
-- el nombre aparece (strpos) en algún texto de storage_reference_texts(), tal
-- cual o con los espacios como %20; templates/ y mockups/ de studio-images son
-- recursos de la plataforma y siempre cuentan como referenciados. Ante la duda,
-- el objeto se conserva.
--
-- Sólo service_role: leen storage.objects y todas las tablas de public.

create or replace function public.is_storage_object_referenced(p_bucket text, p_name text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select
    -- Sin nombre no hay forma de comprobarlo: se conserva.
    coalesce(p_name, '') = ''
    or (
      p_bucket = 'studio-images'
      and (p_name like 'templates/%' or p_name like 'mockups/%')
    )
    or exists (
      select 1
      from public.storage_reference_texts() as r(t)
      where strpos(r.t, p_name) > 0
         or strpos(r.t, replace(p_name, ' ', '%20')) > 0
    )
$$;

revoke all on function public.is_storage_object_referenced(text, text) from public, anon, authenticated;
grant execute on function public.is_storage_object_referenced(text, text) to service_role;

-- Subconjunto de p_names que sigue siendo huérfano: existe en ese bucket, es
-- más antiguo que min_age y ningún texto lo menciona. Los textos se
-- materializan una sola vez por llamada; los nombres se buscan por el índice
-- único (bucket_id, name) de storage.objects.
create or replace function public.storage_objects_still_orphaned(
  p_bucket text,
  p_names text[],
  min_age interval
)
returns setof text
language sql
stable
security definer
set search_path = ''
as $$
  with refs as materialized (
    select coalesce(string_agg(r.t, E'\n'), '') as texto
    from public.storage_reference_texts() as r(t)
  )
  select o.name
  from storage.objects o
  cross join refs
  where p_bucket in ('property-media', 'newsletter-media', 'tenant-assets', 'studio-images')
    and o.bucket_id = p_bucket
    and o.name = any (p_names)
    and o.created_at < now() - min_age
    and not (
      o.bucket_id = 'studio-images'
      and (o.name like 'templates/%' or o.name like 'mockups/%')
    )
    and strpos(refs.texto, o.name) = 0
    and strpos(refs.texto, replace(o.name, ' ', '%20')) = 0
$$;

revoke all on function public.storage_objects_still_orphaned(text, text[], interval) from public, anon, authenticated;
grant execute on function public.storage_objects_still_orphaned(text, text[], interval) to service_role;
