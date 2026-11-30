-- Fase 7: telegram_link_tokens sin privilegios para service_role.
--
-- Este proyecto no da privilegios por defecto a las tablas nuevas
-- (tests/schema/grants.test.ts): el servidor escribe los tokens con
-- service_role, así que necesita el CRUD explícito.
grant select, insert, update, delete on public.telegram_link_tokens to service_role;
