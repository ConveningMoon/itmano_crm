# Entornos, Supabase y efectos externos

## Proyectos Supabase

| Entorno | `project_ref` | Contenido |
|---|---|---|
| Sandbox | `xpaixcowvyksgluazwzn` | Desarrollo, fixtures y datos de juguete |
| Producción | `kvmjlrvlnhiarrqxulkr` | Clientes y operaciones reales |

El sandbox es el destino predeterminado de agentes, desarrollo y suites remotas.
Hay dos MCP persistentes, `supabase_sandbox` y `supabase_production`, cada uno
acotado por URL a su proyecto. La autenticación es OAuth local a cada
computadora, se hace una sola vez y sus tokens no se versionan.

Codex fija explícitamente en `.codex/config.toml` los scopes aceptados por el
resource metadata del MCP. El authorization server general de Supabase anuncia
otros scopes que su registro dinámico rechaza; sin esa lista, `codex mcp login
de Supabase falla antes de abrir el consentimiento. No reemplaces OAuth
por un PAT persistente ni elimines los scopes sin verificar el login completo.

Producción puede consultarse directamente mediante su MCP persistente. No uses
esa conexión como destino de desarrollo. Una migración pasa a producción sólo
después de aplicar exactamente el mismo archivo en sandbox y completar allí las
pruebas y advisors pertinentes; cumplido ese gate no hace falta pedir otra
autorización. Los `DROP`, `TRUNCATE`, borrados masivos y demás cambios difíciles
de recuperar conservan la confirmación explícita del contrato operativo.

### Claves de firma JWT

Las sesiones se firman con ES256. Cada build incrusta las claves públicas del
proyecto al que apunta (`next.config.ts` → `src/lib/supabase/jwks.ts`) para
que `getClaims` no las descargue.

- **Rotar** no pide nada: un token con un `kid` que no viene en el bundle hace
  que `getClaims` descargue el JWKS, como antes.
- **Revocar** una clave (por ejemplo, tras una filtración) pide redeployar
  producción y sandbox justo después: hasta el siguiente build, el servidor
  de Next sigue aceptando la firma de la clave revocada. PostgREST la rechaza
  al instante, así que ese token no lee datos: `getCurrentTenantContext`
  falla al leer el perfil y cierra la sesión.
- El log del build muestra el `kid` incrustado (`[jwks] claves de sesión en el
  bundle: ...`). Si la descarga falla, el build sigue y avisa con
  `[jwks] sin claves en el bundle`.

## Desarrollo local

`.env.development.local` debe redirigir las variables Supabase al sandbox y gana
sobre `.env.local` al ejecutar `npm run dev`. El clon normal de trabajo mantiene
también `.env.local` apuntando al sandbox porque `next build` lo carga en modo
producción. Vitest carga únicamente `.env.test.local` y
`.env.development.local`; nunca usa `.env.local` como fallback. Ninguno de estos
archivos se commitea. Las credenciales reales de producción no deben vivir en el
clon normal de desarrollo.

Las variables de los dos proyectos de Vercel son de tipo **Sensitive**: Vercel
no vuelve a mostrar su valor (ni panel, ni API, ni `vercel env pull`, que las
deja vacías). Vercel no sirve como copia de los `.env` locales. Para reconstruir
uno, las llaves de Supabase sandbox salen de su panel, los secretos propios
(`CRON_SECRET`, `UNSUBSCRIBE_SECRET`, `STUDIO_RENDER_SECRET`…) se generan nuevos
con `openssl rand -hex 32` y las llaves de proveedores se crean nuevas en cada
proveedor sin revocar las que usa producción. El paso a paso está en
`docs/performance/ACCIONES-DYLAN.md`.

### CLI de Vercel

El equipo es `james-dylans-projects` y hay dos proyectos del mismo
repositorio: `itmano-crm` (producción) e `itmano-crm-sandbox`. No vincules el
clon con `vercel link`: un `.vercel/project.json` fijaría uno solo, y cada
comando apuntaría a él sin decirlo. Nombra siempre el proyecto y el equipo:

```bash
vercel env ls --environment production --project itmano-crm --scope james-dylans-projects --non-interactive
```

Antes de escribir o borrar una variable de producción, confirma el proyecto en
la salida (`Environment Variables found for james-dylans-projects/itmano-crm`).
Borrar una variable *Sensitive* es irreversible: confírmalo con Dylan.

El login de producción es Magic Link. En sandbox, el acceso local pasa por
`/api/dev/login?secret=<DEV_LOGIN_SECRET>&email=<correo>` y termina en el mismo
callback real. La ruta falla cerrada si la aplicación no apunta al sandbox;
consulta `src/lib/auth/dev-login.ts` y `tests/auth/dev-login.test.ts`.

El seed `supabase/seeds/002_sandbox_datos_prueba.sql` mantiene suficientes leads
para activar quintiles, etapas y series temporales. Sus emails usan
`example.com` para impedir entrega accidental.

## Servicios que siguen siendo reales

Cambiar Supabase a sandbox no neutraliza automáticamente otras credenciales:

- Anthropic y WaveSpeed pueden facturar consumo real.
- Resend puede enviar correo real, salvo lo que detiene el guard de abajo.
- Telegram puede publicar en chats reales. Local y sandbox deben usar el bot
  de pruebas (BotFather); el bot real sólo vive en producción.
- Paddle puede operar contra su entorno configurado.

### Variables y secretos de Telegram

- `TELEGRAM_BOT_TOKEN`: bot de pruebas en `.env.local` e `itmano-crm-sandbox`;
  bot real sólo en `itmano-crm` Production. Las previews de `itmano-crm` heredan
  el token real: no registres el webhook ahí (lo impide
  `src/lib/telegram/webhook-guard.ts`).
- `TELEGRAM_WEBHOOK_SECRET`: distinto por entorno (`openssl rand -hex 32`), en
  Production y Preview de cada proyecto. Sin él el webhook responde 503.
- `NOTIFICATIONS_WEBHOOK_SECRET`: secreto del dispatch; debe coincidir con el
  secreto de Vault `notifications_webhook_secret` de la base del mismo entorno.
- Vault de cada base: `notifications_webhook_secret` y, opcional,
  `notifications_dispatch_url`. Sin la URL el trigger usa la de producción
  (así sigue producción); sandbox la define con
  `https://itmano-crm-sandbox.vercel.app/api/notifications/dispatch`.
