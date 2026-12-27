# Plan US-05 — Alertas al profesional (RF-05)

> **Fase:** [Fase 4 — US-05](../Fases/fase-4-us05-alertas.md) · **Feature:** [us05-alertas](../Features/us05-alertas.md) · **Plan:** este documento · **Relacionado:** [ADR-19](../Decisions/ADR-19.md), [ADR-12](../Decisions/ADR-12.md), [ADR-13](../Decisions/ADR-13.md), [ADR-14](../Decisions/ADR-14.md), [ADR-17](../Decisions/ADR-17.md), [DT-43](../Deudas/DT-43.md)

> **Estado (2026-12-27):** 🔶 **en implementación**: entrega **1a en producción
> desde el 2026-12-27** ([feature](../Features/us05-alertas.md)) y **2 construida, sin publicar**. El usuario aprobó ese día el plan completo, con las
> decisiones D1 a D9, el canal y las marcadas **(AA)**.

> Solo decisiones y orden. El porqué está en [ADR-19](../Decisions/ADR-19.md). **Este plan es el contrato.**

---

## Descripción

- Como **profesional** quiero **enterarme sin entrar a mirar la app** cuando un paciente confirma, cancela o pide otra
  hora, o cuando llega una solicitud nueva.

**Criterios de aceptación**

- Cancelación, otra hora y solicitud nueva llegan como **notificación al dispositivo** donde la activé, con Citia cerrada.
- Si en 2 minutos no la leí y **no llegó a ningún dispositivo**, recibo un **correo**. Lo puedo apagar en Mi perfil.
- Todas las alertas quedan en **Alertas**, con contador de no leídas, y puedo marcarlas como leídas (una o todas).
- Tocar un aviso me lleva a esa cita o a la solicitud, también si antes tengo que iniciar sesión.
- **Lo que hago yo nunca me avisa.**
- Ni la notificación ni el correo llevan el nombre del paciente, su RUT, su contacto o su motivo.
- Una cita que pasa a riesgo alto aparece en Alertas, sin notificación ni correo.

---

## Decisiones

| Id | Decisión | Fuente |
|---|---|---|
| D1 | Generan alerta: el paciente confirma, cancela o pide otra hora, y llega una solicitud nueva | usuario |
| D2 | La pantalla se actualiza por consulta cada 30 s con la pestaña visible; el push la refresca al llegar. Sin SSE ni WebSockets | usuario |
| D3 | Fuera de la app salen cancelación, otra hora y solicitud nueva. El correo espera 2 minutos y sale solo si no se leyó | usuario |
| D4 | El correo viene prendido, con interruptor en Mi perfil. El push se activa en cada dispositivo | usuario |
| D5 | Sin nombre del paciente en el push ni en el correo | usuario |
| D6 | Canal de correo en `shared/`, contador común, freno al 80 % de la cuota y 20 al día por organización | usuario |
| D7 | La recibe el dueño de la cita; una solicitud nueva, todos los usuarios de la organización | usuario |
| D8 | 90 días, con borrado diario | usuario |
| D9 | Pasar a riesgo alto también genera alerta, **solo en la campana** | usuario |
| Canal | Web push como canal principal y correo de respaldo | usuario |
| Sonido | Con Citia **a la vista** suena un tono propio, corto, con interruptor en Mi perfil → Notificaciones. Solo los tres tipos que salen de la app. Con la app cerrada suena el del dispositivo | usuario, 2026-12-27 |
| A1 | **(AA)** El service worker **acusa recibo**; sin acuse en 2 minutos, sale el correo | AA · ADR-19 §4 |
| A2 | **(AA)** Responder una solicitud en la bandeja marca leídas sus alertas | AA · ADR-19 §3 |
| A3 | **(AA)** Cambiar la contraseña deja de enviar a los demás dispositivos | AA · ADR-19 §4 |
| A4 | **(AA)** El destino del push se valida contra una lista de servicios conocidos | AA · ADR-19 §4 |
| A5 | **(AA)** Hasta 10 dispositivos por usuario; el aviso vence a las 4 horas si el dispositivo sigue apagado | AA |
| A6 | **(AA)** El ítem *Recordatorios* del menú cambia de ícono: hoy usa la campana | AA |
| A7 | **(AA)** Sin claves VAPID el push queda apagado y el backend arranca igual | AA |

---

## Entregas

