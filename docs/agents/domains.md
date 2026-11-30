# Decisiones por dominio

## Email

`email_sends` es la fuente autoritativa. Las tasas se calculan por lead distinto,
no por número bruto de eventos. No se muestra open rate; reply rate requiere que
Resend Inbound y sus MX estén configurados.

`processSequenceRun` procesa una corrida por ID; el llamador determina
elegibilidad. El primer email se envía en proceso después de inscribir, no por
HTTP a la propia aplicación. Si falla, la inscripción permanece y el cron puede
reintentar.

Una secuencia se activa de tres formas (`email_sequences.activation_type`):

- `form` — el lead envía el formulario de un canal vinculado. Es el único tipo
  que auto-inscribe, y el guard de `enrollLeadInSequence` es positivo: comprueba
  que sea `form`, no que no sea otro.
- `manual` — alguien inscribe leads desde `/emails/[id]`.
- `tag` — la dispara una etiqueta del lead (ver *Etiquetas de leads*). Es un
  correo OBLIGATORIO, como los hitos del proceso de compra: no se borra ni admite
  inscripción manual, y no se puede enganchar a una fuente.

`/emails` separa las cuatro en pestañas (`?tab=secuencias|grupales|etiquetas|cierre`) porque
las obligatorias no se lanzan, se configuran: su pregunta es si está escrita la
versión de cada idioma.

La identidad de envío vive en el tenant:

- Esencial y trial: dominio compartido ITMANO con nombre visible del tenant.
- Growth y Partner: dominio propio verificado.
- Auth de Supabase usa la identidad común aprobada.

Todos los envíos leen `tenants.email_from_address`. No introduzcas remitentes de
A&J en código.

Remitente por agente (`senderFromForAgent`, `src/lib/services/sender-identity.ts`):
sobre un dominio propio verificado, cada correo sale con el nombre del agente
que lo firma y la parte local de su email sobre el dominio del equipo
(`mela@ajrealestateva.com` → `"Melany" <mela@mail.ajrealestateva.com>`). Resend
acepta cualquier dirección de un dominio verificado, así que no requiere DNS
por agente. Owner/super pueden fijar la parte local de cada agente en
Configuración → Email (`agents.sender_local_part`, única por tenant); vacía se
deriva de su email. En el dominio compartido de ITMANO no se aplica: ahí la dirección es
`<slug>@mail.itmano.com` y es la que identifica al tenant. El webhook inbound
resuelve el tenant por dirección exacta, por slug en el dominio compartido o por
dominio propio (`matchInboundTenant`).

Alta del dominio de un tenant (super_admin, `/admin` → Dominio de envío): agregar
el subdominio (`mail.cliente.com`), cargar los registros DNS, pulsar Verificar y,
con el dominio verificado, fijar el remitente por defecto. Sin ese remitente los
correos siguen saliendo por el dominio compartido. Antes de cambiar envíos, revisa guards de `email_blocked`,
cancelación de secuencias, unsubscribe y reputación del dominio.

Las secuencias por etiqueta se crean automáticamente para cada combinación de
etiqueta obligatoria e idioma atendido; no dependen de que alguien pulse un alta
manual. La pestaña importa todo el catálogo en un único JSON identificado por
`tag_slug + language`, según el contrato de `src/lib/email-sequence-import.ts`.
En la matriz, el hueco real es `incompleta` (la secuencia existe sin pasos), no
`falta`: los triggers la crean vacía. Con permiso, ambos estados muestran
"Escribir"; `incompleta` enlaza a `/emails/<id>` y `falta` crea la secuencia.
`send_at_hours` representa horas acumuladas desde que se aplica la etiqueta y
la base lo convierte a `delay_hours` relativo. Las restricciones horarias son
independientes por combinación. Una secuencia con runs conserva su `step_order`
histórico y sólo admite por importación horarios posteriores al último paso.

No expongas rutas públicas de smoke test que acepten destinatario o HTML
arbitrarios. Usa una herramienta local o administrativa con allowlist, auditoría
y rate limit.

## Formularios

`form_submissions.answers` guarda un snapshot ordenado y autodescriptivo de
`{ key, question, value, label }`; no existe un esquema global de formularios.
PII primaria vive en `leads`, no se duplica en answers.

`form_submissions` sirve para visualizar el envío; `lead_events` es el log
append-only que alimenta scoring. Se escriben ambos.

