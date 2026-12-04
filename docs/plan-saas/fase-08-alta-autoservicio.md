# Fase 8 — Alta y onboarding autoservicio

**Objetivo:** pagar, configurar y usar sin hablar con ITMANO. Es la fase
grande: conviene dividirla en sub-PRs (8A a 8F).

## Decisiones (Dylan, 2026-12-01/02)

- **D2** — Prueba sin tarjeta: email verificado, $25 de IA, dominio compartido
  y degradación al día 15 (D5).
- **D3** — Partner con precio de catálogo y asientos.
- Plan de pago elegido en el registro: checkout de Paddle justo después; si lo
  cierra, queda en la prueba estándar (Growth, 14 días).
- Antiabuso: límites de intentos, dominios de correo desechables y Vercel BotID
  básico. Sin aprobación manual.
- Los datos del registro esperan en `signup_requests`; usuario y tenant se crean
  al confirmar el correo.

Decisiones tomadas al implementar:

- El slug se elige en el registro y queda fijo (id, remitente y URLs salen de él).
- El usuario lo crea el servidor y nunca se reutiliza uno de Auth sin perfil (se
  descarta con `auth_discard_unprofiled_user` y se crea otro): el registro público
  de Supabase estaba abierto y alguien podía preparar una cuenta con el correo de
  otra persona. Lo mismo en `provisionOwner` e `inviteAgentAccess`.
- Topes globales: 20 correos de registro por hora y ninguna solicitud nueva con 50
  altas en 24 h. Slugs reservados también para remitentes (`acceso`, `noreply`…). El enlace lleva
  a una página con botón, para que un escáner de correo no lo consuma.
- Un email que ya tiene cuenta guarda una solicitud señuelo (`error =
  'account_exists'`) que no se puede confirmar, para no revelar quién tiene cuenta.
- Los límites 5/h por IP y 3/h por email sólo cuentan al enviar un correo; las
  comprobaciones de slug tienen el suyo (30/h por IP).
- El checklist sólo lo ven los tenants creados después de esta fase y se cierra
  solo al completarse (no vuelve si después se deshace un paso).
- "Tu web" se marca con el primer envío de un formulario, evento o lead magnet; no
  hay botón "Probar conexión". El dominio propio entra con 8C.

## 8A — Registro

- [x] `/registro` público, con el plan o la prueba.
- [x] `/registro/confirmar`: crea usuario, tenant (RPC `provision_tenant`, todo o
      nada) y sesión.
- [x] Checkout de Paddle tras crear el tenant si eligió plan de pago.
- [x] Aviso de Telegram al `super_admin` y sección "Registros" en
      `/admin/operacion`.
- [ ] **Dylan** — desactivar "Allow new users to sign up" en sandbox y producción
      (sin tocar el proveedor Email).
- [x] Migración `fase08_usuario_nuevo` en producción (2026-12-04), antes del merge: sin ella,
      el registro, el alta de owners y las invitaciones fallan (cerrado, sin
      reutilizar usuarios).
- [ ] **Dylan** — prueba de punta a punta en sandbox (registro de prueba, registro
      con plan de pago, BotID en un despliegue). Hasta entonces, usuario, sesión,
      Paddle y Telegram sólo están probados simulados.

## 8B — Asistente de configuración (checklist persistente)

Hecho: pasos 1 a 7, derivados de los datos (`src/lib/onboarding/steps.ts`), sin
tabla de pasos. Alcance original:

Una tarjeta "Configura tu cuenta" en el dashboard con pasos que se marcan
solos al cumplirse (no por clic), guardados en `tenant_onboarding_steps` o
derivados de los datos:

1. Marca: logo, color y nombre visible.
2. Tu negocio: zona horaria, áreas, presupuestos, idiomas y dirección postal
   (obligatoria para correos grupales, CAN-SPAM).
3. Tu equipo (Partner): invitar agentes con su email; cada uno recibe su
   Magic Link. Agentes sin login en Growth según la fase 6.
4. Avisos: conectar Telegram (fase 7).
5. Tu web: elegir plataforma y copiar el script o prompt de integración que
   ya genera el CRM; botón "Probar conexión" que espera un envío de prueba.
6. Tus leads: importar CSV/XLSX (hasta 500 filas por archivo).
7. Correos obligatorios: escribir la versión de cada idioma de las secuencias
   por etiqueta (el CRM ya muestra los huecos).
8. Dominio propio (Growth y Partner pagados): ver 8C.

## 8C — Dominio de envío autoservicio

- [ ] Mover el flujo del Centro de control (`addTenantDomain`,
      `refreshTenantDomain`, `setTenantSender`) a una versión para el owner en
      Configuración → Email, con las mismas acciones de servidor y permisos de
      owner. El `super_admin` conserva su vista.
- [ ] Guardas: sólo plan pagado con `customSendingDomain`, nunca en prueba;
      comprobar slots libres del plan de Resend (`provider_settings`, fase 2)
      y avisar a ITMANO si quedan menos de 2.
- [ ] Instrucciones de DNS por proveedor (GoDaddy, Namecheap, Cloudflare,
      Google) con los registros copiables y verificación automática periódica
      (cron) hasta 72 h; correo al owner cuando quede verificado.
- [ ] Al verificar, fijar el remitente por defecto automáticamente.

## 8D — Facturación autoservicio

- [ ] Configuración → Suscripción: plan, uso, cambiar de plan, portal de
      Paddle y cancelar (fase 5). Sin "contacta a ventas" salvo Partner a
      medida.

## 8E — Ayuda en contexto

- [ ] Centro de ayuda breve (páginas estáticas, `use cache`) enlazado desde
      cada paso con `InfoHint`: dominio, integración web, importación,
      Telegram y secuencias.
- [ ] El formulario de soporte existente (`platform_requests`) queda como
      última opción.

## 8F — Salida y datos

- [ ] Exportar los datos del tenant (leads, propiedades, correos) desde
      Configuración.
- [ ] Cancelación con encuesta corta; la retención de 12 meses ya existe en
      `billing-lifecycle`.

## Estados de carga y Cache Components

- `/registro` y el centro de ayuda son públicos: shell estático; ayuda con
  `use cache` + `cacheLife` (no dependen del tenant).
- El checklist lee la sesión: va en `<Suspense>` con skeleton propio dentro
  del dashboard. Cada paso que consulta la base muestra su estado pendiente.

## Criterio de terminado

Una persona sin contacto con ITMANO se registra, prueba, paga Growth,
verifica su dominio, conecta su web y su Telegram, importa leads y recibe un
lead real, todo en producción.

Al cerrar: actualizar `docs/agents/product.md` (el signup ya no está pospuesto)
y `docs/agents/architecture.md` (registro abierto sólo por `/registro`).
