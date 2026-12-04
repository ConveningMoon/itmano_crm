-- Fase 8 (8A): un alta nunca reutiliza un usuario de Auth sin perfil.
--
-- Cualquiera puede crear una cuenta de Auth con el correo de otra persona y su
-- propia contraseña (el registro público de GoTrue). Si al dar de alta a esa
-- persona se reutiliza la fila, la contraseña, las sesiones, los factores y las
-- identidades de quien la creó antes siguen valiendo sobre la cuenta nueva
-- (account pre-hijacking). Por eso se descarta y se crea otra con otro UUID.
--
-- auth_discard_unprofiled_user(p_email): borra el usuario de Auth con ese correo
-- sólo si no tiene perfil. Es atómica con cualquier alta en curso: FOR UPDATE
-- choca con el FOR KEY SHARE que toma la FK de user_profiles, así que si un alta
-- está insertando el perfil, esto espera y después lo ve (el exists es otra
-- sentencia: foto nueva en READ COMMITTED) y no borra nada.
--
-- FKs hacia auth.users (catálogo del sandbox, 2026-12-02): ninguna NO ACTION ni
-- RESTRICT. Las que guardan autoría son SET NULL. Las CASCADE son las internas de
-- `auth`, user_profiles y agent_tokens/folders/folder_items/telegram_link_tokens,
-- que exigen un perfil para existir.
--
-- Sólo service_role.
create or replace function public.auth_discard_unprofiled_user(p_email text)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_ids uuid[];
begin
  select array_agg(locked.id)
    into v_ids
    from (
      select u.id
        from auth.users u
       where lower(u.email) = lower(p_email)
       order by u.id
         for update
    ) as locked;

  if v_ids is null then
    return false;
  end if;

  if exists (select 1 from public.user_profiles p where p.id = any (v_ids)) then
    return false;
  end if;

  delete from auth.users u where u.id = any (v_ids);
  return true;
end;
$$;

revoke all on function public.auth_discard_unprofiled_user(text) from public, anon, authenticated;
grant execute on function public.auth_discard_unprofiled_user(text) to service_role;