- Lead único por `(tenant_id, email)`.
- Para lead magnets y eventos, submission único por `(lead_id, channel_id)`.
- Contact form, ManyChat y manual pueden registrar una fila por envío.

La importación CSV/XLSX acepta hasta 500 filas y las columnas documentadas en el
formulario de `leads/new`. Mantén escritura transaccional y rollback en fallo
parcial.

## Propiedades

`properties` alimenta el CRM y el sitio público. La exposición anónima requiere
dos capas: RLS sólo para `published_to_web=true` y grants únicamente sobre
columnas públicas. Un `select('*')` anónimo puede y debe fallar.

Los medios están en `property-media` y las subidas privilegiadas pasan por
servidor. Cuando otro host consuma imágenes, añádelo deliberadamente a
`images.remotePatterns` del proyecto correspondiente.

Vercel rechaza con `413` (texto plano, antes de ejecutar el código) todo cuerpo
de función de más de 4.5 MB. Por eso las subidas a `/api/properties/media` y
`/api/newsletters/media` usan `postMedia` y `prepareImageForUpload`
(`src/lib/uploads/`): el navegador reduce las fotos pesadas a WebP de 1920 px
antes de enviar y los errores dicen la verdad. En el servidor toda foto se
recodifica a WebP de 1920 px como máximo, calidad 78 (`MAX_IMAGE_DIMENSION` e
`IMAGE_QUALITY` en `src/lib/uploads/limits.ts`, conversión en
`src/lib/images/convert.ts`): fotos de propiedades, imágenes de newsletters
(editor y portadas de IA) e imágenes de páginas alojadas y foto de agente en
`tenant-assets`. El logo del tenant NO se convierte: va en los correos de open
house, donde WebP no se ve, y admite SVG. El máximo por archivo es
`MAX_FILE_BYTES_PER_REQUEST` (4 MB); un PDF o GIF que lo supere se rechaza con un
mensaje claro. No hagas `fetch` directo a esas rutas (`tests/uploads` lo vigila).
Pasar de 4 MB exige saltarse la función con una URL firmada de Storage. Las Server
Actions con archivos (PDF de IA, secuencias, fuentes, estudio) tienen el mismo
techo aunque sus mensajes digan 10 MB.

## Imágenes públicas (`/api/img`)

Las imágenes públicas de Storage se sirven redimensionadas desde el dominio de la
app y cacheadas en el CDN de Vercel, para que cada visita no descargue el
original de Supabase (egress). Helper puro en `src/lib/images/image-route.ts`;
ruta en `src/app/api/img/[bucket]/[...path]/route.ts`.

- Forma: `/api/img/<bucket>/<ruta del objeto>?w=<ancho>[&fmt=jpeg]`. Se obtiene
  cambiando el prefijo `${NEXT_PUBLIC_SUPABASE_URL}/storage/v1/object/public/`
  por `${appOrigin()}/api/img/`. Buckets: `property-media`, `newsletter-media`,
  `tenant-assets`, `studio-images`; otro → 404.
- Anchos: 320, 640, 960, 1280, 1920. Salida WebP; `fmt=jpeg` da JPEG con fondo
  blanco para Open Graph y correos.
- URL canónica obligatoria: otro `w`, `w` ausente (1280), otro `fmt`, otro orden
  o parámetros extra → `308` a la canónica. Así hay como mucho 10 variantes por
  imagen y variar la query no fuerza descargas del original. La ruta también es
  canónica: cada segmento con `encodeURIComponent` (`canonicalImageRoutePath`);
  `%61bc.webp` u otra codificación → el mismo `308`, una sola vez. Construye
  las URLs siempre con `imageRouteUrl`, que emite esa forma.
- Caché: un año `immutable` en los buckets de rutas únicas por subida; un día con
  `stale-while-revalidate` en `studio-images` (se sobrescribe `final.png`); 404
  del original, 60 s; errores de red, `502 no-store`. GIF, SVG, animadas, no
  imágenes, originales de más de 15 MB o lo que sharp no puede procesar
  (formato no soportado, más de 50 MP con `limitInputPixels`) → `302` al
  original con una hora de caché.
- Bajo `/api`: el matcher de `src/proxy.ts` la excluye y funciona igual en
  `app.itmano.com` y en los subdominios alojados.