- "Registrar webhook" en `/admin/operacion` (sólo desde el despliegue de
  producción de cada proyecto) le dice a Telegram dónde entregar lo que los
  usuarios escriben al bot (`/start <token>`, `/stop`, bloqueos). Telegram lo
  recuerda: sólo hay que repetirlo si cambia el dominio o
  `TELEGRAM_WEBHOOK_SECRET`, o si la tarjeta muestra que no coincide o un error.
  Los avisos salientes no dependen de él.
- `NEXT_PUBLIC_APP_URL=https://app.itmano.com` en `itmano-crm` Production: el
  webhook se registra en ese dominio. Sin ella se usaría
  `VERCEL_PROJECT_PRODUCTION_URL`, que es el dominio propio más corto del
  proyecto (`lm.itmano.com`, de landings) y la guarda lo rechaza. Sandbox no la
  necesita: su dominio es `itmano-crm-sandbox.vercel.app`.

### Auth de sandbox

- Supabase sandbox → Authentication → URL Configuration → Redirect URLs debe
  incluir `https://itmano-crm-sandbox.vercel.app/**`, `http://localhost:3000/**`
  y `https://*-james-dylans-projects.vercel.app/**`. Si la URL que pide el login
  no está, Supabase usa la Site URL (`localhost:3000`).
- Sandbox envía el Magic Link con el Send Email Hook
  (`https://itmano-crm-sandbox.vercel.app/api/auth/send-email`), igual que el
  código espera: `/auth/callback` sólo acepta `token_hash`. Con el correo por
  defecto de Supabase el enlace llega con un `code` y el callback responde
  `auth_callback_failed`; Supabase no deja editar esa plantilla sin SMTP propio.
- El hook de sandbox necesita en `itmano-crm-sandbox` Production
  `SEND_EMAIL_HOOK_SECRET`, `RESEND_API_KEY_ITMANO` (llave propia de sandbox) y
  `EMAIL_TEST_ALLOWLIST`; el guard simula los envíos a cualquier otro
  destinatario. Si el hook falla, nadie entra a sandbox ni a local: desactívalo
  en Authentication → Hooks mientras se corrige.
- Supabase limita los correos de Auth por hora aunque los envíe el hook
  (Authentication → Rate Limits). Con el valor por defecto, unos pocos intentos
  fallidos bloquean el login con "Demasiados intentos".

### Variables de IA

- `ANTHROPIC_API_KEY`: todas las features de IA, siempre vía
  `src/lib/ai/anthropic.ts`.
- `ANTHROPIC_ADMIN_API_KEY`: llave Admin para la conciliación diaria. Sólo en
  Vercel producción (sensitive), nunca en local.
- `WAVESPEED_API_KEY`: imágenes del Estudio y portadas de newsletter, y lectura
  del saldo en el cron. Producción y preview.
- `WAVESPEED_IMAGE_MODEL` (opcional, default `google/nano-banana`) y
  `WAVESPEED_POLL_TIMEOUT_MS` (opcional, default 120000).
