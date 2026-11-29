-- Fase 9 del plan SaaS (docs/plan-saas/fase-09-proveedores-ia.md): gasto,
-- saldo y alertas de los proveedores de IA. Sólo objetos nuevos y `create or
-- replace` de ai_spend_since y platform_totals (misma firma, mismos grants):
-- sin DROP ni cambios en tablas existentes.

-- ─── ai_provider_of: modelo → proveedor que lo factura ──────────────────────
-- Única fuente del mapeo en SQL. wavespeed/% → wavespeed; gemini% → google_ai
-- (sólo histórico); el resto → anthropic.
create or replace function public.ai_provider_of(model text)
returns text
language sql
immutable
security invoker
set search_path = ''
as $$
  select case
    when model ilike 'wavespeed/%' then 'wavespeed'
    when model ilike 'gemini%'     then 'google_ai'
    else 'anthropic'
  end;
$$;

revoke all on function public.ai_provider_of(text) from public, anon, authenticated;
grant execute on function public.ai_provider_of(text) to service_role;

-- ─── ai_spend_since: ahora con el mapeo compartido ──────────────────────────
create or replace function public.ai_spend_since(p_provider text, p_since timestamptz)
returns numeric
language sql
stable
security invoker
set search_path = ''
as $$
  select coalesce(sum(x.cost_usd), 0)
  from public.ai_usage_events x
  where x.created_at >= p_since
    and public.ai_provider_of(x.model) = p_provider;
$$;

revoke all on function public.ai_spend_since(text, timestamptz) from public, anon, authenticated;
grant execute on function public.ai_spend_since(text, timestamptz) to service_role;

-- ─── ai_daily_spend: gasto por día UTC para el ritmo de consumo ─────────────
-- Los últimos p_days días UTC completos (excluye hoy, que está a medias),
-- con una fila por día aunque no haya gasto.
create or replace function public.ai_daily_spend(p_provider text, p_days int)
returns table (day date, cost_usd numeric)
language sql
stable
security invoker
set search_path = ''
as $$
  with bounds as (
    select (now() at time zone 'UTC')::date as today
  )
  select d.day::date as day,
         coalesce(sum(x.cost_usd), 0) as cost_usd
  from bounds b
  cross join lateral generate_series(
    (b.today - greatest(p_days, 0))::timestamp, (b.today - 1)::timestamp, interval '1 day'
  ) as d(day)
  left join public.ai_usage_events x
    on public.ai_provider_of(x.model) = p_provider
   and x.created_at >= (d.day::date::timestamp at time zone 'UTC')
   and x.created_at <  ((d.day::date + 1)::timestamp at time zone 'UTC')
  group by d.day
  order by d.day;
$$;

revoke all on function public.ai_daily_spend(text, int) from public, anon, authenticated;
grant execute on function public.ai_daily_spend(text, int) to service_role;

-- ─── Proveedor WaveSpeed (imágenes) ─────────────────────────────────────────
insert into public.provider_settings (key, label) values
  ('wavespeed', 'WaveSpeed (imágenes)')
on conflict (key) do nothing;

-- ─── platform_totals: ai_month con el mapeo compartido ──────────────────────
-- Igual que en 20261119120000_resend_quota_auth_email.sql; sólo cambia el case
-- del proveedor por ai_provider_of(model).
create or replace function public.platform_totals()
returns jsonb
language sql
stable
security invoker
set search_path = ''
as $$
  with bounds as (
    select (date_trunc('month', now() at time zone 'UTC') at time zone 'UTC') as month_start,
           (date_trunc('day',   now() at time zone 'UTC') at time zone 'UTC') as day_start
  )
  select jsonb_build_object(
    'db_bytes', pg_database_size(current_database()),
    'storage', coalesce((
      select jsonb_object_agg(s.bucket_id, jsonb_build_object('bytes', s.bytes, 'objects', s.objects))
      from (
        select o.bucket_id, sum((o.metadata->>'size')::bigint) as bytes, count(*) as objects
        from storage.objects o group by o.bucket_id
      ) s
    ), '{}'::jsonb),
    'emails', coalesce((
      select jsonb_object_agg(e.account, jsonb_build_object('today', e.today, 'month', e.month))
      from (
        select case when t.resend_account = 'aj' then 'aj' else 'itmano' end as account,
               count(*) filter (where es.created_at >= b.day_start)   as today,
               count(*) filter (where es.created_at >= b.month_start) as month
        from public.email_sends es
        join public.tenants t on t.id = es.tenant_id
        cross join bounds b
        where es.created_at >= b.month_start
        group by 1
      ) e
    ), '{}'::jsonb),
    'resend', jsonb_build_object(
      'itmano', public.resend_quota_status('itmano'),
      'aj',     public.resend_quota_status('aj')
    ),
    'auth_emails', (
      select jsonb_build_object(
        'today', count(*) filter (where a.ok and a.created_at >= b.day_start),
        'month', count(*) filter (where a.ok),
        'failed_today', count(*) filter (where not a.ok and a.created_at >= b.day_start)
      )
      from public.auth_email_sends a, bounds b
      where a.created_at >= b.month_start
    ),
    'domains', coalesce((
      select jsonb_object_agg(d.account, d.used)
      from (
        select case when t.resend_account = 'aj' then 'aj' else 'itmano' end as account,
               count(*) filter (where t.sending_domain is not null) as used
        from public.tenants t group by 1
      ) d
    ), '{}'::jsonb),
    'ai_month', coalesce((
      select jsonb_object_agg(a.provider, a.usd)
      from (
        select public.ai_provider_of(x.model) as provider,
               sum(x.cost_usd) as usd
        from public.ai_usage_events x, bounds b
        where x.created_at >= b.month_start
        group by 1
      ) a
    ), '{}'::jsonb)
  );
$$;

revoke all on function public.platform_totals() from public, anon, authenticated;
grant execute on function public.platform_totals() to service_role;