- Uso en código: `imageRouteUrl(url, ancho)` (relativa) e `imageRouteSrcSet` en
  páginas con `<img>` o `url()` propios; `{ absolute: true, format: 'jpeg' }`
  para la imagen Open Graph de `/nl` (1280) y las fotos de los correos de open
  house (640). Lo que ya usa `next/image` no cambia. Una URL que no es de
  Storage (externa, `/itmano_banner.webp`) se devuelve igual.
- Las URLs crudas de Storage guardadas en la base y las usadas por sitios
  externos siguen funcionando; la ruta no las sustituye. Una web hecha a mano
  (la de A&J lee `properties` por REST anónimo) migra cambiando sólo el prefijo.
  El prompt de integración de newsletters ya lo explica (sección "Imágenes").

## Borrar archivos de Storage

Un archivo público (`property-media`, `newsletter-media`, `tenant-assets`,
`studio-images`) se borra sólo si ningún texto de la base lo menciona. El
criterio vive en Postgres y es el mismo para todo:
`public.is_storage_object_referenced(bucket, name)` por objeto,
`storage_objects_still_orphaned(bucket, names, min_age)` por lote y
`find_storage_orphans(min_age)` para la detección diaria (migraciones
`fase04_storage` y `fase04_storage_referencias`; sólo `service_role`).

- En código usa `filterUnreferenced(db, bucket, names)`
  (`src/lib/storage/references.ts`) antes de cada `remove`, **después** de
  borrar o actualizar la fila dueña: antes, esa fila lo sigue referenciando y no
  se borraría nunca. Si la comprobación falla, el archivo se conserva.
- Lo que quede lo reporta `/admin/operacion` (huérfanos de más de 7 días); el
  botón "Borrar huérfanos" recomprueba cada lote revisado con
  `storage_objects_still_orphaned` antes de borrar.

## Newsletters

Cada tenant tiene una newsletter implícita: una fila de
`acquisition_channels` con `channel_type='newsletter'`. No se modelan múltiples
series. La categoría de cada edición clasifica contenido, no crea otra audiencia
o secuencia.

La lectura pública combina policy de RLS y grants de columnas. Mantén
`PUBLIC_EDITION_COLUMNS` alineado con el grant real; verifícalo contra sandbox.

La firma separa persona y organización. `author_name`, `author_org_name` y
`author_avatar_url` se desnormalizan para congelar el estado de una edición
publicada. `author_agent_id` es interno. Sin foto, cada superficie deriva sus
iniciales; no lleves colores internos del CRM al sitio del cliente.

Las estadísticas viven en `src/lib/data/newsletter-stats.ts`; la atribución de un
suscriptor corresponde a la edición desde la que se registró.

## Carpetas

Las carpetas de `/sources` y `/emails` (migración 115) son **personales**: cada
usuario tiene las suyas y la organización de uno no se le impone a nadie más.
`folders.owner_user_id` es parte de la identidad de la carpeta y `folder_items`
guarda la pertenencia con dos FK anulables —`channel_id` o `sequence_id`—, así
que borrar una fuente o una secuencia limpia sus filas por cascada.

- `kind` separa los dos catálogos: `source` para fuentes, `sequence` para emails.
- Un elemento está en una sola carpeta por usuario (índices únicos parciales).
  Mover es "sacar de donde esté y volver a poner".
- Son una capa de VISTA, no de permisos: quién ve qué lo siguen decidiendo
  `scopeFor` y RLS. Por eso la página filtra primero y agrupa después
  (`groupByFolder`), y una carpeta nunca revela algo que el usuario no vería.
- Sus policies no siguen el patrón `is_super_admin() or tenant_id = ...` del
  resto del repo: filtran por dueño, porque una carpeta ajena no es asunto del
  super_admin.
- En `/sources` sólo agrupan en el tab "Todos". Los tabs por tipo y "Archivados"
  siguen mostrando listas planas.
- Borrar una carpeta no borra su contenido: los elementos vuelven a "Sin carpeta".

Fuente inicial: `src/lib/data/folders.ts`, `src/app/(dashboard)/folder-actions.ts`
y `src/components/dashboard/folders.tsx`.

## Etiquetas de leads

