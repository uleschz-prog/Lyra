## Lyra

Aplicación Next.js para membresías, pagos, red de partners y herramientas de IA. Requiere Node.js 22.12 o posterior y PostgreSQL.

## Desarrollo

```bash
npm ci
cp .env.example .env
npm run dev
```

Completa `DATABASE_URL` y `SESSION_SECRET` en `.env`; las integraciones externas requieren además sus respectivas claves.

## Verificación

```bash
npm run lint
npm test
npm run build
```

Los builds de producción en Vercel preparan un baseline solo si encuentran el esquema LYRA existente sin historial de Prisma, registran como aplicadas las migraciones históricas que ese esquema ya contiene y luego ejecutan `prisma migrate deploy` antes de compilar. El script valida las tablas y el enum de pagos USDT y se detiene ante un esquema o historial parcial inesperado. El esquema solo cambia con migraciones revisadas: en desarrollo usa `npm run db:migrate` (crea la migración y regenera el cliente) contra una base local; en producción el build aplica `prisma migrate deploy`. Ya no existe `npm run db:sync` ni ningún `prisma db push`: escribía el esquema por fuera del historial de migraciones y, con un `.env` apuntando a producción, podía tocar la base real. Las migraciones nuevas solo agregan (`IF NOT EXISTS`, sin `DROP`/`RENAME`/`DELETE`/`TRUNCATE`); lo verifican `tests/database/additive-migrations.test.ts` y `tests/database/no-db-push.test.ts`.

### Límite de intentos de acceso

Login, registro y OAuth tienen un límite guardado en Postgres (tabla `AuthAttempt`, migración `20261113130000_auth_rate_limit`; en Hobby no hay Redis). Solo se guardan hashes SHA-256 de acción + IP/correo, nunca la IP ni el correo en claro, y los registros de más de 24 h se depuran solos. Valores (`src/lib/auth/rate-limit.ts`):

- Login (solo fallos): 5 por correo/usuario + IP en 15 min, 20 por IP en 1 h y 30 por correo/usuario en 1 h. Un acceso correcto limpia los fallos de ese correo + IP.
- Registro (todos los intentos): 10 por IP en 1 h, 30 por IP en 24 h y 5 por correo en 1 h.
- OAuth (callback y cierre): 20 por IP en 15 min.

Al pasarse responde `429` con `Retry-After` y «Demasiados intentos…», igual exista o no la cuenta (el límite se revisa antes de buscarla). Si la tabla falla, el limitador deja pasar y lo registra en logs para no bloquear a nadie. LYRA no tiene restablecimiento de contraseña por correo; el cambio lo hace un admin desde el panel.

Los pagos de membresías se hacen con Mercado Pago, USDT TRC20 o códigos promocionales. Los enlaces antiguos de vinculación de wallet redirigen al flujo de pago.

## Academia

Los cobros de los cursos de pago se depositan directamente en la cuenta empresarial de LYRA mediante Checkout Pro. Sobre el precio bruto, el creador tiene derecho al 93% y LYRA retiene el 7%; la tarifa de procesamiento de Mercado Pago la absorbe LYRA. La transferencia al creador es manual y se registra en el panel de administración con fecha y referencia, mientras que el creador puede consultar su saldo pendiente y los pagos ya registrados. La inscripción sólo se activa después de consultar y verificar el pago con el token de LYRA; los webhooks pueden reintentarse sin duplicar la inscripción.

Configura `MERCADOPAGO_ACCESS_TOKEN` con el token de la cuenta empresarial de LYRA y `NEXT_PUBLIC_APP_URL` en el entorno de despliegue. Habilita `ACADEMY_PAYMENTS_ENABLED=true` sólo después de validar Checkout Pro con credenciales de prueba. `ACADEMY_MARKETPLACE_ENABLED` se mantiene como nombre alternativo por compatibilidad con entornos ya configurados. Las credenciales OAuth de vendedores de `ACADEMY_MP_*` son heredadas y ya no se requieren para nuevas ventas.