| # | Qué | Rama (en cada repo que toca) | Migración |
|---|---|---|---|
| **1a** | Campana: tabla, hecho nuevo, suscriptor, API, historial y contador | `feature/us05-campana` | `1750000026000` |
| **1b** | Alerta de cita en riesgo alto | `feature/us05-riesgo-alto` | — |
| **2** | Web push. **Cumple el objetivo** para quien lo active | `feature/us05-web-push` | `1750000027000` |
| **3a** | Canal de correo a `shared/` y contador común, sin cambiar los recordatorios | `feature/us05-canal-compartido` | `1750000028000` |
| **3b** | Correo de respaldo e interruptor | `feature/us05-correo-respaldo` | `1750000029000` |

Cada una se puede publicar por separado. **En cada release, primero el backend y después el frontend.** Los números de
migración se confirman al empezar cada entrega. Las alertas cuentan desde el despliegue: no se crean hacia atrás.

---

## Entrega 1a — Campana

### Base de datos: `alertas`

| Columna | Tipo | Nota |
|---|---|---|
| `id` | uuid | PK |
| `tenant_id`, `usuario_id` | uuid | FK; el destinatario |
| `tipo` | varchar + CHECK | los cinco de ADR-19 §1 (el de riesgo entra aquí para no migrar en 1b) |
| `evento_id` | uuid | el hecho del outbox; **sin FK**, porque esa tabla se purga a los 14 días |
| `cita_id`, `solicitud_id` | uuid, opcionales | FK; un CHECK exige lo que corresponde a cada tipo |
| `inicio_cita` | timestamptz, opcional | la hora de la cita cuando ocurrió |
| `ocurrida_en` | timestamptz | `ocurridoEn` del hecho; ordena el historial |
| `leida_en` | timestamptz, opcional | |
| `creada_en` | timestamptz | base del borrado a 90 días |

- Único `(usuario_id, evento_id)`: un hecho repetido no duplica.
- Único parcial `(usuario_id, cita_id, inicio_cita)` para `cita_riesgo_alto`: una por cita y hora.
- Índices: `(usuario_id, ocurrida_en DESC, id DESC)`, parcial de no leídas y `(creada_en)`.

### Hechos

- **`SolicitudCitaRecibida`** (nuevo): `recibir` guarda la solicitud y publica en la **misma transacción**. Payload:
  `solicitudId`. Si la solicitud se descarta en silencio, no se publica nada y la respuesta es la misma.
- **`ReagendamientoSolicitado`** suma `inicio`, la hora de la cita al pedir. Un hecho viejo sin ese dato no falla: la
  alerta sale sin hora.

### Módulo `alerta`

- `SuscriptorAlertas`: los cuatro hechos crean alertas. `SolicitudCitaAceptada`, `SolicitudCitaRechazada` y
  `SolicitudCitaDescartada` marcan leídas las de esa solicitud (A2). `SuscriptorSolicitudes` publica la primera o la
  última al cerrar una petición de otra hora fuera de la bandeja. Si `SolicitudCitaRecibida` llega después de resuelta, la alerta nace leída.
- Lector `sql-lector-alertas.ts` ([ADR-17](../Decisions/ADR-17.md)): `usuarios` (destinatarios), `citas`, `pacientes` y
  `solicitudes_cita` (el nombre, solo al listar). Se declara en el inventario y en el `CLAUDE.md` de cada dueño.
- Job `alertas.purga`: diario a las 04:20 (`APP_TZ`), con candado.

### API (prefijo `/api`, con `JwtAuthGuard`; siempre del usuario del token)

| Método | Ruta | Para qué |
|---|---|---|
| GET | `/alertas?estado=todas\|no_leidas&cursor&limite` | historial, 30 por página (máximo 100) |
| GET | `/alertas/resumen` | `{ noLeidas, ultimaEn }`; es lo que se consulta cada 30 s |
| POST | `/alertas/leidas` | `{ ids }` (hasta 100) o `{ hasta }`; responde `{ noLeidas }` |

- *Marcar todas* manda `hasta` con la fecha de la última que se ve, para no marcar una que llegó recién.
- Un id de otro usuario se ignora: la respuesta no revela que existe.
- La respuesta trae el tipo y los datos; **el texto lo pone el frontend**, como en el riesgo.

### Frontend

- Ítem **Alertas** en el menú con campana y contador, y página `/alertas` con el historial, el filtro y *Marcar todas*.
- Store con consulta cada 30 s, solo con la pestaña visible, y al volver a ella.
- Si hay algo nuevo, se refrescan Resumen, Agenda y el contador de Solicitudes.
- **Enlace directo a una cita:** hoy no existe (el voucher es una ventana). Se agrega `/agenda?cita=<id>`, que la abre con
  `GET /api/citas/:id`. Las solicitudes van a `/solicitudes`.