Las etiquetas (migración 116) son lo que una PERSONA decide sobre un lead:
"contactado sin respuesta", "pre-aprobado", "cliente de otro agente". No
duplican nada de lo que ya está modelado — `stage` lo mueve el embudo,
`quality_band` y `urgency` los calcula el scoring, y de dónde vino el lead lo
dicen `traffic_source` y `acquisition_channel_id`.

- Son del TENANT, no personales como las carpetas de la 115: disparan
  automatización y sostienen supervisión compartida, así que sus policies sí
  siguen el patrón `is_super_admin() or tenant_id = ...`. El insert de una
  asignación exige además que ese tenant sea dueño del lead y de la etiqueta.
- Etiquetar NO escribe un `lead_event`: el trigger de scoring refresca
  `last_event_at` en todo insert, y anotar "no contestó" marcaría al lead como
  recién activo. La fecha y el autor viven en la fila de asignación.
- No hay acción masiva. Una etiqueta puede mandar correos, así que etiquetar 180
  leads de un clic serían 180 correos reales. Asignar es por lead y el permiso es
  el de escritura del lead; el catálogo lo administran owner/super_admin.
- El `slug` es el identificador estable (viaja en `?tag=` de `/leads`) y
  renombrar NO lo recalcula. Un slug que ya no existe devuelve lista vacía, no la
  lista completa.
- `leads_list.tag_ids` agrega las etiquetas con una subconsulta escalar: los
  conteos de la cabecera no la pagan y el filtro se aplica sobre lo que ya pasó
  tenant, agente y etapa.
- El catálogo por defecto lo crea `seed_default_lead_tags(tenant)`, que también
  llama `createTenant`. Es configuración de producto, no de un cliente: no
  incluye ninguna etiqueta de procedencia (eso es `traffic_source`) ni de bloqueo
  de envíos (eso es `leads.email_blocked`).

`requires_sequence` marca las etiquetas que deben mandar correo. Cuáles son es un
DATO del tenant, no una lista en el código. Para esas, `email_sequences` lleva
una secuencia creada automáticamente por `(etiqueta, idioma)` con
`trigger_tag_id` (`on delete restrict`):

- El idioma se resuelve con `resolveLeadEmailLanguage`, la misma regla que los
  correos de cierre: el del lead si su agente lo atiende, inglés si no. Manda el
  agente porque firma el correo y recibe la respuesta.
- Si falta la versión de ese idioma, la etiqueta se pone y no se envía nada.
  Mandar en otro idioma es peor; el hueco se ve en `/emails?tab=etiquetas`.
- Quitar la etiqueta cancela la corrida activa (`cancelled_reason =
  'tag_removed'`).
- Las guardas del disparo son las de `enrollLeadInSequence` más dos propias:
  etapa dentro del embudo vivo e idioma disponible.

Fuente inicial: `src/lib/leads/tags.ts`, `src/lib/data/lead-tags.ts`,
`src/lib/services/enroll-lead-by-tag.ts` y `src/lib/data/tag-sequences.ts`.

## Open houses

Un open house es un evento con fecha que vive en una propiedad y se repite (la
misma casa se abre varios sábados), por eso tiene tabla propia
(`open_houses`, migración `open_houses`) y no es una fuente. Es el PRIMER envío
masivo del producto: todo lo demás sale lead por lead.

- Sólo lo usan tenants cuyos correos salen de su PROPIO dominio verificado
  (`resolveOpenHouseSender` → `usesSharedDomain`). Un anuncio desde el dominio
  compartido de ITMANO pondría en riesgo la entrega de todos los tenants. Se
  vuelve a comprobar en cada envío: un tenant que se degrada después de
  programar no manda nada.
- Cualquier rol crea un open house (las propiedades son visibles para todo el
  equipo); lo gestiona quien lo creó, el owner o ITMANO.
- Estados: `draft` → `scheduled` → `cancelled`. "Terminado" se deriva de
  `ends_at`. Un borrador no es público ni envía nada; se borra. Uno confirmado
  se reprograma o se cancela, nunca se edita en silencio.
- La audiencia del anuncio son leads con las etiquetas elegidas (`any`/`all`).
  Una lista vacía no selecciona a nadie. Los slugs preseleccionados
  (`pre-aprobado`, `contactado-sin-respuesta`) son del catálogo por defecto del
  producto; si el tenant los cambió, no se preselecciona nada.