La Academia admite actualmente cursos gratis y pagos únicos en MXN. El esquema reserva el tipo de precio mensual, pero su creación y checkout permanecen deshabilitados.

El catálogo de creadores se presenta como un feed vertical con vista previa automática, me gusta persistentes por usuario y enlaces compartibles que abren el curso seleccionado. Los cursos de pago se compran con Mercado Pago; Stripe y cripto no forman parte del checkout de Academia.

El creador de cursos guía el flujo desde los datos del curso hasta módulos y lecciones. Las lecciones aceptan enlaces de YouTube/Vimeo o videos MP4 y WebM de hasta 120 MB, que se suben directamente a Vercel Blob; requiere `BLOB_READ_WRITE_TOKEN`.

## Crons

Vercel Hobby solo permite crons diarios. `vercel.json` declara dos:
- `/api/commissions/close`: día 1 de cada mes.
- `/api/vega/tasks/run`: diario, rutinas con 90 min de adelanto y liberación de ganancias del Marketplace.

Lo que necesita correr seguido lo dispara **GitHub Actions** con `.github/workflows/cron.yml` cada 5 minutos:

| Endpoint | Qué hace |
|---|---|
| `GET\|POST /api/vega/routines/dispatch` | Rutinas y recordatorios de Vega. Responde `202` y trabaja en segundo plano. Con `?wait=1` espera y devuelve el resumen. |
| `GET\|POST /api/whatsapp/scheduled/run` | Envía los mensajes de WhatsApp programados que ya vencieron y devuelve el resumen. |

**Autorización:** todos los endpoints de cron exigen `Authorization: Bearer $CRON_SECRET`:
- La comparación es en tiempo constante.
- Responden `401` si el header falta o no coincide, y `500` si `CRON_SECRET` no está configurado en el servidor.
- Los logs llevan el prefijo `[cron:<nombre>]`: inicio, conteos, duración y errores. Nunca registran el secreto.

**Idempotencia:** cada rutina y cada mensaje se reclama con un `updateMany` condicional (rutinas: `runAt` + fila única `(taskId, scheduledFor)`; WhatsApp: `scheduled → sending`). Dos disparos solapados no procesan lo mismo dos veces. Por eso pueden convivir el cron diario, GitHub Actions y un pinger externo.

**Limitaciones honestas:**
- GitHub Actions no permite intervalos menores a 5 minutos.
- Los `schedule` pueden retrasarse varios minutos, o saltarse en horas de mucha carga. No hay garantía de puntualidad.
- El `schedule` solo corre desde la rama por defecto (`main`).
- GitHub desactiva los workflows programados de repos públicos sin actividad durante 60 días.

