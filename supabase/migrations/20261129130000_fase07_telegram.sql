-- Fase 7: Telegram de autoservicio.
--   * telegram_link_tokens: tokens de un solo uso del deep link (sólo se guarda
--     el hash sha256; la escritura es exclusiva de service_role).
--   * user_profiles: fecha de conexión, grupos silenciados y alcance.
--   * notify_telegram_on_insert: la URL del dispatch sale de Vault para que
--     sandbox reparta hacia su propio despliegue.
--
-- PASOS MANUALES EN VAULT (una vez por entorno; la migración no puede cargarlos):
--   1. notifications_webhook_secret: el mismo valor que NOTIFICATIONS_WEBHOOK_SECRET
--      del despliegue de ese entorno (ya existe en producción).
--   2. notifications_dispatch_url: URL completa del dispatch del despliegue.
--      Sandbox: https://itmano-crm-sandbox.vercel.app/api/notifications/dispatch
--      Producción: opcional; sin el secreto se usa https://app.itmano.com/...
--   Ejemplo: select vault.create_secret('<valor>', '<nombre>');

-- ---------------------------------------------------------------------------
-- Tokens del deep link
-- ---------------------------------------------------------------------------
create table public.telegram_link_tokens (
  token_hash text primary key,
  user_id    uuid not null references auth.users(id) on delete cascade,
  expires_at timestamptz not null,
  used_at    timestamptz,
  created_at timestamptz not null default now()
);

-- La FK hacia auth.users necesita índice para el on delete cascade y para
-- consultar los tokens de un usuario.
create index telegram_link_tokens_user_id_idx
  on public.telegram_link_tokens (user_id);

alter table public.telegram_link_tokens enable row level security;

create policy telegram_link_tokens_select_own on public.telegram_link_tokens
  for select to authenticated
  using (user_id = (select auth.uid()));

revoke all on public.telegram_link_tokens from anon, authenticated;
grant select on public.telegram_link_tokens to authenticated;

-- ---------------------------------------------------------------------------
-- Preferencias en user_profiles
-- ---------------------------------------------------------------------------
-- telegram_muted es lista negativa: un grupo nuevo llega activado por defecto.
-- 'account' no es silenciable, por eso no figura en el CHECK.
alter table public.user_profiles
  add column telegram_linked_at timestamptz,
  add column telegram_muted text[] not null default '{}',
  add column telegram_scope text not null default 'team';

alter table public.user_profiles
  add constraint user_profiles_telegram_muted_check
    check (telegram_muted <@ array['hot','replies','contacts','events','team']::text[]),
  add constraint user_profiles_telegram_scope_check
    check (telegram_scope in ('team','mine'));

-- ---------------------------------------------------------------------------
-- Trigger con URL de dispatch configurable (base: 022)
-- ---------------------------------------------------------------------------
-- create or replace no hereda el ALTER FUNCTION ... SET search_path de la 043,
-- así que se declara aquí junto con security definer y se repiten los revokes.
create or replace function public.notify_telegram_on_insert()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_url    text;
  v_secret text;
begin
  select decrypted_secret into v_secret
  from vault.decrypted_secrets
  where name = 'notifications_webhook_secret'
  limit 1;

  v_secret := btrim(coalesce(v_secret, ''), E' \t\r\n');

  if v_secret = '' then
    raise notice 'notify_telegram_on_insert: secret not in vault, skipping dispatch';
    return NEW;
  end if;

  select decrypted_secret into v_url
  from vault.decrypted_secrets
  where name = 'notifications_dispatch_url'
  limit 1;

  v_url := btrim(coalesce(v_url, ''), E' \t\r\n');

  if v_url = '' then
    v_url := 'https://app.itmano.com/api/notifications/dispatch';
  end if;

  perform net.http_post(
    url     := v_url,
    body    := json_build_object('notification_id', NEW.id::text)::jsonb,
    headers := jsonb_build_object(
      'Content-Type',  'application/json',
      'Authorization', 'Bearer ' || v_secret
    )
  );

  return NEW;
end;
$$;

revoke all on function public.notify_telegram_on_insert() from public, anon, authenticated;