### Terminado cuando

- [x] **Unitarios:** cada hecho crea su alerta; actor `profesional` o `sistema` no crea; solicitud resuelta marca leída;
      hecho mal formado falla con código corto.
- [x] **Desorden** ([DT-32](../Deudas/DT-32.md)): el mismo grupo de hechos en todos los órdenes, y repetidos, deja
      las mismas alertas, con la misma marca de leída.
- [x] **Integración:** solicitud y hecho se guardan juntos o ninguno; únicos, CHECK y borrado a 90 días; dos usuarios de
      la organización reciben cada uno la suya; otra organización no ve nada.
- [x] `lectores-sql.spec.ts` y `arquitectura.spec.ts` en verde con el módulo nuevo.
- [x] **E2e escritos** y corridos **solo con autorización** (dada el 2026-12-27): el paciente cancela desde su enlace y la alerta aparece; el
      202 del formulario público es igual con y sin alerta.

---

## Entrega 1b — Cita en riesgo alto

- `riesgo` registra su primer `ObservadorCambioRiesgo`, que publica `RiesgoCitaCambiado` con **solo ids** (`citaId`,
  `evaluacionId`, `usuarioId`), en la transacción de la foto ([ADR-14 E6](../Decisions/ADR-14.md)). La foto pasa a llevar
  su `id` y el cambio, el dueño de la cita: hoy no los trae.
- `alerta` relee la última evaluación. Crea la alerta solo si es `alto` y la cita sigue vigente y futura. El lector suma
  `evaluaciones_riesgo`.
- El job corre cada 15 minutos y mira los próximos 7 días, así que la alerta puede tardar 15 minutos.
- Las citas que ya estaban en `alto` al desplegar **no** generan alerta: su nivel no cambió.
- Texto: "La cita del martes 29 a las 15:00 está en riesgo alto". **Nunca** "paciente en riesgo", y sin su nombre.

**Antes del release:** contar cuántas citas llegan a `alto`. La meta de ADR-14 es 1 de cada 10. Si salen muchas más, se
calibra primero. La consulta es de solo lectura y **la corre el usuario**.

### Terminado cuando

- [ ] Sube a `alto` → una alerta; sube, baja y vuelve a subir → sigue siendo una; se reagenda y vuelve a subir → otra.
- [ ] Bajó antes de entregarse el hecho, o la cita ya no está vigente → ninguna.
- [ ] Con `RIESGO_CITA_ACTIVO=false` no se publica nada.

---

## Entrega 2 — Web push

### Base de datos

- **`alertas_dispositivos`**: usuario, `endpoint` (único), claves del navegador, nombre legible ("Chrome en Windows") y
  `verificado_en`. Al activar el undécimo sale el más antiguo (A5).
- **`alertas_envios`**: la fila de trabajo. Alerta, canal (`push` o `correo`), dispositivo, estado, intentos, próximo
  intento, último error (código) y `recibido_en`. Se borra con su alerta; si se borra el dispositivo, queda sin él. Los
  estados siguen a `mensajes_soporte`, más `omitido`.

### API

| Método | Ruta | Para qué |
|---|---|---|
| GET | `/alertas/dispositivos/clave` | `{ activo, clavePublica }`; `activo: false` sin claves VAPID |
| GET | `/alertas/dispositivos` | los míos: id, nombre y fecha; nunca el `endpoint` |
| POST | `/alertas/dispositivos` | alta o verificación, `{ endpoint, claves: { p256dh, auth }, nombre }` → 200 `{ id, nombre, verificadoEn }`; si el `endpoint` era de otro usuario, pasa a ser de este con otro id, y los envíos pendientes del anterior no llegan. Sin claves VAPID → 409 |
| DELETE | `/alertas/dispositivos/:id` | baja; siempre 204, también con un id ajeno |
| POST | `/publico/push/acuse` | sin sesión, `{ envioId }`; siempre 204, con límite de tasa (60 por minuto por IP) |
| GET | `/alertas/resumen` | suma `ultimoAvisoEn`: cuándo ocurrió la más reciente sin leer de los tres tipos que suenan |

### Envío

- El suscriptor crea un envío por dispositivo **en la transacción de la alerta**. El job `alertas.push` corre cada 5 s y
  sigue el patrón de `soporte.envio`: reclama con `SKIP LOCKED`, un envío por transacción.
- Solo a dispositivos con `verificado_en` posterior a `sesiones_validas_desde` (A3). La lista tampoco muestra los otros.
- Antes de llamar se revisa la alerta: ya leída, dispositivo dado de baja, sesión cortada o más de 4 horas → `omitido`,
  con su motivo.
