-- Fase 8 (8A): provision_tenant reclama la solicitud de registro al empezar.
--
-- Antes la marcaba `consumed` al final y sin mirar su estado. Si la respuesta se
-- perdía por el camino, quien llama podía cerrarla como `failed` y borrar el
-- usuario mientras esta transacción seguía viva, y quedaba un tenant sin dueño.
-- Ahora lo primero que hace es pasarla de `processing` a `consumed`: toma el lock
-- de la fila, así que cerrarla como fallida espera a este commit y ve el estado
-- final; y si ya estaba cerrada, la transacción aborta sin crear nada.
--
-- Misma firma y mismos permisos que en 20261202120000_fase08_registro.sql.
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
  if p_signup_request_id is not null then
    update public.signup_requests
       set status = 'consumed', consumed_at = now()
     where id = p_signup_request_id
       and status = 'processing';
    if not found then
      raise exception 'signup_request_not_processing';
    end if;
  end if;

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

  -- El tenant ya existe: la FK de signup_requests.tenant_id lo permite.
  if p_signup_request_id is not null then
    update public.signup_requests
       set tenant_id = p_id
     where id = p_signup_request_id;
  end if;

  return p_id;
end;
$$;

revoke all on function public.provision_tenant(text, text, text, text, text, boolean, numeric, uuid, uuid)
  from public, anon, authenticated;
grant execute on function public.provision_tenant(text, text, text, text, text, boolean, numeric, uuid, uuid)
  to service_role;
