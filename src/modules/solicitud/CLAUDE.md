# Módulo: solicitud

Solicitudes de hora que un paciente envía desde el enlace público (ADR-09) y la
bandeja donde el profesional las acepta o rechaza. Desde la Fase 3 también las
**peticiones de otra hora** que el paciente hace desde el enlace de SU cita
(`tipo = reagendamiento`, ADR-10 §4, plan `context/US/04-respuesta-paciente.md`).
Contrato de la Fase 1: `context/Features/us02-gestion-citas.md` §"Cierre de Fase 1" (§c).
Desde US-11 ([ADR-16](../../../context/Decisions/ADR-16.md) §5–§6, plan
`context/US/11-terminos-paciente.md`) el formulario trae la versión de los términos que aceptó el
paciente y la bandeja la registra al aceptar.

## Estructura

```
src/modules/solicitud/
├── domain/
│   ├── solicitud-cita.entity.ts          ← SolicitudCita + EstadoSolicitud (recibida|aceptada|rechazada|descartada)
│   │                                        + TipoSolicitud (nueva|reagendamiento); recibir / pedirOtraHora / descartar
│   ├── solicitud-cita.repository.ts      ← Puerto (…ParaActualizar = FOR UPDATE; buscarReagendamientoAbierto[ParaActualizar])
│   ├── transicion-solicitud-invalida.error.ts  ← → 409
│   └── reagendamiento-ya-solicitado.error.ts   ← 23505 de R5 traducido por el adaptador (el portal → 409)
├── application/
│   ├── solicitudes.service.ts            ← Ruta ANÓNIMA: recibir()
│   ├── bandeja-solicitudes.service.ts    ← Ruta AUTENTICADA: listar/aceptar/rechazar
│   ├── solicitudes-otra-hora.service.ts  ← EXPORTADO al portal: abierta() / pedir() (Fase 3)
│   ├── suscriptor-solicitudes.ts         ← SuscriptorEventos del outbox (Fase 3)
│   ├── preferencia-horaria.ts            ← aPreferenciaHoraria(fecha, hora): el texto exacto del frontend (ADR-18)
│   ├── hora-no-ofrecida.error.ts         ← formulario público, fuera del horario → 409
│   ├── solicitud-no-encontrada.error.ts  ← → 404
│   ├── datos-aceptacion-incompletos.error.ts  ← `nueva` sin duracionMin/tipoConsulta → 400
│   └── evento-solicitud-invalido.error.ts     ← hecho mal formado (reintento → carta muerta)
├── infrastructure/persistence/           ← ORM entity + adaptador TypeORM (traduce el 23505 de R5)
├── integration/                          ← contra Postgres (npm run test:integration)
├── presentation/
│   ├── solicitudes-publicas.controller.ts  ← publico/:tenantSlug/solicitudes (sin guard)
│   ├── solicitudes.controller.ts           ← solicitudes (JwtAuthGuard)
│   └── dto/
└── solicitud.module.ts                   ← registra SuscriptorSolicitudes (onModuleInit); exporta SolicitudesOtraHoraService
```

## Endpoints (prefijo global `/api`)

| Método | Ruta                               | Guard | Status | Respuesta |
|--------|------------------------------------|-------|--------|-----------|
| POST   | `/publico/:tenantSlug/solicitudes` | — (5/h por IP) | 202 siempre / 400 / 409 | `SolicitudRecibidaDto` (idéntica exista o no el tenant) |
| GET    | `/solicitudes?estado=&citaOrigenId=` | JWT | 200 / 400 | `SolicitudBandejaDto[]` (defecto `recibida`, tope 100) |
| POST   | `/solicitudes/:id/aceptar`         | JWT   | 201 / 400 / 404 / 409 | `{ solicitud, cita }` |
| POST   | `/solicitudes/:id/rechazar`        | JWT   | 200 / 404 / 409 | `SolicitudBandejaDto` (sin cuerpo) |

- **Formulario público (US-11, D5):** `consentimiento` tiene que ser `true` (`@Equals(true)`, mensaje
  *"Debes aceptar los términos de uso y el aviso de privacidad"*) y `terminosVersion` es obligatoria y del
  catálogo de `paciente` con una versión que recibe aceptaciones (`@VersionTerminosVigente()`, mensaje fijo
  `MENSAJE_VERSION_TERMINOS_NO_VIGENTE`). Los dos son 400 del `ValidationPipe`, **antes** de buscar la
  organización: el 202 sigue uniforme. La versión se guarda en `solicitudes_cita.terminos_version`
  (`SolicitudesService.recibir`, ver "Al recibir una `nueva`").