- Retiradas en la fase 9: `GOOGLE_AI_API_KEY` y `GEMINI_IMAGE_MODEL`; quítalas
  de Vercel tras desplegar.

### Guard de envíos de Resend

`resendForAccount` instala `src/lib/email/send-guard.ts` sobre cada cliente: si
`NEXT_PUBLIC_SUPABASE_URL` no apunta al proyecto de PRODUCCIÓN, los correos se
SIMULAN (id `simulated_…`, sin llamar a Resend) salvo que todos sus
destinatarios sean `@resend.dev` o estén en `EMAIL_TEST_ALLOWLIST` (emails o
`@dominio` separados por comas, punto y coma, espacios o saltos de línea). Falla cerrado: un entorno mal configurado
simula en vez de enviar. Para probar entregas y webhooks reales usa
`delivered@resend.dev`, `bounced@resend.dev` y `complained@resend.dev`.

Por fuera del guard, `resendForAccount` instala también el registro de cuota
(`src/lib/email/quota-tracking.ts`): cada envío real suma a
`resend_usage_daily` y guarda las cabeceras de cuota de Resend en
`resend_quota_state`. Los envíos masivos leen la cuota restante antes de salir
(`readQuotaRemaining`) y dejan en espera lo que no cabe. Un camino de envío
nuevo debe usar `resendForAccount`, nunca `new Resend()`, o su cuota no se mide.

Los Magic Links salen por el Send Email Hook de Supabase Auth hacia
`/api/auth/send-email` cuando el hook está activo en el proyecto (fase 3 del
plan SaaS; la ruta necesita `SEND_EMAIL_HOOK_SECRET`). En sandbox también pasan
por el guard: sin tu correo en `EMAIL_TEST_ALLOWLIST`, el enlace se simula y no
llega. Volver a SMTP es desactivar el hook en Authentication → Hooks.

Los enlaces de baja y de RSVP necesitan `UNSUBSCRIBE_SECRET`, y
`/api/cron/*` necesita `CRON_SECRET`. Todos los crons (`score-decay`,
`sequence-orchestrator`, `billing-lifecycle`, `platform-ops` y `warm`) los
programa Vercel Cron (`vercel.json`, llamada `GET`) en ambos proyectos; en
sandbox sus correos se simulan por el guard. Cada cron
y los webhooks de Resend, Paddle y del hook de Auth dejan su latido en `cron_heartbeats`
(`withHeartbeat`, `src/lib/ops/heartbeat.ts`): un cron nuevo se envuelve igual y
se registra en `src/lib/ops/jobs.ts`, o el panel de operación
(`/admin/operacion`) no lo vigila. Los endpoints públicos que crean
leads desde el navegador (intake y RSVP) pasan por `public_rate_limit`
(`src/lib/security/public-rate-limit.ts`), que falla abierto. En local pon valores propios (nunca los de
producción) en `.env.development.local`.

Antes de una prueba, comprueba el destino de cada proveedor. Para trabajo que no
necesita esos servicios, elimina o deja vacías sus variables en el archivo local
específico del entorno. Nunca copies secretos a documentación, prompts, logs o
commits.

## Migraciones

1. Crea migraciones mediante Supabase CLI.
2. Revisa SQL, RLS, grants, funciones y side effects.
3. Aplica y verifica primero en sandbox.
4. Ejecuta advisors y las suites remotas pertinentes.
5. Regenera `src/lib/supabase/database.types.ts` desde el proyecto que ya tenga
   el esquema nuevo.
6. Aplica el mismo archivo en producción sin otra confirmación cuando todos los
   gates anteriores hayan pasado.

### Grants explícitos en `public`

