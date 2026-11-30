# Fase 7 — Telegram autoservicio

**Objetivo:** que cada usuario conecte sus avisos de Telegram en dos clics, sin
copiar un chat ID ni pedírselo a ITMANO.

## Situación

Hoy `telegram_chat_id` (en `user_profiles`) sólo lo escribe el `super_admin`
al provisionar al owner (`provisionOwner`). Los agentes con login no tienen
forma de configurarlo. El bot es de ITMANO (`TELEGRAM_BOT_TOKEN`) y sólo envía:
no recibe mensajes.

## Diseño (deep link con token de un solo uso)

1. Configuración → Notificaciones → "Conectar Telegram": una Server Action
   crea un token aleatorio de un solo uso (10 minutos) en
   `telegram_link_tokens (token_hash, user_id, expires_at, used_at)` y
   devuelve `https://t.me/<bot>?start=<token>` (máx. 64 caracteres).
2. El usuario abre el enlace y pulsa "Iniciar". Telegram manda `/start <token>`
   al webhook `POST /api/webhooks/telegram`, registrado con `setWebhook` y
   `secret_token`. La ruta exige la cabecera
   `X-Telegram-Bot-Api-Secret-Token`.
3. La ruta busca el hash del token, comprueba vigencia, guarda el `chat.id` en
   el perfil del usuario, marca el token como usado y responde en Telegram
   ("Listo, recibirás aquí los avisos de <equipo>").
4. La página consulta el estado con una Server Action de lectura (polling
   corto, con estado pendiente visible) hasta ver la conexión.
5. "Desconectar" borra el chat ID. `/stop` en el bot hace lo mismo.

## Tareas

Diseño: `docs/superpowers/specs/2026-11-29-fase-07-telegram-design.md`.

- [x] Migración: `telegram_link_tokens` con RLS (cada usuario sólo los suyos),
      grants y test.
- [x] Ruta del webhook con verificación de secreto, rate limit
      (`public_rate_limit`) y respuestas idempotentes.
- [x] Acción `super_admin` para `setWebhook` en cada entorno (sandbox con su
      propio bot de pruebas; sólo desde producción de cada proyecto).
- [x] UI en Configuración para todos los roles: estado, conectar, probar
      ("Enviar aviso de prueba") y desconectar. Botones con estado pendiente.
- [x] Preferencias por usuario: grupos de aviso y alcance del owner. El resumen
      diario se descartó por decisión de Dylan (2026-11-29).
- [x] Quitar el campo de chat ID de `provisionOwner` y documentarlo en
      `docs/agents/domains.md`.
- [x] Nueva variable `TELEGRAM_WEBHOOK_SECRET` en `.env.example` (falta en
      Vercel: paso 2 de Dylan).

Decisiones de Dylan (2026-11-29): dos bots (real sólo en producción); los
agentes sin login no reciben Telegram; sin resumen diario; el super_admin
conecta el suyo desde Configuración.

## Pasos de Dylan

Todos hechos el 2026-11-30.

1. Crear el bot de pruebas en BotFather y poner su token como
   `TELEGRAM_BOT_TOKEN` en `.env.local` y en `itmano-crm-sandbox`, reemplazando
   el actual.
2. Generar `TELEGRAM_WEBHOOK_SECRET` (`openssl rand -hex 32`, distinto por
   entorno) en `itmano-crm` e `itmano-crm-sandbox` (Production y Preview).
3. Tras el merge y el despliegue: "Registrar webhook" en `/admin/operacion` del
   despliegue de producción de cada entorno.
4. Prueba real de punta a punta (con su OK): conectar su Telegram, enviar el
   aviso de prueba y provocar un lead caliente en sandbox.

## Criterio de terminado

Un agente con login conecta su Telegram desde su configuración, recibe un
aviso de prueba y un lead caliente real le llega sin intervención de ITMANO.
