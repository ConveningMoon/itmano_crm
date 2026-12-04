# Plan SaaS: ITMANO listo para clientes que pagan, configuran y usan solos

Creado el 2026-11-18. Fuente de verdad del avance de este plan: la tabla de
estado de abajo. Cada fase tiene su archivo con alcance, tareas, decisiones y
criterio de terminado.

## Objetivo

1. **Autoservicio.** Un cliente nuevo se registra, paga, configura su equipo,
   su dominio, su web y sus avisos de Telegram, y usa el CRM sin escribir a
   ITMANO. Contactar a ITMANO es la excepción (migraciones Partner, problemas).
2. **Supervisión.** Todo lo que paga o aporta ITMANO —cuotas de Resend
   (incluidos los Magic Links de Supabase), crédito de Anthropic y Google,
   almacenamiento, crons— se ve en un solo panel con alertas antes de agotarse.
3. **Planes que se cumplen.** Lo que vende `src/lib/plans.ts` es lo que el
   sistema permite, sin depender de que alguien lo vigile a mano.
4. **Costos bajo control.** Storage optimizado y gasto por cliente medible.
5. **Supabase Pro al final**, cuando lo demás está listo (decisión de Dylan).

Este plan es la petición explícita que `docs/agents/product.md` exige para
empezar el signup autoservicio y el onboarding automático de tenants. Al
cerrar la fase 8, actualiza esa sección de `product.md`.

## Estado

