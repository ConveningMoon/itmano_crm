-- Fase 4: Storage.
--   * storage_reference_texts(): textos de la base que pueden referenciar un
--     objeto de Storage.
--   * find_storage_orphans(min_age): objetos que ningún texto menciona.
--   * storage_orphans + refresh_storage_orphans(): la última detección, que
--     revisa el super_admin en /admin/operacion antes de borrar nada.
--   * tenant_storage_usage(p_tenant_id): bytes y objetos por bucket de un tenant.
--
-- Diseño: docs/superpowers/specs/2026-11-30-fase-04-storage-design.md (§4 y §6).
-- Todo es sólo service_role: leer storage.objects o todas las tablas de public
-- exige security definer, y nada de esto debe estar al alcance de una sesión.

-- ---------------------------------------------------------------------------
-- Textos que pueden referenciar un objeto
-- ---------------------------------------------------------------------------
-- Recorre dinámicamente TODAS las columnas text, varchar, json, jsonb, text[] y
-- varchar[] de las tablas base de public, de modo que una columna nueva con
-- URLs de Storage queda cubierta sin tocar esta función. Una consulta por
-- tabla (un solo recorrido) con un VALUES lateral de sus columnas. Los arrays
-- se unen con salto de línea para comparar los elementos sin el escapado de la
-- salida de text[].
--
-- Sólo devuelve valores que contienen alguno de los cuatro buckets: eso cubre
-- las URLs públicas (/storage/v1/object/public/<bucket>/…) y las de la ruta de
-- imágenes (/api/img/<bucket>/…). Las rutas de studio-images se guardan sin
-- prefijo de bucket, así que se suman explícitamente al final.
--
-- storage_orphans se excluye: su columna bucket_id contiene el nombre del bucket
-- y su columna name la ruta, así que cada huérfano se "referenciaría" a sí mismo.
create or replace function public.storage_reference_texts()
returns setof text
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_patrones constant text[] := array[
    '%property-media%', '%newsletter-media%', '%tenant-assets%', '%studio-images%'
  ];
  r record;
begin
  for r in
    select c.relname as tabla,
           string_agg(
             format('(%s)',
               case
                 when a.atttypid in ('text[]'::regtype, 'varchar[]'::regtype)
                   then format('pg_catalog.array_to_string(t.%I, E''\n'')', a.attname)
                 else format('t.%I::text', a.attname)
               end),
             ', ' order by a.attnum) as expresiones
    from pg_catalog.pg_class c
    join pg_catalog.pg_namespace n on n.oid = c.relnamespace
    join pg_catalog.pg_attribute a on a.attrelid = c.oid
    where n.nspname = 'public'
      and c.relkind in ('r', 'p')
      and not c.relispartition
      and c.relname <> 'storage_orphans'
      and a.attnum > 0
      and not a.attisdropped
      and a.atttypid in (
        'text'::regtype, 'varchar'::regtype, 'json'::regtype, 'jsonb'::regtype,
        'text[]'::regtype, 'varchar[]'::regtype
      )
    group by c.relname
  loop
    return query execute format(
      'select v.x from public.%I as t cross join lateral (values %s) as v(x) '
      'where v.x like any ($1)',
      r.tabla, r.expresiones
    ) using v_patrones;
  end loop;

  -- Rutas de studio-images (sin prefijo de bucket).
  return query
    select s.reference_path from public.studio_images s where s.reference_path is not null
    union all
    select p.ruta
    from public.studio_images s
    cross join lateral unnest(s.reference_paths) as p(ruta)
    where p.ruta is not null
    union all
    select s.background_path from public.studio_images s where s.background_path is not null
    union all
    select s.rendered_path from public.studio_images s where s.rendered_path is not null
    union all
    select st.thumb_path from public.studio_templates st where st.thumb_path is not null;
end;
$$;

revoke all on function public.storage_reference_texts() from public, anon, authenticated;
grant execute on function public.storage_reference_texts() to service_role;