- Hasta 3 idiomas (los de un lead: es, en, pt), cada correo con su versión por
  idioma: contenido del CRM (composer, con IA) o template de Resend. El lead
  recibe el suyo con `resolveLeadEmailLanguage`; sin versión, no recibe nada.
- Correos: `announcement` (a la audiencia), `reminder` (sólo a quien
  confirmó), `update` y `cancellation` (sólo a quien recibió el anuncio o
  respondió; nunca gente nueva). Reprogramar o cancelar DESPUÉS del anuncio
  exige escribir el aviso; antes, no se avisa a nadie. No se permite un cambio
  mientras algo se está enviando o hay un aviso pendiente (`planReschedule`,
  `planCancel`).
- Conflictos de agenda: un `EXCLUDE` impide dos open houses vivos solapados en
  la misma propiedad; el anuncio sale antes del inicio, el recordatorio
  después del anuncio y antes del inicio; una hora que no existe por cambio de
  horario se rechaza. Todo en `src/lib/open-houses/schedule.ts`.
- Envío: el anuncio "al confirmar" sale en proceso con `after()`; lo
  programado lo despacha la etapa 0 del orquestador horario
  (`dispatchDueOpenHouseEmails`, tope de 45 s por ejecución). Claim optimista,
  destinatarios congelados con PK `(email_id, lead_id)`, lotes de 100 por la
  API batch de Resend con `Idempotency-Key`, y un 429 o una excepción dejan el
  correo `pending` con el error visible. Cada envío escribe `email_sends`
  (`send_type = 'open_house'`) para que rebotes y bajas bloqueen al lead.
- Remitente: `open_houses.sender_agent_id` elige a nombre de qué agente salen
  TODOS los correos (nombre visible sobre el correo verificado del equipo,
  firma y `reply_to`). NULL = cada lead lo recibe de su propio agente.
- Diseño: a diferencia de los demás correos del CRM (texto personal sin marca),
  el open house usa su propia plantilla (`src/lib/open-houses/email-template.ts`):
  logo, portada + dos fotos de la galería, tarjeta de fecha y lugar, y botones
  (confirmar, ver la propiedad, calendario, cómo llegar). El texto del
  composer va entre la tarjeta y los botones y NO lleva enlaces. La vista
  previa y el envío renderizan con el mismo contexto (`open-house-email.ts`).
- Zona horaria: la de un open house nuevo es la del negocio —`tenants.timezone`
  del perfil o, si está vacía, la deducida de `primary_areas`
  (`src/lib/time-zones.ts`)—, nunca la del navegador de quien lo crea.
- No se escribe `lead_event` por envío (marcaría a cientos de leads como
  activos). Lo que puntúa es CONFIRMAR asistencia: `event_submission` (+20) una
  vez por open house (`dedup_key = open_house_rsvp:<id>`).
- RSVP: el enlace del correo abre `/web/<tenant>/rsvp/<token>` (firmado con
  `UNSUBSCRIBE_SECRET` y prefijo propio) y responde con un botón, nunca con el
  GET — los escáneres de enlaces visitan cada URL. La web usa
  `POST /api/open-houses/<id>/rsvp` (CORS abierto, honeypot); un email nuevo
  crea el lead para el agente del open house. `rsvp` es slug de propiedad
  reservado.
- Web: la ficha alojada (y su iframe) muestra la cuenta regresiva sola. La web
  propia lee `open_houses` con `anon` por columnas (`PUBLIC_OPEN_HOUSE_COLUMNS`,
  atado al GRANT por test) y sólo ve confirmados o cancelados de propiedades
  publicadas. El prompt para esa web lo genera `integration-prompt.ts`.

Fuente inicial: `src/lib/open-houses/*`, `src/lib/services/open-house-*.ts`,
`src/lib/data/open-houses.ts` y `src/app/(dashboard)/properties/open-house-actions.ts`.

## Correos grupales

Un correo manual, una sola vez, a un grupo de leads (`/emails?tab=grupales`,
`email_broadcasts`). Es el segundo envío masivo del producto: mismas garantías
que el de open houses y el mismo envío por lotes (`src/lib/email/batch-send.ts`).
No es una campaña automática: nada lo dispara salvo una persona que confirma.

- Sólo tenants con dominio propio verificado, por la misma razón que los open
  houses (`resolveOpenHouseSender` con mensaje propio). Se recomprueba en cada
  ejecución.