| # | Fase | Archivo | Depende de | Estado |
|---|---|---|---|---|
| 0 | Línea base medida el 2026-11-18 | [00-linea-base.md](00-linea-base.md) | — | ✅ referencia |
| 1 | Seguridad y limpieza rápida | [fase-01-seguridad-limpieza.md](fase-01-seguridad-limpieza.md) | — | ✅ mergeada con el PR #311 (2026-11-20) |
| 2 | Panel de operación y alertas | [fase-02-panel-operacion.md](fase-02-panel-operacion.md) | 1 | 🟨 2A mergeada con el PR #311 (2026-11-20); falta anotar los datos de proveedores y la 2B |
| 3 | Correo: Magic Links, cuotas de Resend y crons | [fase-03-correo-auth-crons.md](fase-03-correo-auth-crons.md) | 2 (tabla de métricas) | 🟨 código mergeado (PR #311, 2026-11-20); hook probado en sandbox (2026-11-30); faltan pasar producción al hook, cron-job.org, Inbound y D8 |
| 4 | Storage: optimización y limpieza | [fase-04-storage.md](fase-04-storage.md) | — (paralela a 2-3) | ✅ mergeada con los PR #322 y #323 (2026-12-01); caché de `/api/img` verificada en producción y huérfanos borrados |
| 5 | Cobros con Paddle Live | [fase-05-cobros-paddle.md](fase-05-cobros-paddle.md) | 1 | 🟨 código mergeado (PR #313 y #314); faltan el catálogo y las variables en Paddle sandbox y Live, la prueba de punta a punta y el primer cobro real |
| 6 | Límites del plan en código | [fase-06-limites-plan.md](fase-06-limites-plan.md) | 5 | ✅ mergeada con el PR #317 (2026-11-28) |
| 7 | Telegram autoservicio | [fase-07-telegram.md](fase-07-telegram.md) | — | ✅ mergeada con los PR #319 y #320 (2026-11-30); webhook registrado y prueba de punta a punta hecha en sandbox |
| 8 | Alta y onboarding autoservicio | [fase-08-alta-autoservicio.md](fase-08-alta-autoservicio.md) | 3, 5, 6, 7 | 🟨 8A+8B en `feat/saas-fase-08-alta` (2026-12-04): migraciones `fase08_registro` y `fase08_registro_reclamo` en producción; faltan `fase08_usuario_nuevo` en producción (antes del merge), el PR y la prueba de punta a punta |
| 9 | Proveedores de IA: gasto y crédito real | [fase-09-proveedores-ia.md](fase-09-proveedores-ia.md) | 2 | ✅ mergeada con el PR #318 (2026-11-29) |
| 10 | Legal, soporte y operación SaaS | [fase-10-legal-soporte.md](fase-10-legal-soporte.md) | 8 | ⬜ pendiente |
| 11 | Supabase Pro (al final) | [fase-11-supabase-pro.md](fase-11-supabase-pro.md) | todas | ⬜ pendiente |

Estados: ⬜ pendiente · 🟨 en curso (rama y fecha) · ✅ hecha (PR y fecha) ·
⏸ bloqueada (motivo).

Orden recomendado: 1 → (2, 4 y 7 en paralelo si hay dos sesiones, nunca en
la misma rama) → 3 → 5 → 6 → 9 → 8 → 10 → 11. La fase 8 es la grande y
necesita casi todo lo anterior.

## Cómo retomar este plan en otra sesión

1. Lee `AGENTS.md`, este README y el archivo de la fase que toca.
2. `git fetch --prune` y busca si la fase ya tiene rama (`git branch -a`).
   Una rama, un dueño: no edites la rama de otra sesión en curso.
3. Para una fase sin rama: crea `feat/saas-fase-NN-<tema>` desde `main`.
4. Antes de escribir código, convierte la fase en spec y plan de tareas con
   el flujo habitual (`docs/superpowers/specs` y `docs/superpowers/plans`).
   Este archivo dice **qué** y **por qué**; el plan de la fase dice **cómo**.
   `docs/superpowers/` está en `.gitignore`: el plan es local. Las decisiones
   de diseño que otra sesión necesita se copian al archivo de la fase.
5. Marca la fase 🟨 en la tabla de estado en el primer commit de la rama.
6. Al terminar: verificación de `AGENTS.md`, commit, push, marca ✅ con el
   número de PR (Dylan abre el PR) y anota en "Registro" lo aprendido que
   cambie otras fases.
7. Si una decisión pendiente bloquea, márcala ⏸ y pregúntala a Dylan; no la
   inventes.

## Decisiones tomadas

| Fecha | Decisión |
|---|---|
| 2026-11-18 | Supabase pasa a Pro al final de todo el proceso (fase 11). |
| 2026-11-18 | A&J mantiene su propia cuenta de Resend (plan Free); no se migra a ITMANO. |
| 2026-11-18 | Objetivo de producto: autoservicio tipo SaaS (pagar, configurar, usar) con el mínimo contacto con ITMANO. |
| 2026-11-18 | Los Magic Links salen de la cuenta de Resend de ITMANO: su cuota se supervisa. |
| 2026-11-20 | D3: Partner autoservicio con catálogo $249/mes + $49/mes por login extra (cantidad en Paddle); precio negociado sólo por excepción. |
| 2026-11-28 | D4: límite de leads blando; aviso al 80%, bloqueo de altas manuales, importaciones y API de agente al 110%; el intake nunca se bloquea. |
| 2026-11-28 | D5: la prueba sin pago se degrada sola al día 15 (estado `expired`), con avisos a 3 días y el día del vencimiento. |
| 2026-11-29 | D7: crédito de IA prepagado y manual; alerta con saldo < $5 o < 3 días al ritmo actual. |
| 2026-12-02 | D2: la prueba de 14 días no pide tarjeta (email verificado, sin dominio propio). Con plan de pago, checkout justo después del registro; si lo cierra, queda en prueba. Antiabuso: límites de intentos, correos desechables y BotID básico. |

## Decisiones pendientes de Dylan

Cada fase las repite donde aplican. Respóndelas antes de empezar esa fase.

| # | Pregunta | Recomendación | Fase |
|---|---|---|---|
| D1 | ¿Qué plan tiene hoy la cuenta de Resend de ITMANO? | Si es Free (100/día), pasar a Pro ($20) antes del primer cliente nuevo | 3 |
| D6 | Envíos masivos de A&J con Resend Free (100/día) | Repartir el envío en días o que A&J suba de plan; decidir con A&J | 3 |
| D8 | ¿A dónde van las respuestas de un equipo con dominio propio? (el MX del dominio es su buzón real) | Subdominio de respuestas (`reply.dominio.com`) con reenvío al agente | 3, 8 |

## Registro

Anota aquí, con fecha, lo que una fase descubrió y cambia a otra.

- 2026-11-18 — Plan creado a partir del análisis del sistema (PDF local
  `out/ITMANO-mapa-del-sistema.pdf`, no versionado).
- 2026-11-18 — Fase 1: el SDK de Resend lee `process.env.RESEND_API_KEY` (la
  cuenta de A&J) cuando recibe una llave vacía. Cualquier cliente nuevo de
  Resend (fase 3: hook de Auth, wrapper de cuotas) debe crearse con
  `resendForAccount`, nunca con `new Resend()` directo.
- 2026-11-18 — Fase 1: nunca ha entrado una respuesta de lead (Resend Inbound
  sin configurar). La tarea de llaves inbound pasó a la fase 3.
- 2026-11-18 — Fase 2: el build local falla a ratos al bajar fuentes de Google
  (`curl` a fonts.googleapis.com da error SSL 35, red local). No es del código;
  reintentar o verificar en Vercel.
- 2026-11-18 — Fase 1: los tokens de CONDUIT vencieron el 2026-11-15. Si
  CONDUIT sigue activo, hay que emitir tokens nuevos.
- 2026-11-19 — Fase 3: el código de D6 ya está: un envío masivo que no cabe en
  la cuota del día sale en partes y sigue solo al día siguiente. Lo que queda
  de D6 es comercial (si A&J sube de plan). Para que la guardia actúe hay que
  anotar la cuota de cada cuenta en `/admin/operacion`.
- 2026-11-19 — Fase 3: con Vercel Cron, los crons también corren en el
  proyecto sandbox. Sus correos se simulan por el guard. Un cron nuevo con
  efectos externos que no pasen por Resend (Telegram, IA) debe comprobar el
  entorno antes de actuar.
- 2026-11-19 — Fase 3: Inbound en un dominio propio choca con el buzón real
  del equipo (MX). Decisión D8 nueva; afecta a las instrucciones de DNS de la
  fase 8C.
- 2026-11-28 — Fase 6: la tabla `subscriptions` tiene el CHECK
  `subscriptions_trial_ends_at_coherent` (migración 055); una fila `trial` o
  `expired` debe conservar `trial_ends_at`. Cualquier escritura de estado debe
  respetarlo (la migración `20261128160000` lo relajó para `expired`).
- 2026-11-28 — Fase 6: `trial` y `expired` salen sólo por el checkout de Paddle
  (o `super_admin`); no hay solicitud comercial desde esos estados.
- 2026-11-28 — Fase 6: la automatización de correo para al 100% del tope del
  plan y el envío humano sigue hasta el 110%; los runs pausados por cuota se
  reanudan al subir de plan.
- 2026-11-28 — Fase 6: la fase 8 debe usar `assertEntitlement` /
  `assertEmailQuota` en toda ruta nueva que cree leads, publique propiedades o
  envíe correo a leads.
- 2026-11-28 — Fase 6: `tests/billing/entitlement-gates.test.ts` falla si una
  vía nueva escribe leads, publica o envía correo sin compuerta; sus listas
  blancas llevan el motivo de cada excepción.
- 2026-11-29 — Fase 9: Google AI se retiró; las imágenes del Estudio y las
  portadas de newsletter salen por WaveSpeed.
- 2026-11-29 — Fase 9: los errores de crédito de Anthropic se centralizan en
  `src/lib/ai/anthropic.ts`. Toda feature de IA nueva debe usar `getAnthropic` /
  `withAnthropicErrors`; un test estático falla si aparece `new Anthropic(`
  fuera del módulo.
- 2026-11-29 — Fase 9: el cron de operación lee proveedores externos (saldo de
  WaveSpeed, conciliación de Anthropic) como avisos: nunca ponen el job en rojo.
- 2026-11-29 — Fase 9: tras el merge del PR #318 quedan pasos de Dylan:
  generar una portada real en producción y revisar al día siguiente la tarjeta
  de WaveSpeed en el panel de operación, y quitar `GOOGLE_AI_API_KEY` de los
  proyectos de Vercel `itmano-crm` e `itmano-crm-sandbox`.
- 2026-11-29 — Fase 7: `createAdminClient()` no lleva el genérico `<Database>`,
  así que `tsc` no detecta un `.eq()` sobre una columna inexistente
  (`user_profiles` se filtra por `id`, no por `user_id`). `columns()` sólo
  valida los `.select()`. Las lecturas nuevas deben tener un test remoto contra
  sandbox; tipar el admin client queda pendiente.
- 2026-11-29 — Fase 7: sandbox reparte notificaciones hacia
  `itmano-crm-sandbox.vercel.app` (Vault `notifications_dispatch_url` +
  secreto propio). Una notificación insertada en sandbox puede enviar Telegram
  con el bot que tenga ese proyecto: usa siempre el bot de pruebas allí.
- 2026-11-30 — Fase 7: `VERCEL_PROJECT_PRODUCTION_URL` es el dominio propio
  más corto del proyecto, y en `itmano-crm` es `lm.itmano.com` (landings), no
  `app.itmano.com`. El primer registro del webhook cayó ahí. Producción define
  `NEXT_PUBLIC_APP_URL=https://app.itmano.com` y la guarda rechaza los hosts de
  páginas alojadas (PR #320). Cualquier código nuevo que necesite el dominio de
  la app debe usar `NEXT_PUBLIC_APP_URL`, no esa variable.
- 2026-11-30 — Fase 3: el Send Email Hook quedó activo en sandbox, con
  `RESEND_API_KEY_ITMANO` propia, `SEND_EMAIL_HOOK_SECRET` y
  `EMAIL_TEST_ALLOWLIST`. Supabase aplica igual su tope de correos de Auth por
  hora: con el valor por defecto (2/h) unos pocos intentos fallidos bloquean el
  login; en sandbox se subió en Authentication → Rate Limits.
- 2026-12-01 — Fase 4: las fotos se pueden servir por `/api/img/<bucket>/<ruta>?w=`
  (anchos 320–1920, `fmt=jpeg` para correos y Open Graph). Toda página, correo
  o prompt nuevo que muestre imágenes de Storage debe usar `imageRouteUrl()`,
  no la URL de Supabase. Todo borrado nuevo de archivos debe pasar por
  `filterUnreferenced()` (`src/lib/storage/references.ts`). Las rutas que usan
  sharp se declaran en `outputFileTracingIncludes` por prefijo: una llave con
  corchetes (`/leads/[id]`) no casa y el check del build la rechaza.
- 2026-12-01 — Fase 4: línea base de egress de producción (Supabase → Usage,
  15–30 nov): ~12 MB/día sin caché (~0,4 GB/mes) y ~75 MB cacheados en el
  periodo, < 10 % de los 5 GB de Free. Vercel no devuelve `s-maxage` al
  navegador (sólo `max-age`); para comprobar el CDN mira `x-vercel-cache`
  (MISS y luego HIT). En Windows, `curl` necesita `--ssl-no-revoke`.
- 2026-12-02 — Fase 8: Supabase Auth tenía el registro público abierto (`disable_signup=false`) en sandbox y producción; debe estar cerrado y el cron `platform-ops` avisa si no lo está. El único registro es
  `/registro` y el usuario lo crea el servidor al confirmar el correo. Todo tenant nuevo
  (registro o Centro de control) nace con `provisionTenant()`
  (`src/lib/tenants/provision.ts`, RPC `provision_tenant`, todo o nada). Los slugs se
  validan sólo con `src/lib/tenants/slug.ts`; una ruta pública nueva en la raíz debe
  añadirse a `RESERVED_SLUGS` y al matcher de `src/proxy.ts`, que ahora compara palabras
  completas. `getTenantRow` lee `onboarding_dismissed_at`: las migraciones de esta fase
  van a producción antes que el código.