- **`fecha` (YYYY-MM-DD) y `hora` (HH:mm) del formulario público (ADR-18):** opcionales, pero juntas (una sola →
  400). Con ellas, `SolicitudesService.recibir` pregunta `ConsultaHorarioService.ofrece` después del RUT y **antes** de
  buscar la organización y de la regla de la solicitud abierta; si la hora no se ofrece, `HoraNoOfrecidaError` → 409
  con mensaje para el paciente. No revela nada: el horario ya es público y una organización que no existe responde como
  una sin configurar. `preferenciaHoraria` (sigue siendo obligatoria en el cuerpo) se **ignora** y la arma
  `aPreferenciaHoraria` con el texto exacto del frontend, que la bandeja lee con una expresión regular. Sin ellas
  (pestañas abiertas con el frontend anterior), todo como antes.
- `estado` admite `recibida | aceptada | rechazada | descartada`. `citaOrigenId` (uuid,
  opcional): solo las de reagendamiento de esa cita; el voucher pregunta
  `?citaOrigenId=<id>&estado=recibida` ("El paciente pidió otra hora"). Otro tenant → `[]`.
- `SolicitudBandejaDto` (Fase 3, aditivo): `tipo`, `citaOrigenId` y
  `citaOrigen: { inicio, duracionMin, estado } | null` (la cita de origen TAL COMO ESTÁ;
  `null` en una `nueva`). `motivo` puede ser `''` y `rut`/`correo` `null` en una de
  reagendamiento. Nunca `tenantId`, `usuarioId` ni `enlaceId`. US-11 (D13, aditivo):
  `terminosVersion: string | null` (la bandeja muestra *"· aceptó los términos v1.0"*; `null` en las de
  reagendamiento y en las anteriores al despliegue).
- `aceptar`: cuerpo `{ inicio, duracionMin?, tipoConsulta? }`.
  - `nueva`: `duracionMin` y `tipoConsulta` obligatorios (si faltan, 400 del servicio:
    "Para aceptar una solicitud nueva, duracionMin y tipoConsulta son obligatorios");
    `cita` = respuesta de `POST /citas` (con `paciente` y `avisos`). La cita nace con
    `origen = solicitud_publica` (US-07.01: `agendar(…, OrigenCita.SOLICITUD_PUBLICA)`; no se expone).
    **US-11:** si la solicitud trae `terminosVersion`, en el MISMO tx y después de `agendar`,
    `PacientesService.registrarAceptacion` con canal `formulario_publico`, `solicitudId`, la versión de la
    solicitud y `aceptadaEn = recibidaEn` (el acto fue al enviar); eso pone `consentimiento = true` también
    si el paciente ya existía por RUT, y la respuesta sale con `cita.paciente.consentimiento = true`. Sin
    versión, nada. Si el registro falla, no queda cita ni solicitud aceptada.
  - `reagendamiento`: solo `inicio` (lo demás se ignora). MUEVE la cita de origen con
    `CitasService.reagendarEnTx(…, PedidoPor.PACIENTE)` (mismo id, vuelve a `pendiente`,
    `CitaReagendada`; la bitácora anota `pedido_por = paciente` sin preguntar, US-07.01 H3: el
    paciente lo pidió por su enlace. El parámetro es obligatorio en `reagendarEnTx`);
    `cita` = respuesta de `PATCH /citas/:id/reagendar` (con `avisos`, sin `paciente`);
    `solicitud.citaId = citaOrigenId`. Cita de origen terminal → 409; inexistente → 404.
- Errores: `SolicitudNoEncontradaError`/`CitaNoEncontradaError` → 404,
  `TransicionSolicitudInvalidaError`/`TransicionEstadoInvalidaError` → 409,
  `DatosAceptacionIncompletosError` → 400.

## Reglas del módulo

- **Dependencias: solicitud → cita, solicitud → paciente y solicitud → horario, nunca al revés.**
  La bandeja usa `CitasService.agendar`, `reagendarEnTx` y `resumenesPorIds` (exportados
  por `CitaModule`) y, desde US-11, `PacientesService.registrarAceptacion` (canal
  `formulario_publico`); pedir otra hora lee la ficha con `PacienteRepository`. Los DTO usan el
  decorador `@VersionTerminosVigente()` de `paciente/presentation`. `cita` no
  importa nada de aquí: `solicitud` se entera de lo que le pasa a la cita por el
  **outbox** (suscriptor). `cita_id` y `cita_origen_id` no tienen FK a propósito (ADR-09).