- Contenido: `{ v: 1, envioId, alertaId, titulo, cuerpo, url, ocurridaEn }`. `url` es una ruta interna: `/agenda?cita=<id>`
  o `/solicitudes`.
- Las claves del navegador se validan al activar (punto de la curva P-256): si no sirven, 400.

| Respuesta del servicio push | Qué se hace |
|---|---|
| aceptado | `enviado`; falta el acuse |
| 404 o 410 | se borra el dispositivo |
| 429, 5xx o red | reintento, hasta 5 veces en 10 minutos |
| 400, 401, 403 o 413 | `fallido` y log de alerta: es un problema nuestro |

- **Logs:** solo ids y códigos. **Nunca el `endpoint`**: quien lo tiene junto a las claves puede escribirle al
  dispositivo.
- Librería `web-push` **3.6.7**, detrás de un puerto propio. Es una dependencia nueva. No la 4.0.0, como decía este plan:
  viene solo como módulo ES, y el backend y su Jest son CommonJS.

### Variables de entorno

| Variable | Nota |
|---|---|
| `VAPID_CLAVE_PUBLICA`, `VAPID_CLAVE_PRIVADA` | un par **distinto por entorno**. **Lo genera y lo carga el usuario.** Las dos o ninguna |
| `VAPID_CONTACTO` | `mailto:` o URL `https`, que exige el protocolo. Opcional: sin ella se usa `FRONTEND_URL` si es `https`, y si no `https://citiahealth.cl` |

Son opcionales a propósito (A7): una variable obligatoria sin cargar ya dejó production ~9 minutos abajo en la Fase 3.

### Frontend

- `public/sw.js`: solo muestra el aviso, acusa recibo, avisa a las pestañas abiertas y abre el enlace. **No guarda nada en
  caché ni intercepta peticiones**, para no dejar a nadie con una versión vieja. Se sirve sin caché.
- **Sonido propio:** dos notas sintetizadas (Web Audio, sin archivo). Suena cuando llega un aviso y Citia está a la vista,
  por el push o por la consulta de 30 s, una sola vez por aviso. El service worker le pregunta a la pestaña visible si
  sonó: si sonó, o si el sonido está apagado, muestra la notificación en silencio. Si el navegador bloqueó el audio, suena
  la del dispositivo. El interruptor viene prendido y se guarda **en ese dispositivo**.
- `manifest` con `id` fijo e íconos de 192 y 512 px, que hoy no existen.
- **Mi perfil → Notificaciones** (pestaña nueva): estado de este dispositivo, *Activar*, *Desactivar* y la lista de los
  demás. Una invitación en Resumen, que se puede cerrar, lleva ahí.
- Mensajes propios para: permiso bloqueado (cómo revertirlo), iPhone sin instalar (cómo agregar Citia a la pantalla de
  inicio) y navegador sin soporte.
- *Cerrar sesión* da de baja el dispositivo **antes** de borrar el token; si falla la red, cierra igual. Un token vencido
  no da de baja nada.
- Al entrar al panel con el push activo, se verifica el dispositivo, con dos reintentos. Si cambió la clave del servidor, se
  vuelve a suscribir y se borra el registro anterior. También después de cambiar la contraseña.

### Terminado cuando

- [x] **Unitarios:** la tabla de respuestas; destino fuera de la lista → 400; el contenido no trae nombre ni ids del
      paciente; una confirmación o un riesgo no crean envío.
- [x] **Integración:** dos jobs a la vez no envían dos veces; alta de un `endpoint` ajeno lo reasigna; contraseña cambiada
      deja fuera a los otros; acuse de un id inexistente → 204 sin cambios.
- [x] **Sonido:** suena una vez con Citia a la vista, sin el del dispositivo encima; apagado, no suena ninguno; una
      confirmación no suena.
- [x] Sin claves VAPID: arranca, `activo: false` y la campana funciona. Con pruebas unitarias.
- [x] **E2e escritos** y corridos con autorización (2026-12-27): 541 pasan, 23 suites.
- [ ] **Manual, con la cuenta de prueba:** Windows (Chrome y Edge), Android e **iPhone instalado**; con la app cerrada; y
      con la sesión vencida, que tras iniciar sesión abre la cita.

---

## Entrega 3a — Canal de correo compartido

- `CanalMensajeria`, sus adaptadores y la fábrica pasan a `src/shared/`. El motivo de un rechazo deja de ser de
  recordatorios: cada módulo lo traduce. Los tres tratan igual un canal que lanza ([DT-59](../Deudas/DT-59.md)).