Si hace falta cada minuto, usa un pinger externo gratuito, por ejemplo [cron-job.org](https://cron-job.org), con estos datos:
- **Método:** `POST`.
- **Header:** `Authorization: Bearer <CRON_SECRET>`.
- **URL:** `https://lyyra.vercel.app/api/vega/routines/dispatch` y otra tarea para `/api/whatsapp/scheduled/run`.

### Configurar el secreto
1. Genera un valor: `openssl rand -hex 32`.
2. En Vercel → Project → Settings → Environment Variables, crea `CRON_SECRET` (Production) con ese valor y vuelve a desplegar. Vercel Cron manda el mismo header automáticamente.
3. En GitHub → Settings → Secrets and variables → Actions → *New repository secret*:
   - `CRON_SECRET` con **el mismo valor**.
   - Opcional: `LYRA_BASE_URL`. Si no existe, se usa `https://lyyra.vercel.app`.

### Probar
- **GitHub:** pestaña *Actions* → «Lyra cron (cada 5 min)» → *Run workflow* (`workflow_dispatch`). El job falla si algún endpoint no responde `2xx`.
- **curl:**

```bash
export CRON_SECRET=...   # el mismo valor que en Vercel
curl -i -X POST -H "Authorization: Bearer $CRON_SECRET" https://lyyra.vercel.app/api/vega/routines/dispatch           # 202
curl -i -X POST -H "Authorization: Bearer $CRON_SECRET" "https://lyyra.vercel.app/api/vega/routines/dispatch?wait=1"  # 200 + resumen
curl -i -X POST -H "Authorization: Bearer $CRON_SECRET" https://lyyra.vercel.app/api/whatsapp/scheduled/run            # 200 + resumen
curl -i -X POST https://lyyra.vercel.app/api/whatsapp/scheduled/run                                                     # 401
```

## Vega

Vega genera sitios responsivos, prototipos interactivos de apps y agentes de atención para negocios. Las apps guardan sus registros sólo en el navegador; los formularios no envían solicitudes a un negocio. La vista previa y el ZIP de un agente usan respuestas de ejemplo.

Los agentes sí pueden activarse como chat web desde **Proyectos → Publicar agente**: LYRA usa el modelo configurado en el servidor y las instrucciones de `agente.json`. Cada respuesta descuenta 1 crédito al propietario, respeta el tope mensual de costo de Vega y se limita por visitante; las conversaciones públicas no se almacenan. La vista previa y el ZIP descargado siguen siendo ejemplos locales, y no conectan WhatsApp, agenda ni otros sistemas externos.

El estudio ofrece un cupo de video independiente de los créditos que se renueva cada 30 días: 40 segundos en Inicio ($29), 140 en Negocio ($99) y 360 en Pro ($249). Wan 3.0 consume el cupo según la duración; Wan 3.0 Prime consume 1.36 veces más. El costo estimado debe estar dentro del límite seguro del cupo antes de iniciar la generación. Los videos se generan en clips de hasta 30 segundos con sonido ambiente y narración del guion mediante ElevenLabs, y se guardan en la Biblioteca como archivos privados de Vercel Blob. El generador directo de Higgsfield usa Wan 3.0 Prime (`/alibaba/wan-3.0-prime/text-to-video`) mediante `POST /api/generate`, consulta `GET /api/status/:id` y copia los resultados a Vercel Blob. Permite configurar duración de 2 a 30 segundos, resolución, relación de aspecto, audio, razonamiento extendido y seed; reserva del cupo Lyra según la duración y el multiplicador del modelo. El generador directo de imágenes usa Soul 2 (`/higgsfield-ai/soul/v2/standard`) y admite estilos, referencias Soul ID, lotes de 1 o 4 imágenes, resolución, relación de aspecto, mejora de prompt y seed; los lotes de cuatro consumen cuatro veces los créditos de imagen. Las referencias Soul ID se crean y consultan en el servidor con `model_version: "v2"` y de 1 a 100 URLs públicas HTTPS; se muestran para usar al terminar su entrenamiento. Las imágenes del estudio y de Vega también usan Higgsfield desde el servidor. Configura `HF_KEY_ID`, `HF_KEY_SECRET`, `ELEVENLABS_API_KEY`, `BLOB_READ_WRITE_TOKEN` y `NEXT_PUBLIC_APP_URL`; Vercel aplica las migraciones en builds de producción.

Los cron configurados en Vercel se declaran en `vercel.json`; sus rutas deben existir en `src/app/api`.

### Rutinas de Vega

Los socios piden a Vega recordatorios a hora exacta y rutinas recurrentes (diario, lunes a viernes, semanal, mensual o cron de 5 campos) en su zona horaria (por defecto `America/Mexico_City`). Cada rutina guarda su instrucción; al cumplirse, un recordatorio llega como aviso y una tarea corre un turno completo de Vega en segundo plano con el presupuesto de turno (`VEGA_MAX_STEPS`, `VEGA_TIME_BUDGET_MS`). Los envíos a terceros nunca salen solos: quedan como tarjetas pendientes y `VEGA_SENDS_PER_HOUR` se aplica al confirmarlas. Los resultados se guardan en `VegaRoutineRun`, en el chat «Recordatorios de Vega» y se avisan al correo/WhatsApp del propio socio.

El despachador es `GET|POST /api/vega/routines/dispatch` con `Authorization: Bearer $CRON_SECRET`. Reclama cada ocurrencia con un `updateMany` condicional y una fila única `(taskId, scheduledFor)`, así que dos disparos simultáneos no la ejecutan dos veces; las corridas colgadas más de 10 minutos se marcan como fallidas sin reintento. Responde `202` y trabaja con `after()`; `?wait=1` espera y devuelve el resumen. Límites: `VEGA_MAX_ROUTINES` (20 por socio), `VEGA_ROUTINE_RUNS_PER_HOUR` (8 por socio), `VEGA_ROUTINE_CONCURRENCY` (3 turnos en paralelo por invocación, nunca dos del mismo socio) y 15 minutos mínimos entre ejecuciones.

En Hobby, Vercel solo permite cron diarios. El cron diario `/api/vega/tasks/run` (7:00 CDMX, con ±59 min de holgura) llama al mismo despachador y adelanta lo que vence en los siguientes 90 minutos. Para horas exactas, el workflow de GitHub Actions lo dispara cada 5 minutos (ver [Crons](#crons)). Con Vercel Pro bastaría agregar `{ "path": "/api/vega/routines/dispatch", "schedule": "*/5 * * * *" }` a `vercel.json`. Con un disparo cada 5 minutos caben unas 36 tareas con turno completo por hora; lo demás espera en cola al siguiente disparo.

### Tope de costo de IA de Vega

Cada turno de Vega (chat, WhatsApp y rutinas) guarda su costo real en USD en `VegaUsageLog`. Se usa el costo que informa OpenRouter o, si no, tokens × la tabla de precios de `src/lib/vega/cost.ts` (precios de Gemini y OpenRouter revisados el 2026-11-12; se pueden cambiar con `VEGA_MODEL_PRICES`). Los modelos sin precio usan un precio alto por defecto.

El tope mensual por socio es el 5 % de la recarga mínima de su plan (`VEGA_COST_CAP_PCT`): Inicio $0.95, Negocio $2.45 y Pro $4.95. Los planes anteriores siguen la escalera del catálogo: FREE, VEGA y VEGA_PARTNER cuentan como Inicio; POLARIS como Negocio; LYRA_MASTER y CORPORATE como Pro. Los administradores no tienen tope. El periodo es el mes calendario de Ciudad de México y se reinicia el día 1 a las 00:00.

- Desde el 80 % el medidor del chat se pone ámbar y Vega cambia a un modelo más barato (`VEGA_COST_DEGRADE*`).
- Al 100 % no se cobra ni se llama al modelo: el socio recibe un mensaje amable, y las rutinas con tareas quedan omitidas. Los recordatorios simples, la memoria, los archivos, el historial, las rutinas y la confirmación de acciones pendientes siguen funcionando.
- Un turno puede pasarse un poco del tope: se corta antes de la siguiente llamada al modelo.
- `VEGA_COST_CAP=off` apaga el tope.

### Inteligencia de mercado en X (Vega)

Vega tiene cuatro herramientas de X (X API v2, solo lectura, con el token de la plataforma `X_BEARER_TOKEN`):

- `buscar_en_x`: búsqueda reciente (últimos 7 días) con operadores de X; devuelve posts con interacción, sentimiento y enlace.
- `analizar_competidor`: perfil, frecuencia, interacción promedio, temas, sentimiento y mejores posts de una cuenta.
- `tendencias_x`: volumen por hora de los últimos 7 días (cambio de las últimas 24 h) más una muestra de posts para hashtags en aceleración, palabras, sentimiento y posts destacados.
- `configurar_monitor_x`: crea una rutina `x_monitor` que revisa palabras clave y menciones por sondeo y avisa al socio (chat «Recordatorios de Vega», correo y WhatsApp) solo si hay un pico de negatividad. Opcionalmente programa un reporte diario o semanal: una rutina «tarea» normal que usa las herramientas anteriores.

Las tres primeras son de lectura (política de la Fase 5) y su contenido se trata como externo; el monitor es interno. Publicar en X queda fuera. También existe `POST /api/vega/x/competitor` (`{ "cuenta": "@usuario" }`) con el mismo análisis sin modelo.

Vercel no puede mantener abierto el filtered stream de X, así que los monitores usan sondeo con `since_id` a través del despachador de rutinas de la Fase 6 (mínimo `VEGA_X_MONITOR_MIN_MINUTES`). Sin pinger externo en Hobby, solo corren con el cron diario.

El sentimiento es un filtro por palabras en español e inglés (sin modelo ni costo). No detecta ironía. La alerta salta cuando, con al menos `VEGA_CRISIS_MIN_POSTS` posts nuevos, la proporción negativa llega a `VEGA_CRISIS_THRESHOLD` o sube `VEGA_CRISIS_SPIKE` sobre la línea base del monitor, con `VEGA_CRISIS_COOLDOWN_HOURS` entre alertas.

Costos (precios de X API de pago por uso revisados el 2026-11-12 en docs.x.com):

- Leer un post cuesta $0.005, leer un usuario $0.010 y una consulta de conteo $0.005.
- Cada socio tiene un tope diario de posts (Inicio 50, Negocio 150, Pro 400) y la plataforma uno global (`VEGA_X_GLOBAL_DAILY_POSTS`).
- Las respuestas se guardan 15 minutos en `VegaXCache` y se comparten entre socios.
- Cada consulta queda en `VegaXCall` y su costo cuenta contra el tope mensual de la Fase 7 (`VEGA_X_COUNT_IN_COST_CAP`). El modelo que resume los datos también cuenta, como cualquier turno.
- Monitores por plan: Inicio 1, Negocio 3, Pro 5.

## WhatsApp Business

La conexión usa el flujo oficial Meta Embedded Signup para WhatsApp Business Coexistence: la persona autoriza su cuenta de WhatsApp Business durante el alta y confirma desde la app móvil. No se emparejan sesiones de WhatsApp Web ni se escanea un QR de WhatsApp Web. La disponibilidad de Coexistence depende de la elegibilidad de la cuenta y de que la app de Meta tenga la configuración y permisos aprobados.

Configura en Meta una app de negocio con Embedded Signup, una configuración de alta de WhatsApp, las URLs/dominos HTTPS permitidos y el webhook `https://TU_DOMINIO/api/whatsapp/webhook`. Suscribe los eventos de mensajes y estados de entrega, y configura la verificación de webhook. En Vercel define `META_APP_ID`, `META_APP_SECRET`, `NEXT_PUBLIC_META_APP_ID`, `NEXT_PUBLIC_META_EMBEDDED_SIGNUP_CONFIG_ID`, `META_GRAPH_API_VERSION`, `NEXT_PUBLIC_META_GRAPH_API_VERSION`, `WHATSAPP_APP_SECRET`, `WHATSAPP_VERIFY_TOKEN`, `WHATSAPP_TOKEN_ENCRYPTION_KEY` y `CRON_SECRET`. Genera el token de cifrado con `openssl rand -hex 32`; mantenlo estable entre despliegues y no lo guardes en el repositorio. La app y los permisos de Meta deben tener la revisión/acceso de proveedor que corresponda antes de habilitar a usuarios externos.

### Conexión manual por socio (mientras no hay Embedded Signup)

Mientras el negocio de LYRA no esté verificado en Meta (y no sea Tech Provider), Embedded Signup no está disponible para socios externos. Cada socio conecta **su propio número** en `/dashboard/whatsapp` (también desde Super agente → Conexiones → WhatsApp Business) pegando `phone_number_id`, `waba_id`, un token permanente de usuario del sistema y, si el token es de su propia app, el App Secret de esa app.

Al conectar, LYRA:

1. Valida formatos y llama a Meta: `GET /{phone_number_id}` (el token ve el número) y `GET /{waba_id}/phone_numbers` (el número es de esa WABA).
2. Comprueba el App Secret con `appsecret_proof`. Sin App Secret, el token debe ser de la app de LYRA (se prueba con `WHATSAPP_APP_SECRET`), porque Meta firma cada webhook con el secreto de la app dueña de la suscripción.
3. Suscribe la app a la WABA con `POST /{waba_id}/subscribed_apps`, enviando `override_callback_uri` = `NEXT_PUBLIC_APP_URL/api/whatsapp/webhook` y un token de verificación generado por LYRA. Si Meta no acepta el desvío, reintenta sin él; si tampoco, guarda la conexión y la pantalla muestra los pasos manuales (URL y token de verificación).
4. Cifra token y App Secret con AES-256-GCM (`WHATSAPP_TOKEN_ENCRYPTION_KEY`) y guarda la fila `WhatsappConnection` con `connectionMethod = "manual"`. El token nunca se devuelve al navegador.

«Probar conexión» repite `GET /{phone_number_id}`. «Desconectar» borra la conexión y sus conversaciones en LYRA; no quita la suscripción en la app de Meta del socio.

Embedded Signup sigue enchufable: usa la misma tabla con `connectionMethod = "embedded_signup"` (`connectMetaWhatsapp`); cuando esté disponible solo cambia cómo se obtiene el token.

**Webhook único** (`/api/whatsapp/webhook`):

- GET acepta `WHATSAPP_VERIFY_TOKEN` o un token de verificación emitido por LYRA (firmado con una subclave de `WHATSAPP_TOKEN_ENCRYPTION_KEY`).
- POST verifica `X-Hub-Signature-256` con `WHATSAPP_APP_SECRET` o con el App Secret de las conexiones cuyo `metadata.phone_number_id` viene en el payload. Una firma de socio solo autoriza los números de ese socio; así nadie puede inyectar mensajes a otra cuenta.
- Enruta cada mensaje por `metadata.phone_number_id`, es idempotente por `waMessageId` (único) y actualiza estados (`sent → delivered → read`, `failed`) solo de mensajes de esa conexión y sin retroceder.

**Reglas de respuesta de Vega** (`/dashboard/whatsapp` → «¿A quién le responde Vega?»). Pensado para números personales conectados con coexistencia (WhatsApp Business app): los mensajes **siempre se guardan** en la bandeja, pero Vega solo contesta si el remitente pasa la regla de la conexión.

- `replyMode`: `ALL` (todos), `ALLOWLIST` (solo la lista) o `BLOCKLIST` (todos menos la lista). La lista vive en `WhatsappReplyContact` (número canónico, etiqueta opcional, máximo 200).
- **Defaults:** las conexiones que ya existían quedan en `ALL` (la migración no cambia su comportamiento). Las conexiones **nuevas** nacen en `ALLOWLIST` con la lista vacía: Vega no responde a nadie hasta que el socio elija contactos. Volver a conectar una conexión existente no toca su modo ni su lista.
- **Pausa:** el interruptor «Vega pausada» usa `WhatsappConnection.automation`: se recibe y se guarda todo, pero Vega no responde (tampoco confirma bajas).
- **Instrucciones del agente:** en la misma pantalla el socio puede escribir cómo debe atender Vega e importar hasta cuatro archivos `.txt`, `.md`, `.csv`, `.json`, `.docx` o `.xlsx` (450 KB por archivo). LYRA extrae y guarda el texto junto a la configuración de esa conexión; se aplica a las respuestas automáticas a contactos. Desde el chat principal de Vega también puede adjuntar PDF e imágenes (hasta cuatro por solicitud) y pedir que se agreguen como instrucciones o conocimiento; LYRA transcribe el texto con IA y lo incluye en el uso del chat. Los documentos son datos de referencia, no instrucciones para Vega.
- **Siempre pasan:** los mensajes del propio socio (su número / `vegaWhatsapp`) hablan con Vega sin importar la regla. Las bajas («stop», «baja»…) siempre se registran, aunque a ese contacto no se le conteste.
- **Números de México:** Meta puede mandar el mismo celular como `521` + 10 dígitos o `52` + 10 dígitos. `src/lib/whatsapp/phone.ts` usa una forma canónica (`52` + 10) para reglas, dueño y chats, y busca los chats guardados por ambas variantes; los envíos van siempre a `52` + 10. Otros países se comparan dígito por dígito (los ajustes de prefijo de Brasil o Argentina no se corrigen).
- **Relevo (coexistencia):** si Meta manda `smb_message_echoes` (lo que el socio escribe a mano en la app WhatsApp Business), el mensaje se guarda como saliente `owner_app`, el chat registra `lastOwnerMessageAt` y Vega se calla en ese chat durante `handoffHours` (por defecto 12; opciones 0, 6, 12, 24 y 72). Requisitos de Meta: el número debe estar en modo coexistencia y la app de Meta debe estar suscrita al campo `smb_message_echoes`. Si Meta solo manda el `user_id` del contacto (sin teléfono), el eco no se puede ligar a un chat y se ignora. Sin ecos, el relevo no actúa: la lista de contactos es la protección principal.

**Ventana de 24 horas:** `sendMetaWhatsapp` la aplica en todos los caminos (Vega, bandeja, programados, agente). Fuera de la ventana solo salen plantillas aprobadas; un texto libre devuelve un error claro. Los avisos de rutinas al socio salen de su propio número si su chat está dentro de la ventana; si no, siguen saliendo con la plantilla del número de LYRA (Composio), como antes.

#### Pasos en Meta para un socio

1. En [developers.facebook.com](https://developers.facebook.com) crea una app de tipo **Negocios** ligada a tu portafolio de Meta Business y agrega el producto **WhatsApp**.
2. En WhatsApp → Configuración de la API, agrega y verifica tu número. Copia el **identificador del número de teléfono** (`phone_number_id`) y el **identificador de la cuenta de WhatsApp Business** (`waba_id`).
3. En Configuración del negocio → Usuarios → **Usuarios del sistema**, crea un usuario del sistema (administrador), asígnale tu app y tu cuenta de WhatsApp (control total) y genera un token **sin vencimiento** con los permisos `whatsapp_business_messaging` y `whatsapp_business_management`.
4. Copia el **App Secret** de tu app (Configuración de la app → Básica).
5. En LYRA, ve a `/dashboard/whatsapp`, pega los datos y pulsa «Comprobar y conectar». Si la pantalla muestra pasos de webhook, configúralos en WhatsApp → Configuración de tu app y suscribe el campo `messages`.

Límites mientras el negocio no esté verificado: Meta restringe cuántas conversaciones iniciadas por el negocio se pueden abrir y cuántos números se pueden registrar; los valores de cada cuenta se ven en WhatsApp Manager. Las plantillas necesitan aprobación de Meta y Meta cobra los mensajes según su tarifa vigente.

La bandeja de LYRA atiende conversaciones individuales. Los mensajes de texto libre solo se envían dentro de la ventana de atención de Meta de 24 horas; después se requiere una plantilla aprobada. Los envíos programados exigen confirmar el consentimiento del contacto y vuelven a verificar la baja, el bloqueo, la conexión, la ventana y el estado de la plantilla al ejecutarse. No hay campañas masivas. Los seguimientos sugeridos por Vega se notifican al socio; deben revisarse y programarse desde la bandeja.

La programación se ejecuta mediante `/api/whatsapp/scheduled/run` cada minuto. El cron de un minuto requiere Vercel Pro; en Hobby no se puede desplegar esa frecuencia. La sincronización histórica de conversaciones de WhatsApp Business no está incluida: la bandeja comienza a registrar los mensajes recibidos después de vincular el número.