- Audiencia: se guarda como filtro (`src/lib/broadcasts/audience.ts`), no como
  lista. `segment` usa los criterios de `/leads` más varias etiquetas (`any`/`all`)
  y varias etapas; `manual`, leads elegidos a mano. Desde `/leads` se abre un
  borrador con la selección o con los filtros activos. Sin criterios no se
  selecciona a nadie: "sin filtro" nunca significa "todos". La lista real se
  congela al enviar, con PK `(broadcast_id, lead_id)`.
- Permisos: cualquier rol envía. Un agente sólo alcanza a sus leads
  (`scope_agent_id`, reaplicado al congelar aunque el filtro pida otra cosa) y
  firma a su nombre.
- Topes: `MAX_BROADCAST_RECIPIENTS` (2.000) por envío y `emailsPerMonth` del plan
  como techo duro (`monthlyEmailAllowance`). Es el único flujo que hace cumplir
  ese límite en código, porque un clic puede gastar el mes entero. El envío se
  comprueba ENTERO contra el cupo: o cabe o no sale ninguno.
- CAN-SPAM: un correo grupal es comercial, así que no sale sin
  `tenants.postal_address`, que va en el pie. La dirección se edita en la pantalla
  del envío (owner/super_admin). Los demás correos del CRM no la llevan.
- Guarda de reputación (`broadcastGuardReason`): antes de cada lote se leen
  rebotes y quejas de `email_broadcast_metrics`. Una queja de spam o más del 5% de
  rebotes (con 20 leads o más) dejan el envío en `paused` con el motivo. Reanudar
  es una decisión de una persona: fija `guard_overridden_at` y la guarda deja de
  evaluarse para ese envío.
- Cancelar detiene lo que falta (se relee el estado antes de cada lote); lo
  entregado no se deshace. Sólo un borrador se borra.
- Confirmar exige el número de destinatarios que vio quien confirma: si la
  audiencia cambió, se le vuelve a preguntar.
- Idioma, remitente y `reply_to`: las reglas de open houses. Sin versión en su
  idioma, el lead no recibe nada. Diseño: texto personal de `renderEmail`, sin
  plantilla de marca.
- No escribe `lead_event` por envío ni etiqueta a nadie. `email_sends`
  (`send_type = 'broadcast'`, `broadcast_id`) atribuye clicks, respuestas, rebotes
  y bajas.
- Programar tiene la granularidad del orquestador horario; "enviar ahora" corre
  con `after()` y lo que no alcance lo retoma el orquestador.

Fuente inicial: `src/lib/broadcasts/*`, `src/lib/services/broadcast-*.ts`,
`src/lib/data/email-broadcasts.ts` y `src/app/(dashboard)/emails/broadcast-actions.ts`.

## Avisos por Telegram

Cada usuario con login (owner, agente, super_admin) conecta su Telegram desde
Configuración → Telegram; el super_admin también desde `/admin/operacion`.
`provisionOwner` ya no pide chat ID. Los agentes sin login no reciben Telegram:
sus avisos van al owner.

El super_admin conectado recibe las alertas de plataforma
(`platform-alerts.ts`, crons de operación y crédito de IA), las solicitudes de
`platform-requests.ts` y su propio aviso de prueba; no recibe los avisos de los
tenants (leads, respuestas, eventos, equipo, cuenta), que sólo van al agente
asignado y a los `agent_owner` de cada tenant. Silenciar grupos o el alcance no
afecta a las alertas de plataforma.

- **Conexión:** `createTelegramLink()` (`settings/telegram-actions.ts`) crea un
  token de 32 bytes (base64url, 43 caracteres), de un solo uso y 10 minutos;
  sólo se guarda su sha256 en `telegram_link_tokens`. Devuelve
  `https://t.me/<bot>?start=<token>` (el username sale de `getMe`). Un enlace
  nuevo invalida los anteriores. La UI hace polling a `getTelegramStatus()`.
- **Webhook** `POST /api/webhooks/telegram`: exige
  `X-Telegram-Bot-Api-Secret-Token` = `TELEGRAM_WEBHOOK_SECRET` (503 sin
  variable, 401 si no coincide; el resto responde 200 para que Telegram no
  reintente). Sólo chats privados, rate limit por chat (`public_rate_limit`,
  20/min) y respuesta en el mismo HTTP. `/start <token>` consume el token con un
  `update ... returning` atómico y guarda `telegram_chat_id` y
  `telegram_linked_at`; `/stop` y `my_chat_member` con `kicked` limpian ese
  chat en todos los perfiles. El `user_id` sale del token, nunca del mensaje.