- Tabla **`envios_correo`** (organización, origen, fecha): una fila por correo aceptado, en la transacción del envío. La
  migración **copia los del mes en curso** desde `recordatorios` y `mensajes_soporte`; si no, el contador partiría en cero.
- `recordatorio` cuenta desde ahí. Sus reglas, plantillas y horarios **no cambian**.

### Terminado cuando

- [ ] Las pruebas de `recordatorio` y `soporte` pasan sin cambiar lo que esperan (solo rutas de import).
- [ ] Un correo a soporte cuenta para la cuota que ven los recordatorios.
- [ ] La copia inicial da los mismos totales que el contador anterior más los de soporte.

---

## Entrega 3b — Correo de respaldo

- Tabla **`alertas_preferencias`** (`usuario_id`, `correo`). **Sin fila = prendido.** Rutas `GET` y
  `PUT /alertas/preferencias`, y un interruptor en Mi perfil → Notificaciones.
- El suscriptor crea también un envío `correo` para 2 minutos después. El job `alertas.correo` corre cada minuto, así que
  el correo sale entre 2 y 3 minutos después. Al momento de enviar revisa, en orden:

| Si… | Envío |
|---|---|
| la alerta ya se leyó, o la solicitud ya se resolvió | `omitido` |
| algún dispositivo acusó recibo | `omitido` |
| la preferencia está apagada | `omitido` |
| la plataforma llegó al 80 % de la cuota diaria o mensual | `omitido`, con log |
| la organización lleva 20 hoy | `omitido`, con log |
| nada de lo anterior | se envía |

- El 80 % se calcula sobre `RESEND_CUOTA_DIARIA` y `RESEND_CUOTA_MENSUAL`: al cambiar de plan se ajusta solo.
- Asunto neutro. El cuerpo dice qué pasó y cuándo, con un botón a Citia y cómo apagarlo.

### Terminado cuando

- [ ] Cada fila de la tabla, con reloj inyectado, y sus bordes (cupo 19, 20 y 21; 79 % y 80 %).
- [ ] Con la cuota al 80 %, un recordatorio **sí** sale y una alerta no.
- [ ] El HTML escapa todo, y ninguna plantilla recibe el nombre del paciente.
- [ ] **Manual:** con el computador apagado llega el correo; con el teléfono activo, no.

---

## Antes de publicar

- **La cuenta piloto recibirá correos** desde la entrega 3b sin haber hecho nada, porque vienen prendidos. Conviene que el
  usuario le avise antes a la psicóloga, y que le muestre cómo activar el push desde la entrega 2.
- Ninguna prueba toca esa cuenta: local o cuenta de prueba.
- Las suites en paralelo usan cada una su `TEST_DB_NAME`.
- El frontend no tiene pruebas automáticas: se verifica con `type-check`, `build` y a mano.

## Riesgos

1. **Que nadie active el push.** Lo cubre el correo; la invitación en Resumen busca que sea la excepción.
2. **iPhone:** instalar la app es un paso que la gente no conoce. Se prueba temprano, en la entrega 2.
3. **Ruido por riesgo alto:** se mide antes de publicar la 1b.
4. **Tocar el envío de recordatorios** en la 3a, que ya usan pacientes reales. Por eso va sola y sin cambios de
   comportamiento.
5. **La campana no cumple los 3 segundos** de RNF-01 (hasta unos 35 s). Aceptado en D2.
6. ~~Una petición de otra hora cerrada fuera de la bandeja dejaba su alerta sin leer.~~ Resuelto en la 1a (2026-12-27):
   `solicitud` publica el hecho al cerrarla.

## Fuera de alcance

SSE y `LISTEN/NOTIFY` ([DT-33](../Deudas/DT-33.md)), avisar al paciente de un rechazo ([DT-44](../Deudas/DT-44.md)), el
recordatorio extra de US-07.03, WhatsApp y SMS, elegir qué tipos de alerta recibir, y un horario de silencio.

## Deudas que toca

- **Cierra:** [DT-32](../Deudas/DT-32.md) (1a), [DT-43](../Deudas/DT-43.md) (2) y [DT-59](../Deudas/DT-59.md) (3a).
- **Avanza:** [DT-28](../Deudas/DT-28.md), pieza 1 (1a y 2), y [DT-36](../Deudas/DT-36.md): el contador ve todo, pero la
  cuota sigue siendo una sola.
- **Sigue abierta:** [DT-33](../Deudas/DT-33.md).
- **Prevista** (se ficha en la 3b): un correo de alerta que rebota no queda registrado ni deja de intentarse.
