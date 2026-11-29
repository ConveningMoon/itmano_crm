# Fase 9 — Proveedores de IA: gasto, saldo y alertas

**Estado:** 🟨 código hecho en `feat/saas-fase-09-proveedores-ia` (2026-11-29);
migración aplicada en sandbox y en producción (2026-11-29). Faltan las
variables en Vercel, la prueba real en preview, el PR y el retiro de Google.

**Objetivo:** saber cuánto crédito queda en Anthropic y WaveSpeed y enterarse
antes de que se acabe, no cuando la IA falla para todos los clientes.

## Lo que se puede y no se puede leer (verificado el 2026-11-18)

- **Anthropic:** no hay endpoint de saldo prepagado. La Admin API ofrece
  Usage & Cost (`cost_report`, llave `sk-ant-admin…`), con un retraso de 4 a
  24 h. El costo viene antes de créditos, **excluye Priority Tier** y Anthropic
  lo marca como legacy pero soportado.
- **WaveSpeed:** expone el saldo real de la cuenta por API; lo lee el cron.
- **Tiempo real:** sólo `ai_usage_events`, que el CRM registra con el costo
  calculado por llamada.

## Decisiones (2026-11-29)

- **D7** — Prepago manual, sin auto-recarga (hoy hay un solo cliente real).
- **Alerta de saldo:** saldo < $5 **o** menos de 3 días al ritmo actual; Telegram
  y la sección "Alertas recientes" del panel, como máximo una al día por proveedor.
- **Alerta de crédito agotado** (error de la llamada): como máximo una por hora
  por proveedor.
- **Llave Admin de Anthropic:** sólo en Vercel producción, nunca en local.
- **Imágenes:** el Estudio y las portadas de newsletter pasan de Google AI a
  WaveSpeed (Nano Banana). Google AI se retira; no hay Pub/Sub.
- Los errores de las portadas que ven los tenants no nombran al proveedor
  (white-label); el detalle queda para `super_admin`.

## Qué se construyó

- `src/lib/ai/anthropic.ts`: cliente común (`getAnthropic`) y
  `withAnthropicErrors`, que clasifica el error de crédito, alerta y vuelve a
  lanzar el mismo error. Un test estático prohíbe `new Anthropic(` fuera del
  módulo.
- `src/lib/studio/wavespeed.ts` (reemplaza a `gemini.ts`): envío, sondeo,
  timeout y errores de saldo; registra el gasto con prefijo `wavespeed/`.
- `src/lib/ops/ai-balance.ts`: saldo estimado, ritmo y días restantes.
- `provider-readings` en el cron `platform-ops`: lee el saldo de WaveSpeed y
  concilia el día anterior de Anthropic (facturado vs registrado). Son avisos:
  un fallo del proveedor externo nunca pone el job en rojo.
- Tarjetas de Anthropic y WaveSpeed en `/admin/operacion` con gasto del mes,
  saldo, días de saldo y conciliación de 7 días, más las alertas
  `ai_balance_low`, `ai_credit_error` y `ai_reconcile_gap`.

## Notas

- El saldo de WaveSpeed es de la cuenta de Dylan, compartida con sus otros
  proyectos: el ritmo que importa es la caída real del saldo, no el gasto de
  ITMANO.
- El costo de WaveSpeed se registra por constante de modelo ($0.038
  nano-banana, $0.14 pro; modelo desconocido = $0.14), porque la API no
  documenta un campo de costo.
- Las imágenes de referencia se suben por `/media/upload/binary` de WaveSpeed
  (sólo acepta URLs).
- **Nunca se ha ejecutado una generación real con WaveSpeed:** vigilar el
  primer uso real.

## Pasos de Dylan

Orden obligatorio:

1. ✅ La migración de la fase a producción (aplicada el 2026-11-29; advisors
   sin avisos nuevos).
2. Cargar `WAVESPEED_API_KEY` en Vercel **producción y preview ANTES de
   fusionar**: sin ella las portadas de newsletter de los tenants fallan desde
   el primer despliegue. Crear la llave en WaveSpeed y cargarla con
   `vercel env add WAVESPEED_API_KEY production|preview --project itmano-crm --scope james-dylans-projects --sensitive`.
3. Fusionar el PR.
4. Una prueba real en preview (~$0.10 en total): una portada de newsletter
   (texto a imagen) y una pieza del Estudio con referencia (edición + subida).
5. Sólo entonces quitar `GOOGLE_AI_API_KEY` y `GEMINI_IMAGE_MODEL` de Vercel.
6. `ANTHROPIC_ADMIN_API_KEY` sólo en producción:
   `vercel env add ANTHROPIC_ADMIN_API_KEY production --project itmano-crm --scope james-dylans-projects --sensitive`
7. Anotar el saldo de Anthropic en `/admin/operacion` cada vez que cargue
   crédito.
8. Recomendado: llaves de Anthropic distintas para producción y local.
9. Revisar la tarjeta de WaveSpeed al día siguiente.

## Criterio de terminado

- El panel muestra saldo estimado y gasto conciliado de Anthropic, y el saldo
  real de WaveSpeed.
- Un error de saldo genera una sola alerta de Telegram por hora.
- Saldo bajo genera una sola alerta al día por proveedor.

`scripts/gen-studio-fixtures.mjs` quedó obsoleto con el retiro de Google AI: ahora termina con un aviso (usar WaveSpeed si hace falta regenerar fixtures).