- **`cita` lee esta tabla con SQL (US-07.01), sin importar el módulo:**
  - el job G1 (`cita/infrastructure/persistence/sql-candidatas-ghosting.ts`) excluye las citas con
    una petición de otra hora abierta: lee `tipo` (`reagendamiento`), `estado` (`recibida`) y
    `cita_origen_id`, y se apoya en `uq_solicitud_reagendamiento_recibida`;
  - el relleno de `citas.origen` (migración `1750000015000`) leyó `cita_id`, `tipo = 'nueva'` y
    `estado = 'aceptada'`.

  Cambiar esas columnas, sus valores o ese índice obliga a revisar el job G1.
- **`alerta` también la lee con SQL (ADR-19), sin importar el módulo:** `sql-lector-alertas.ts` usa `id`, `tenant_id`,
  `estado` (`recibida`) y `nombre_paciente`. Además, `alertas.solicitud_id` tiene FK a esta tabla (`RESTRICT`).
- **Al recibir una `nueva` (US-05, ADR-19):** `recibir` guarda la solicitud y publica
  `SolicitudCitaRecibida` `{ solicitudId }` en la misma transacción (`ocurridoEn` = `recibidaEn`). Las lecturas van
  antes. Un descarte silencioso (organización inexistente, solicitud ya abierta) no abre transacción ni publica, y el
  202 es el mismo. Lo escucha `alerta`.
- **Tres servicios separados.** `SolicitudesService` (anónimo) tiene el
  repositorio de solicitudes, tenants, la lectura del horario (`ofrece`) y, solo para lo anterior, `TransactionRunner` y
  `PublicadorEventos`: **no** darle `CitasService` ni `PacientesService` (la aceptación nace en la bandeja, D10). Todo lo autenticado va en `BandejaSolicitudesService`.
  `SolicitudesOtraHoraService` no abre transacciones: corre en la del portal.
- **Aceptar/rechazar**: una transacción + `buscarPorIdParaActualizar` (FOR UPDATE);
  `asegurarResolvible` **antes** de crear/mover nada. Aceptar dos veces → 409.
- **Orden de bloqueo (Fase 3): la SOLICITUD primero, después la cita.** La bandeja
  bloquea la solicitud y luego `reagendarEnTx` bloquea la cita. El portal bloquea la
  cita y solo LEE la solicitud (`buscarReagendamientoAbierto`, sin bloqueo); el
  suscriptor solo bloquea la solicitud. Nadie toma los dos en orden inverso → sin
  interbloqueos. Por eso el portal NO descarta la petición al cancelar. Aceptar una `nueva` (US-11):
  solicitud → paciente (el correo vacío en `agendar` y la bandera al registrar) → cita **nueva**;
  nunca una cita existente después del paciente.
- **Paciente al aceptar una `nueva`** (vía `PacientesService.resolverOCrear`): si el
  RUT ya existe se vincula sin tocar su ficha, **salvo** el correo vacío, que se
  completa con el de la solicitud en la misma transacción (ADR-13 §14). Un correo ya
  guardado, igual o distinto, nunca se reemplaza. **Segunda excepción (US-11, ADR-16 §4):** si la
  solicitud trae versión, la aceptación del paciente pone `consentimiento = true` en su ficha.
- **La bandeja es de la organización**: filtra por `tenantId` del token, no por
  profesional. Quien resuelve queda como `usuarioId`. `citaOrigen` se resuelve con UNA
  lectura por lote (`resumenesPorIds`), sin N+1.
- **Datos sensibles**: `rut` canónico en BD, formateado en la respuesta, nunca en
  la URL. Los eventos (`SolicitudCitaRecibida`, `SolicitudCitaAceptada`, `SolicitudCitaRechazada`,
  `SolicitudCitaDescartada`, `ReagendamientoSolicitado`) llevan solo ids (y la hora de la cita). No se guarda motivo de rechazo (DT-26).
- **Reagendamiento (Fase 3)**: `tipo = reagendamiento` exige `cita_origen_id`
  (CHECK); una `nueva` exige `rut` y `correo` (CHECK). Como mucho UNA de
  reagendamiento `recibida` por cita de origen (índice único parcial
  `uq_solicitud_reagendamiento_recibida`): el adaptador traduce su 23505 a
  `ReagendamientoYaSolicitadoError` (la transacción queda abortada: dejar que el error
  la revierta). La regla anti-spam por RUT solo cuenta `nueva`. `descartada` la pone
  el sistema (suscriptor), nunca una persona.