- **Grupos** (`src/lib/notifications/telegram-groups.ts`): `hot`, `replies`,
  `contacts`, `events`, `team` y `account`. El usuario silencia grupos
  (`user_profiles.telegram_muted`, lista negativa: un grupo nuevo llega
  activado). `account` (`subscription_request`: pruebas, bajadas de plan,
  topes) es fijo: no se silencia ni respeta el alcance. Un tipo desconocido cae
  en `team`; un test compara los tipos con `notifications_type_check`.
- **Alcance de owners** (`telegram_scope`): `team` (todo) o `mine` (avisos sin
  agente o de su propio agente). Sólo se aplica a `agent_owner`.
- **Destinatarios** (`telegram-recipients.ts`, usado por `api/notifications/dispatch`):
  el usuario dueño del `agent_id` (si tiene login) y todos los `agent_owner` del
  tenant; se descarta a quien no tiene chat ID o silenció el grupo y se
  deduplica por chat ID.
- **Autodesconexión:** sólo si Telegram responde 403 `bot was blocked by the
  user` o `user is deactivated` se limpia ese chat ID en todos los perfiles.
  Nunca por `chat not found` u otro error: con el token equivocado fallarían
  todos y se borrarían todos.
- **Webhook por entorno:** el bot real sólo vive en producción; local y sandbox
  usan el bot de pruebas. La tarjeta "Bot de Telegram" de `/admin/operacion`
  muestra el estado (`getWebhookInfo`) y registra el webhook con
  `setWebhook` (`secret_token`, `allowed_updates` `message` y `my_chat_member`)
  en `<NEXT_PUBLIC_APP_URL o https://VERCEL_PROJECT_PRODUCTION_URL>/api/webhooks/telegram`
  (rechaza los hosts de páginas alojadas como `lm.itmano.com`). La guarda
  (`src/lib/telegram/webhook-guard.ts`) sólo permite registrar con
  `VERCEL_ENV === 'production'`: las previews de `itmano-crm` tienen el token
  del bot real y `setWebhook` reemplaza el anterior.
- **Reparto:** el trigger `notify_telegram_on_insert` llama al dispatch en la
  URL de Vault `notifications_dispatch_url` (si no existe, la de producción).
  Sin resumen diario ni reintentos de envíos fallidos.
- **Tests:** `fetch` de Telegram siempre mockeado; ningún módulo salvo
  `src/lib/services/telegram.ts` llama a `api.telegram.org`.

## Archivos iniciales por área

| Área | Fuente inicial |
|---|---|
| Leads, agentes y canales | `src/lib/types.ts`, `src/lib/config.ts`, `src/lib/data/*.ts` |
| Planes y límites | `src/lib/plans.ts`, `src/lib/subscriptions.ts` |
| Perfil de negocio | `src/lib/business/profile.ts`, `src/lib/data/business-profile.ts` |
| Propiedades | `src/lib/data/properties.ts`, `src/lib/auth/guards.ts` |
| Newsletters | `src/lib/newsletters/*`, `src/lib/data/newsletters.ts` |
| Carpetas | `src/lib/data/folders.ts`, `src/app/(dashboard)/folder-actions.ts` |
| Etiquetas de leads | `src/lib/leads/tags.ts`, `src/lib/data/lead-tags.ts`, `src/lib/services/enroll-lead-by-tag.ts` |
| Open houses | `src/lib/open-houses/*`, `src/lib/services/open-house-dispatch.ts`, `src/app/(dashboard)/properties/open-house-actions.ts` |
| Correos grupales | `src/lib/broadcasts/*`, `src/lib/services/broadcast-dispatch.ts`, `src/app/(dashboard)/emails/broadcast-actions.ts` |
| Auth y proxy | `src/proxy.ts`, `src/lib/auth/tenant-context.ts`, docs actuales de Supabase SSR |
| Migraciones/RLS | Última migración, skills Supabase y esquema real sandbox |
| Landing/legal | `src/app/(marketing)/`, `src/components/motion/README.md` |