Desde el 2026-10-30 Supabase deja de conceder privilegios por defecto a las
tablas y secuencias nuevas de `public` ([changelog 45329](https://supabase.com/changelog/45329-breaking-change-tables-not-exposed-to-data-and-graphql-api-automatically)).
Una tabla creada sin `GRANT` no existe para la Data API, ni siquiera para
`service_role`: el admin client recibe `permission denied`. Las tablas
existentes conservan sus grants.

Toda tabla o secuencia nueva en `public` lleva sus `GRANT` explícitos en la
misma migración que su RLS y sus policies:

```sql
alter table public.tabla enable row level security;
-- policies…
revoke all on public.tabla from anon;   -- salvo que la tabla sea pública
grant select, insert, update, delete on public.tabla to authenticated;
grant select, insert, update, delete on public.tabla to service_role;
```

- `service_role` recibe siempre los cuatro privilegios: crons, webhooks y
  acciones con `createAdminClient()` dependen de ellos.
- `authenticated` recibe al menos `SELECT`; reduce los demás si la tabla sólo
  se escribe desde el servidor (patrón de `116_lead_tags`). RLS sigue siendo la
  que decide qué filas ve cada tenant.
- `anon` nunca recibe privilegios de TABLA. Si una web lee la tabla sin sesión,
  recibe `SELECT` por columna (`047`, `105`, open houses, `tenants.id` para
  `/api/health`). Así una policy `to public` escrita con un descuido no basta
  para abrir una tabla a cualquiera.
- Un `serial` o un `nextval()` explícito necesita además
  `grant usage, select on sequence … to` cada rol que inserte. Las columnas
  `identity` y los `uuid` no.
- Hasta el 2026-10-30, `grant select` no quita lo que ya concedió el default
  ACL. La migración de open houses concede sólo `SELECT` a `authenticated`,
  pero ese rol tiene CRUD completo en ambas bases. Para limitar un rol, haz
  `revoke` explícito; no basta con omitir el privilegio.

Las 43 tablas que existían el 2026-10-11 tienen sus grants escritos en
`supabase/migrations/`. Las 32 que dependían del default ACL los reciben en
`20261011092325_grants_explicitos_tablas_existentes.sql`, así que una base
reconstruida desde las migraciones sigue funcionando.
`20261011140307_anon_sin_privilegios_de_tabla.sql` retiró a `anon` los
privilegios de tabla que el default ACL le había dado en 32 tablas, incluidos
`INSERT`, `UPDATE`, `DELETE` y `TRUNCATE`. Se aplicó en sandbox y producción el
2026-10-11. Las lecturas por columna de las webs y de `/api/health` siguen
igual.

**Sandbox ya aplica el comportamiento nuevo** desde el 2026-10-11 (opt-in
anticipado, ejecutado con `execute_sql`; no es una migración y no se replica a
producción). Una migración sin grants falla allí antes de llegar a producción:

```sql
alter default privileges for role postgres in schema public
  revoke select, insert, update, delete on tables from anon, authenticated, service_role;
alter default privileges for role postgres in schema public
  revoke usage, select on sequences from anon, authenticated, service_role;
```

Para revertirlo en sandbox, los mismos dos `alter default privileges` con
`grant … to anon, authenticated, service_role`. Desde el 2026-10-30 producción
se comporta igual y esta diferencia desaparece.

`tests/schema/grants.test.ts` (dentro de `test:schema`) falla si una tabla de
`public` no tiene RLS, si `service_role` no tiene CRUD completo, si
`authenticated` no puede leerla, si `anon` tiene algún privilegio de tabla, o si
un rol que inserta no tiene `USAGE` sobre la secuencia. Lee el catálogo mediante `table_grants_snapshot()`. Las excepciones deliberadas se
declaran en ese mismo archivo, con su motivo.

No reescribas una migración que ya pudo aplicarse. Añade una migración correctiva.
La 108 introdujo leads de demo en producción con direcciones de proveedores
reales; la 114 los neutraliza con `example.com` sin alterar el historial.

Los cuatro buckets existen en ambos proyectos. No guardes URLs de storage de
producción en filas sandbox. `next/image` también exige que los hosts aprobados
figuren en `images.remotePatterns`.

## CI y deriva

Las suites de base comparten IDs de fixtures y deben correr serializadas. Antes
de ellas, `scripts/assert-supabase-targets.mjs` exige:

- `NEXT_PUBLIC_SUPABASE_URL` → sandbox.
- `PARITY_SUPABASE_URL`, si existe → producción y sólo para comparación.
- Las dos variables de parity se configuran juntas.

El guard no imprime URLs ni llaves. Los secrets de GitHub deben configurarse en
Settings → Secrets and variables → Actions; sus valores no pueden recuperarse
desde el repositorio ni volver a mostrarse desde GitHub.

`test:schema` compara migraciones aplicadas y, cuando tiene credenciales de ambos
proyectos, usa `schema_snapshot()` para evitar falsos positivos causados por
`search_path`. Las excepciones de paridad son temporales y se retiran al cerrar
la migración.

## Build en Vercel y guardas post-build

`npm run build` termina con dos guardas que rompen el build en vez de desplegar
algo que sólo falla en producción: `check-sharp-tracing` (libvips en el bundle de
cada función que usa sharp) y `check-css-bundle` (las clases de
`src/app/dashboard-ui.css` están en el CSS emitido).

`next.config.ts` fija `experimental.turbopackFileSystemCacheForBuild: false`.
Desde Next 16.3 esa caché viene activa y Vercel restaura `.next/cache` del deploy
anterior; el deploy del PR #293 salió con el markup nuevo y el CSS previo (47 KB
sin una regla de `dashboard-ui.css`, el CRM entero como texto plano) con el build
en verde. No reactivarla sin comprobar que `check-css-bundle` pasa en un build
sobre la caché de otro commit. Si un deploy sale roto igualmente, redesplegar sin
"Use existing Build Cache".