- `AceptarSolicitudDto.inicio` exige zona explícita (`@IsInstanteConZona`, en
  `shared/presentation/`).
- Respuestas de aceptar/rechazar se proyectan desde la entidad cargada. `guardar`
  conserva `recibidaEn` del dominio porque el `save` de TypeORM no relee
  @CreateDateColumn en un UPDATE. `recibida_en` es `timestamptz` (también en la
  entidad ORM, para que `synchronize` en tests no la cree sin zona).

### Pedir otra hora (`SolicitudesOtraHoraService`, exportado)

- `abierta(cita, tx)`: la de reagendamiento `recibida` de la cita, sin bloqueo.
- `pedir(cita, enlace, { preferencia, motivo? }, tx)`: copia nombre, teléfono, RUT,
  correo (en blanco → `null`) y consentimiento de la FICHA del paciente; nace
  `recibida` con `usuarioId` = dueño de la cita, `citaOrigenId`, `enlaceId`; motivo
  ausente o en blanco → `''`. No toca la cita (R1). Publica `ReagendamientoSolicitado`
  `{ citaId, usuarioId (dueño), solicitudId, inicio, actor: { tipo: 'paciente', id: enlaceId } }`
  en el mismo tx (`inicio` = la hora de la cita al pedir, US-05); sin datos del paciente, preferencia, motivo ni token.
- No valida el enlace ni las acciones permitidas: lo hace el portal, en el mismo tx.

### Suscriptor del outbox (`SuscriptorSolicitudes`, ADR-12 §4)

| Hecho | Efecto sobre la de reagendamiento `recibida` de esa cita |
|---|---|
| `CitaCancelada`, `CitaAsistida`, `CitaNoAsistida` (también con `estado = ghosting`: la inasistencia del profesional sobre una `pendiente` o el job G1 de `cita`, US-07.01) | `descartada` (`resueltaEn` = ahora) |
| `CitaReagendada` con `actor.tipo = 'profesional'` | **atendida** = `aceptada` con `usuarioId` = `actor.id` y `citaId` = la cita |
| `CitaReagendada` del paciente / sistema / sin actor | nada |

- **Decisión del orquestador (2026-10-15), restaura ADR-10 "atendida al reagendar":**
  si el profesional mueve la cita desde el voucher con una petición abierta, la
  petición queda respondida, como si la hubiera aceptado en la bandeja. Si la aceptó en
  la bandeja, ya no queda ninguna abierta (se aceptó en el mismo tx que publicó
  `CitaReagendada`): no-op.
- **Solo atiende peticiones recibidas ANTES del reagendamiento**
  (`recibidaEn ≤ ocurridoEn` del hecho). El hecho llega segundos después (DT-33): una
  petición hecha ya con la hora nueva no se cierra sola; la decide la bandeja.
- Idempotente (busca solo `recibida` con `FOR UPDATE`; repetir el hecho no encuentra
  nada), sin efectos externos, sin logs con datos del paciente. Un hecho sin `tenantId`,
  `citaId`, `actor.id` (si es del profesional) u `ocurridoEn` válido lanza
  `EventoSolicitudInvalidoError` (nombra el campo, nunca el valor) → reintento → carta
  muerta.
- **Publica al cerrar una petición**, en el mismo tx y solo con ids (ADR-19 §3): `SolicitudCitaDescartada`
  (`{solicitudId, citaId}`) o `SolicitudCitaAceptada` (`{solicitudId, citaId, usuarioId}`). Los escucha `alerta`.

## Tests

- Unitarios junto a cada archivo (bandeja, pedir otra hora, suscriptor, DTOs —también
  `crear-solicitud.dto.spec.ts`, US-11—, adaptador con la traducción del 23505).
- e2e sin BD: `test/solicitudes-bandeja.e2e-spec.ts` (incluye peticiones de otra hora).
- Con Postgres: `integration/solicitudes-persistencia.integration.spec.ts`,
  `integration/solicitud-recibida-outbox.integration.spec.ts` (solicitud y hecho, juntos o ninguno) y
  `test/portal-paciente.e2e-spec.ts` (bandeja + portal + suscriptor + carrera real del
  23505).
