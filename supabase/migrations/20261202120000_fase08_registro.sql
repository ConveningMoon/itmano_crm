-- Fase 8 (8A+8B): registro autoservicio y onboarding.
--   * signup_requests: solicitudes de alta pendientes de confirmar el correo.
--   * provision_tenant(...): alta atómica de tenant + suscripción + etiquetas
--     (+ owner y solicitud consumida). Única vía de alta, la usan el registro y
--     el Centro de control.
--   * auth_email_has_profile / auth_user_id_by_email: búsqueda por email en
--     auth.users sin paginar la Admin API.
--   * tenants.onboarding_dismissed_at: el checklist de primeros pasos.
--
-- Diseño: docs/superpowers/specs/2026-12-02-fase-08ab-registro-onboarding-design.md (§4).
-- Todo es sólo service_role: leer auth.users o crear tenants exige security
-- definer y nada de esto debe estar al alcance de una sesión.

-- ---------------------------------------------------------------------------
-- Solicitudes de registro
-- ---------------------------------------------------------------------------
-- Guardan el hash del token del correo (nunca el token) y el hash de la IP.
-- RLS sin policies y grants sólo a service_role: la leen y escriben las server
-- actions con el admin client.
create table public.signup_requests (
  id                uuid primary key default gen_random_uuid(),
  email             text not null,
  business_name     text not null,
  slug              text not null,
  plan              text not null check (plan in ('trial', 'esencial', 'growth', 'partner')),
  billing_cycle     text check (billing_cycle is null or billing_cycle in ('month', 'year')),
  token_hash        text not null unique,
  ip_hash           text,
  terms_accepted_at timestamptz not null,
  status            text not null default 'pending'
                    check (status in ('pending', 'processing', 'consumed', 'failed')),
  tenant_id         text references public.tenants (id) on delete set null,
  error             text,
  created_at        timestamptz not null default now(),
  expires_at        timestamptz not null,
  consumed_at       timestamptz
);

create index signup_requests_email_idx on public.signup_requests (email);
create index signup_requests_slug_open_idx on public.signup_requests (slug)
  where status in ('pending', 'processing');
-- on delete set null sobre tenants: sin índice, borrar un tenant recorre la tabla.
create index signup_requests_tenant_idx on public.signup_requests (tenant_id)
  where tenant_id is not null;

alter table public.signup_requests enable row level security;

revoke all on public.signup_requests from public, anon, authenticated;
grant select, insert, update, delete on public.signup_requests to service_role;

-- ---------------------------------------------------------------------------
-- Alta atómica de un tenant
-- ---------------------------------------------------------------------------
-- Una sola transacción: si algo falla no queda un tenant a medias. El slug o el
-- id repetidos se reportan con el mensaje estable `slug_taken`, que las
-- acciones traducen a texto para el usuario.
--
-- p_trial = true  -> suscripción en trial con 14 días.
-- p_trial = false -> suscripción con el plan pedido (status por defecto).
-- El presupuesto de IA lo calcula quien llama (initialAiBudgetUsd en TS): el
-- default de la columna es fijo y no sabe de planes.
create or replace function public.provision_tenant(
  p_id                text,
  p_name              text,
  p_slug              text,
  p_color             text,
  p_plan              text,
  p_trial             boolean,
  p_ai_budget         numeric,
  p_owner_user_id     uuid default null,
  p_signup_request_id uuid default null
)
returns text
language plpgsql
security definer
set search_path = ''
as $$
begin
  begin
    insert into public.tenants (id, name, slug, primary_color, ai_monthly_limit_usd)
    values (p_id, p_name, p_slug, p_color, p_ai_budget);
  exception when unique_violation then
    raise exception 'slug_taken' using errcode = '23505';
  end;

  if p_trial then
    insert into public.subscriptions (tenant_id, plan, status, trial_ends_at)
    values (p_id, p_plan, 'trial', now() + interval '14 days');
  else
    insert into public.subscriptions (tenant_id, plan)
    values (p_id, p_plan);
  end if;

  perform public.seed_default_lead_tags(p_id);

  if p_owner_user_id is not null then
    insert into public.user_profiles (id, tenant_id, role)
    values (p_owner_user_id, p_id, 'agent_owner');
  end if;

  if p_signup_request_id is not null then
    update public.signup_requests
       set status = 'consumed', tenant_id = p_id, consumed_at = now()
     where id = p_signup_request_id;
  end if;

  return p_id;
end;
$$;

revoke all on function public.provision_tenant(text, text, text, text, text, boolean, numeric, uuid, uuid)
  from public, anon, authenticated;
grant execute on function public.provision_tenant(text, text, text, text, text, boolean, numeric, uuid, uuid)
  to service_role;

-- ---------------------------------------------------------------------------
-- Búsqueda por email en auth.users
-- ---------------------------------------------------------------------------
create or replace function public.auth_user_id_by_email(p_email text)
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select u.id from auth.users u where lower(u.email) = lower(p_email) limit 1
$$;

revoke all on function public.auth_user_id_by_email(text) from public, anon, authenticated;
grant execute on function public.auth_user_id_by_email(text) to service_role;

create or replace function public.auth_email_has_profile(p_email text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from auth.users u
    join public.user_profiles p on p.id = u.id
    where lower(u.email) = lower(p_email)
  )
$$;

revoke all on function public.auth_email_has_profile(text) from public, anon, authenticated;
grant execute on function public.auth_email_has_profile(text) to service_role;

-- ---------------------------------------------------------------------------
-- Onboarding
-- ---------------------------------------------------------------------------
-- null = el checklist de primeros pasos sigue visible. Los tenants que ya
-- existen no lo necesitan: se marcan como descartado en esta misma migración.
alter table public.tenants add column onboarding_dismissed_at timestamptz;

update public.tenants set onboarding_dismissed_at = now() where onboarding_dismissed_at is null;