-- ---------------------------------------------------------------------------
-- Huérfanos
-- ---------------------------------------------------------------------------
-- Un objeto es huérfano si su nombre no aparece (strpos) en ningún texto, ni
-- tal cual ni con los espacios como %20. Es el test inverso a extraer URLs con
-- una regex: ante la duda, el objeto se conserva. Los textos se materializan
-- una sola vez, unidos en un único texto, y cada objeto se busca en él.
--
-- templates/ y mockups/ de studio-images son recursos de la plataforma que se
-- leen por convención de ruta, no por referencia en la base.
create or replace function public.find_storage_orphans(min_age interval)
returns table (bucket_id text, name text, size_bytes bigint, created_at timestamptz)
language sql
stable
security definer
set search_path = ''
as $$
  with refs as materialized (
    select coalesce(string_agg(r.t, E'\n'), '') as texto
    from public.storage_reference_texts() as r(t)
  )
  select o.bucket_id,
         o.name,
         coalesce((o.metadata ->> 'size')::bigint, 0),
         o.created_at
  from storage.objects o
  cross join refs
  where o.bucket_id in ('property-media', 'newsletter-media', 'tenant-assets', 'studio-images')
    and o.created_at < now() - min_age
    and not (
      o.bucket_id = 'studio-images'
      and (o.name like 'templates/%' or o.name like 'mockups/%')
    )
    and strpos(refs.texto, o.name) = 0
    and strpos(refs.texto, replace(o.name, ' ', '%20')) = 0
$$;

revoke all on function public.find_storage_orphans(interval) from public, anon, authenticated;
grant execute on function public.find_storage_orphans(interval) to service_role;

-- Última detección. La escribe el cron diario platform-ops y la lee el panel de
-- operación con el admin client. RLS sin policies: sólo service_role.
create table public.storage_orphans (
  bucket_id         text not null,
  name              text not null,
  size_bytes        bigint not null default 0,
  object_created_at timestamptz,
  detected_at       timestamptz not null default now(),
  primary key (bucket_id, name)
);

alter table public.storage_orphans enable row level security;

revoke all on public.storage_orphans from public, anon, authenticated;
grant select, insert, update, delete on public.storage_orphans to service_role;

-- Reemplaza la detección con los huérfanos de más de 7 días. Una sola función,
-- así que el borrado y la inserción van en la misma transacción.
create or replace function public.refresh_storage_orphans()
returns table (orphans integer, bytes bigint)
language plpgsql
security definer
set search_path = ''
as $$
begin
  delete from public.storage_orphans where true;

  insert into public.storage_orphans (bucket_id, name, size_bytes, object_created_at)
  select f.bucket_id, f.name, f.size_bytes, f.created_at
  from public.find_storage_orphans(interval '7 days') as f;

  return query
    select count(*)::integer, coalesce(sum(s.size_bytes), 0)::bigint
    from public.storage_orphans s;
end;
$$;

revoke all on function public.refresh_storage_orphans() from public, anon, authenticated;
grant execute on function public.refresh_storage_orphans() to service_role;

-- ---------------------------------------------------------------------------
-- Uso por tenant
-- ---------------------------------------------------------------------------
-- Los uploaders escriben siempre `<tenant_id>/…` como primer segmento. Lo subido
-- sin tenant resuelto (p. ej. `shared/`) no se atribuye a nadie.
create or replace function public.tenant_storage_usage(p_tenant_id text)
returns table (bucket_id text, bytes bigint, objects bigint)
language sql
stable
security definer
set search_path = ''
as $$
  select o.bucket_id,
         coalesce(sum((o.metadata ->> 'size')::bigint), 0)::bigint,
         count(*)::bigint
  from storage.objects o
  where split_part(o.name, '/', 1) = p_tenant_id
  group by o.bucket_id
  order by o.bucket_id
$$;

revoke all on function public.tenant_storage_usage(text) from public, anon, authenticated;
grant execute on function public.tenant_storage_usage(text) to service_role;
