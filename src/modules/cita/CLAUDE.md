# Módulo: cita

Citas del profesional (US-02, US-02.08, US-06), su bitácora append-only y, desde la Fase 3, el **enlace
del paciente** a su cita (US-04). Diseño: [ADR-04](../../../context/Decisions/ADR-04.md) (estados),
[ADR-09](../../../context/Decisions/ADR-09.md) (alta, reagendar, bitácora), [ADR-11](../../../context/Decisions/ADR-11.md)
(solapamientos), [ADR-12](../../../context/Decisions/ADR-12.md) (outbox) y [ADR-10](../../../context/Decisions/ADR-10.md)
(enlace y respuesta del paciente) y [ADR-14](../../../context/Decisions/ADR-14.md) §9–§10 (registro de hechos:
marcas desde `pendiente`, quién lo pidió, origen, primera apertura y job G1). Planes: `context/US/04-respuesta-paciente.md`
(Fase 3), `context/US/07.01-registro-hechos.md` (US-07.01) y `context/US/08-ficha-paciente.md` (US-08: ficha
del paciente, corrección de un cierre y citas sin cerrar; ADR-14 E9–E10).

## Estructura

```
src/modules/cita/
├── domain/                                  ← puro (ADR-02: ni @nestjs ni typeorm)
│   ├── cita.entity.ts                       ← Cita, 6 estados, OrigenCita, guardas, accionesPermitidas, chocaCon
│   ├── cambio-cita.entity.ts                ← CambioCita (bitácora), TipoCambio, ActorCambio, PedidoPor
│   ├── actor.ts                             ← Actor = profesional | paciente | sistema (+ mapeos)
│   ├── enlace-cita.entity.ts                ← EnlaceCita: emitir / siguienteVersion / invalidar / permiteActuarSobre
│   ├── derivador-token-enlace.ts            ← puerto DerivadorTokenEnlace + esFormatoTokenEnlace (43 base64url)
│   ├── *.repository.ts                      ← puertos (Cita, CambioCita, EnlaceCita)
│   ├── candidatas-ghosting.ts               ← puerto CandidatasGhosting del job G1 (US-07.01): reclamarSiguiente / contar
│   ├── cierre-ghosting.ts                   ← CORTE_GHOSTING (2026-10-17T03:22Z) + limiteCierreGhosting(ahora, tz) (puro)
│   ├── primer-cierre.ts                     ← PrimerCierre { ocurridoEn, estadoAnterior } + TIPOS_CIERRE (US-08)
│   ├── correccion-cierre.ts                 ← PLAZO_CORRECCION_CIERRE_MS (7 × 24 h), Desenlace, corregibleHasta (puro, US-08)
│   ├── lector-historial-paciente.ts         ← puerto de solo lectura de la ficha: contadores + citas paginadas (US-08)
│   └── exceptions/
│       ├── transicion-estado-invalida.error.ts   ← → 409
│       ├── cita-aun-no-comienza.error.ts         ← marca antes de la hora de inicio → 409 (US-07.01)
│       └── plazo-correccion-vencido.error.ts     ← corrección pasados 7 días → 409, mensaje fijo (US-08)
├── application/
│   ├── citas.service.ts                     ← casos de uso; UN esqueleto de mutación (ver Reglas)
│   ├── enlaces-cita.service.ts              ← asegurarActivo / resolver / invalidar / registrarPrimeraApertura
│   ├── cierre-ghosting.service.ts           ← caso de uso del job G1 (simulado / activo, un tx por cita)
│   ├── ficha-paciente.service.ts            ← ficha del paciente (US-08): contacto, contadores, historial de a 20
│   ├── cita-no-encontrada.error.ts          ← → 404 (inexistente u otro tenant, sin distinguir)
│   ├── enlace-cita-no-valido.error.ts       ← → 404 del portal ("Enlace no válido o vencido")
│   ├── datos-paciente-requeridos.error.ts / rango-fechas-invalido.error.ts   ← → 400
├── infrastructure/
│   ├── persistence/                         ← ORM (citas, cambios_cita, enlaces_cita) y adaptadores;
│   │                                           sql-candidatas-ghosting.ts (job G1, SQL a mano)
│   ├── planificacion/
│   │   └── planificador-cierre-citas.ts     ← cron `citas.cierre_ghosting` (minuto 40, APP_TZ), lote 200
│   └── seguridad/
│       ├── hmac-derivador-token-enlace.ts   ← HMAC-SHA256 + sha256 con node:crypto
│       └── clave-enlace-cita.ts             ← lee ENLACE_CITA_CLAVE (respaldo solo fuera de producción)
├── integration/                             ← contra Postgres (npm run test:integration)
├── presentation/
│   ├── citas.controller.ts                  ← `citas` (JwtAuthGuard), traducción única de errores
│   ├── ficha-paciente.controller.ts         ← `pacientes` (JwtAuthGuard): SOLO los GET de la ficha (US-08)
│   └── dto/
├── cita.module.ts                           ← exporta CitasService, EnlacesCitaService, DerivadorTokenEnlace,
│                                               CierreGhostingService
└── cita-planificacion.module.ts             ← SOLO el job G1 (PlanificadorCierreCitas); lo importa solo AppModule
```

## Endpoints (prefijo global `/api`, todos con JWT)

| Método | Ruta | Status | Respuesta / notas |
|--------|------|--------|-------------------|
| POST | `/citas` | 201 / 400 | `CitaResponseDto` con `avisos`. Con `paciente` (US-11): `paciente.consentimiento` tiene que ser `true` y `paciente.terminosVersion`, del catálogo; registra la aceptación de canal `profesional` |
| GET | `/citas?desde&hasta` | 200 / 400 | `CitaDashboardDto[]` (máx. 42 días) |
| GET | `/citas/hoy` | 200 | `CitaDashboardDto[]` |
| GET | `/citas/sin-cerrar` | 200 | `CitaDashboardDto[]`: `pendiente`/`confirmada` con `inicio ≤ ahora` del profesional del token, `inicio` desc, tope 100 (US-08). Declarada ANTES de `:id` |
| GET | `/citas/:id` | 200 / 400 / 404 | `CitaDetalleDto` (voucher) + `confirmadaPor` / `canceladaPor` (Fase 3) + `corregibleHasta` (US-08) |
| PATCH | `/citas/:id/confirmar` | 200 / 404 / 409 | `CitaResponseDto` sin `avisos` |
| PATCH | `/citas/:id/cancelar` | 200 / 400 / 404 / 409 | cuerpo `{ motivo?, pedidoPor? }`; `CitaResponseDto` sin `avisos` |
| PATCH | `/citas/:id/asistencia` · `/inasistencia` | 200 / 404 / 409 | `CitaResponseDto` sin `avisos`; 409 también antes de la hora de inicio (US-07.01) |
| PATCH | `/citas/:id/reagendar` | 200 / 400 / 404 / 409 | cuerpo `{ inicio, motivo?, pedidoPor? }`; `CitaResponseDto` con `avisos` |
| PATCH | `/citas/:id` (editar) | 200 / 404 / 409 | `CitaResponseDto` con `avisos` |
| PATCH | `/citas/:id/corregir-cierre` | 200 / 400 / 404 / 409 | cuerpo `{ desenlace: 'asistio' \| 'no_asistio', motivo? }`; `CitaResponseDto` sin `avisos` (US-08, ver abajo) |
| GET | `/citas/:id/historial` | 200 / 400 / 404 | `CambioCitaDto[]` (US-08): **sin** `tenantId`, `actorId` ni `citaId`; con `pedidoPor` (US-07.01) y `correccion: boolean`. Orden `ocurrido_en, id` |
| POST | `/citas/:id/enlace/invalidar` | **204** / 400 / 404 | sin cuerpo; 204 también sin enlace activo |

`GET /citas/:citaId/recordatorios` NO vive aquí: es del módulo `recordatorio`.

**Ficha del paciente (US-08, F1): rutas `pacientes/*` que viven AQUÍ** (`FichaPacienteController`):

| Método | Ruta | Status | Respuesta / notas |
|--------|------|--------|-------------------|
| GET | `/pacientes/:id` | 200 / 400 / 404 | `FichaPacienteDto` `{ id, nombre, rut (formateado), telefono, correo, contadores: { desde, cambiosPedidosPorPaciente, noConfirmoNiLlego } }`. Sin `consentimiento` ni `tenantId` |
| GET | `/pacientes/:id/citas?pagina` | 200 / 400 / 404 | `CitasDePacienteDto` `{ citas: CitaDePacienteDto[], pagina, porPagina: 20, total }`; `pagina` entero 1..10.000 (ausente = 1); fuera de rango → `citas: []` con el `total` |

`POST /pacientes` y `PATCH /pacientes/:id` siguen en el módulo `paciente` (`PacientesController`): mismo prefijo,
métodos distintos, sin choque. La ficha vive en `cita` porque los contadores y el historial son de tablas de `cita`
y `paciente` no importa módulos de negocio. Aislamiento por clínica (P6): paciente inexistente o de otra clínica →
el mismo 404. Los contadores no entran a ningún cálculo (ADR-14 E10).

### Alta manual y los términos del paciente (US-11, ADR-16 §7)

- **`crearCita` con `dto.paciente`** (lo que usa el modal *Nueva cita*): dentro de su transacción y
  **después** de `agendar(…, MANUAL)`, `PacientesService.registrarAceptacion` con canal `profesional`,
  `usuarioId` = el del token, la versión de `dto.paciente.terminosVersion` y `aceptadaEn` = el reloj del
  servicio. Pone `consentimiento = true` (también en un paciente existente por RUT) y la respuesta sale con
  `paciente.consentimiento = true`. Si falla, se revierte la cita.
- **Con `pacienteId`**: sin cambios, no registra nada (no trae casilla).
- **`agendar` no registra nada** por sí mismo: la bandeja (`solicitud`) registra su propio canal
  (`formulario_publico`) en su caso de uso.
- `CrearPacienteDto` (el `paciente` en línea): `@Equals(true)` en `consentimiento` y
  `@VersionTerminosVigente()` en `terminosVersion` (opcional solo en el tipo). Un `VersionTerminosNoVigenteError`
  que llegue al servicio → 400 con el mensaje fijo `MENSAJE_VERSION_TERMINOS_NO_VIGENTE`.
- **Orden de bloqueo:** paciente (correo vacío; la bandera al registrar) → cita **nueva**. No toca ninguna
  cita existente.
- Dependencia `cita → paciente` (ya existía, `CitaModule` importa `PacienteModule`): `paciente` no importa
  `cita` (sin ciclo).

### Asistencia, inasistencia y la hora (US-07.01, ADR-14 §9)

| Desde | `…/asistencia` | `…/inasistencia` |
|---|---|---|
| `pendiente` | `asistio` (directo, sin confirmar) | **`ghosting`** (bitácora `ghosting`, actor `profesional`) |
| `confirmada` | `asistio` | `no_asistio` |
| terminal | 409 `TransicionEstadoInvalidaError` | 409 `TransicionEstadoInvalidaError` |

- **Guarda de la hora en el dominio:** `ahora ≥ inicio` (a la hora EXACTA ya se puede). Antes → 409
  con el mensaje fijo de `CitaAunNoComienzaError` (*"La cita todavía no comienza: la asistencia y la
  inasistencia se marcan desde su hora de inicio"*). Orden: primero el estado (una terminal responde lo
  de siempre aunque sea antes de su hora), después la hora. El reloj es el de `CitasService`.
- **`accionesPermitidas(ahora)`** recibe el reloj (obligatorio): `asistencia` e `inasistencia` solo
  desde el inicio. `pendiente` antes: `confirmar, cancelar, reagendar, editar`; desde el inicio: `confirmar,
  cancelar, reagendar, asistencia, inasistencia, editar`. `confirmada` antes: `cancelar, reagendar, editar`
  (ya **no** trae las marcas); desde el inicio: `cancelar, reagendar, asistencia, inasistencia, editar`.
  Terminales: `[]`. El portal la llama con su `ahora` (no cambia su comportamiento).
- No hay ruta `ghosting`: la produce `…/inasistencia` sobre una `pendiente` o el job G1 (`marcarGhosting`).

### Corrección de un cierre (US-08, DT-48; ADR-14 E9)

- **La única salida de un terminal**: `Cita.corregirCierre(desenlace, ahora, primerCierre)`, solo entre `asistio`,
  `no_asistio` y `ghosting`. Una `cancelada` nunca. Destino: `asistio` → `asistio`; `no_asistio` → `no_asistio` si
  el **primer** cierre fue desde `confirmada`, si no `ghosting`.
- **Plazo**: `ahora < primerCierre.ocurridoEn + 7 × 24 h` (`PLAZO_CORRECCION_CIERRE_MS`, `corregibleHasta`). A los 7
  días exactos ya no. Corregir no alarga el plazo. `PrimerCierre` lo lee `CambioCitaRepository.primerCierre`
  (orden `ocurrido_en, id`).
- **Errores (en este orden)**: estado sin desenlace → `TransicionEstadoInvalidaError` (409); sin primer cierre → 409;
  plazo vencido → `PlazoCorreccionVencidoError` (409, *"El cierre ya no se puede corregir: pasaron 7 días"*); el mismo
  desenlace que el actual → 409.
- **Servicio**: el esqueleto de siempre (`mutarComoProfesional` → `aplicar`). La `OperacionCita` recibe el `tx` y
  puede ser asíncrona: la corrección lee `primerCierre` DENTRO del tx, con la cita ya bloqueada.
- **Bitácora**: fila nueva con el tipo del destino, `estado_anterior` = el terminal previo, actor `profesional` y el
  motivo; la fila original no se toca. **Hecho**: ninguno nuevo; `CitaAsistida` o `CitaNoAsistida` según el
  desenlace (como H8).
- **Voucher**: `accionesPermitidas(ahora, cierre?)` suma `corregirCierre` (al final de la lista) solo con primer
  cierre y dentro del plazo; sin `cierre` (el portal) nada cambia. `detalle` lee `primerCierre` (sin bloqueo) solo en
  `asistio | no_asistio | ghosting`; `corregibleHasta` viene aunque haya vencido, y es `null` sin primer cierre.
- **Historial**: `correccion = estadoAnterior ∈ {asistio, no_asistio, ghosting}`.

### Quién lo pidió (`pedidoPor`, US-07.01 H3)

- `cancelar` y `reagendar` aceptan `pedidoPor?: 'paciente' | 'profesional'` (`@IsOptional() @IsEnum`,
  distingue mayúsculas; `'sistema'`, `''`, `'PACIENTE'`, un número o un objeto → 400 *"pedidoPor debe
  ser "paciente" o "profesional""*). Ausente o `null` = sin dato = `null` en la bitácora (cuenta como del
  profesional). La pantalla lo exige; la API no.
- Lo anotan `paciente` solos: `cancelarComoPaciente` (portal) y `reagendarEnTx` (su único llamador, la
  bandeja al aceptar una petición de otra hora; el parámetro es **obligatorio**).
- **Invariante en `CambioCita.registrar`** (espejo de los dos CHECK): `pedidoPor` solo en `cancelada` /
  `reagendada`, y con actor `paciente` solo vacío o `paciente` (`RangeError`). **Solo rechaza, nunca
  completa**: el adaptador reconstruye las filas con `registrar`.
- No viaja en los hechos ni se expone en el detalle o el dashboard (H11); sí en `…/historial`.

### `confirmadaPor` / `canceladaPor`

`'paciente' | 'profesional' | 'sistema' | null`, del último cambio `confirmada` / `cancelada` de la
bitácora. `confirmadaPor` solo con estado `confirmada | asistio | no_asistio` **y** solo si esa
confirmación es POSTERIOR al último `reagendada` (H9, US-07.01: una `pendiente` puede ir directo a
`asistio`, y una confirmación de la hora anterior no cuenta; a igual instante tampoco). Lo calcula
`ultimosCambiosPorTipo(…, [confirmada, reagendada])`. `canceladaPor` solo con `cancelada`.

### `avisos` (crear, editar, reagendar y aceptar una solicitud)

`{ solapamientos: CitaDashboardDto[], fueraDeHorario: boolean }`, siempre los dos. `fueraDeHorario` (ADR-18): la
cita no cabe entera en el horario de atención de su profesional DUEÑO (`ConsultaHorarioService.fueraDeHorario`, en
el mismo `tx`, después de guardar); sin horario configurado es siempre `false`. Informa: nunca cambia el código de
estado ni impide guardar.

## Reglas del módulo

- **Quién puede importar `CitaModule`:** `solicitud` (bandeja: `agendar(…, SOLICITUD_PUBLICA)`,
  `reagendarEnTx(…, PedidoPor.PACIENTE)` y la lectura por lote `resumenesPorIds` → `{ id, inicio,
  duracionMin, estado }`, sin paciente ni tipo de consulta; repositorio `buscarPorIds`, sin bloqueo),
  `recordatorio` (solo `EnlacesCitaService.asegurarActivo`), `portal-paciente` (`resolver`,
  `registrarPrimeraApertura` + acciones del paciente) y el módulo hermano `CitaPlanificacionModule`
  (`CierreGhostingService`). **`cita` no importa ninguno de ellos** (sin ciclos; sí importa `paciente`,
  que no importa a nadie de negocio, y `horario`, que lee `citas` con SQL propio y no importa `cita`); se entera de lo demás por el
  outbox, nunca por import. **Única dependencia de esquema (US-07.01):** `SqlCandidatasGhosting` LEE
  con SQL `recordatorios` y `solicitudes_cita` (ver "Esquema de US-07.01"), sin imports de TypeScript.
- **Tenant y usuario del token, nunca del body.** El paciente nunca manda ids: todo es
  `token → enlace → cita → tenant`.
- **Un solo esqueleto de mutación** (`CitasService.aplicar`): operación de dominio (recibe el `tx`; puede
  leer dentro de él, US-08) → `guardar` →
  `registrarCambio` → `publicar`, todo en el `tx`. Lo usan el profesional (`mutar` = carga con
  bloqueo + `aplicar`), el paciente (`confirmarComoPaciente` / `cancelarComoPaciente`, que reciben
  la cita YA bloqueada) y el job G1 (`cerrarPorGhostingEnTx`, `ACTOR_SISTEMA`, con la cita YA
  bloqueada por el reclamo). **No copiarlo.**
- **Actor** (`domain/actor.ts`): bitácora `actor_tipo` + `actor_id` (usuario si `profesional`, id del
  `EnlaceCita` si `paciente`, nulo si `sistema`). Los hechos llevan `actor: { tipo, id }` y su
  `usuarioId` es el **dueño** de la cita (`cita.usuarioId`), no quien hizo la petición.
- **Bloqueo de la cita = `FOR NO KEY UPDATE`** (no `FOR UPDATE`): toda mutación carga la cita con
  `buscarPorIdParaActualizar` (exige `tx`). Serializa igual las mutaciones de una cita, pero no choca con
  el `FOR KEY SHARE` que toma el `INSERT` en `enlaces_cita` (FK a `citas`) mientras el envío del
  recordatorio mantiene su transacción abierta durante la llamada al proveedor. No cambiarlo a
  `FOR UPDATE`: lo vigila `portal-paciente/integration/portal-paciente-concurrencia.integration.spec.ts`.
  Las lecturas (`detalle`, `historial`, listados, `resumenesPorIds`) no bloquean.
- **Orden de bloqueo: siempre la CITA primero** y después su enlace (`resolver`, `invalidar` y la
  autocorrección de `asegurarActivo`). Evita interbloqueos entre profesional, paciente e invalidación.
- **La regla de qué transición es legal vive en la entidad** (ADR-04 §1); el servicio solo orquesta.
- **Hechos** (outbox, misma transacción): `CitaCreada`, `CitaConfirmada`, `CitaCancelada`,
  `CitaAsistida`, `CitaNoAsistida`, `CitaReagendada`, `CitaEditada`. Payload: `citaId`, `pacienteId`,
  `usuarioId` (dueño), `estado`, `inicio`, `inicioAnterior`, `actor`. Nunca datos del paciente, motivo,
  tipo de consulta, `pedidoPor`, token ni hash.
- **Ningún hecho nuevo en US-07.01 (H8):** toda inasistencia publica `CitaNoAsistida`, también cuando el
  destino es `ghosting` (del profesional o del job G1, actor `sistema` con `id: null`); toda asistencia,
  `CitaAsistida`. El `estado` y el `actor` del payload dicen cómo se materializó. Los suscriptores de
  `recordatorio` y `solicitud` no cambian.

### Enlace del paciente (Fase 3)

- **Uno activo por cita** (índice único parcial), el mismo en todos sus recordatorios (E1). Nace
  perezosamente con el primer recordatorio enviado (`asegurarActivo`, en el tx del envío; E3).
- **Token recalculable** (E2): `base64url(HMAC-SHA256(ENLACE_CITA_CLAVE, "enlace-cita:<cita>:<versión>"))`,
  43 caracteres. En la base solo `token_hash = sha256(token)` hex. El token **nunca** se guarda, se
  registra en logs ni viaja en hechos.
- **Validez** (`EnlaceCita.permiteActuarSobre`, dentro del tx): no revocado ∧ misma cita y tenant ∧
  cita `pendiente|confirmada` ∧ `ahora < inicio` vigente. Sin revocación al pasar a terminal.
- **`resolver(token, tx)`**: formato inválido → `null` sin tocar la base; si no, enlace por hash → cita
  bloqueada (id y tenant del enlace) → **relee** el enlace → validez. Cualquier fallo → `null` (el
  portal responde el mismo 404). `confirmarComoPaciente` / `cancelarComoPaciente` repiten la validez
  (`EnlaceCitaNoValidoError` → mismo 404).
- **Invalidar** (S1): revoca el activo (`motivo_revocacion = invalidado`, `revocado_por` = usuario);
  el siguiente recordatorio emite `max(version) + 1`.
- **Cambio de `ENLACE_CITA_CLAVE` (DT-45):** `asegurarActivo` detecta que el activo no corresponde a
  la clave vigente, bloquea la cita, relee, lo revoca como sistema (`revocado_por` nulo), emite la
  versión siguiente y deja un `warn` (`enlace_cita.reemitido_por_cambio_de_clave`) con ids y versión. El
  correo anterior deja de servir. Si aun así el activo no corresponde (dos claves vivas a la vez),
  **lanza**: el envío lo trata como error interno y reintenta.
- **Primera apertura (US-07.01, H5):** `registrarPrimeraApertura(enlace, ahora, tx)` → puerto
  `UPDATE … SET primera_apertura_en = $2 WHERE id = $1 AND primera_apertura_en IS NULL`. La llama SOLO el
  `GET` del portal, con el enlace que devolvió `resolver` (válido y con la cita YA bloqueada: el
  `UPDATE` toma el enlace después de la cita). No toca la cita, la bitácora ni el outbox; no registra
  nada en el log. Un enlace sin `id` lanza. Si el `UPDATE` falla, falla la transacción (500). Se guarda
  por versión: tras invalidar, el enlace nuevo empieza sin apertura. Lo mutable del enlace es la
  revocación (`guardar`) y la apertura (su propio método); ninguno pisa la columna del otro.

### Esquema de US-07.01 (registro de hechos)

Migraciones `1750000015000` a `1750000018000`, aditivas y con `down`. Plan:
`context/US/07.01-registro-hechos.md`; diseño: [ADR-14](../../../context/Decisions/ADR-14.md) §9–§10.

| Tabla | Qué | Notas |
|---|---|---|
| `citas` | `origen` (`enum_citas_origen`: `manual` \| `solicitud_publica`) NOT NULL DEFAULT `'manual'` | obligatorio en `CrearCitaProps` (`agendar(…, origen)`: `crearCita` → `MANUAL`, la bandeja → `SOLICITUD_PUBLICA`). El DEFAULT cubre el despliegue, el seed y los INSERT a mano. Relleno: `solicitud_publica` solo si una solicitud `nueva` aceptada creó la cita. No se expone |
| `cambios_cita` | `pedido_por` (`enum_cambios_cita_pedido_por`: `paciente` \| `profesional`) NULL | vacío = del profesional. `CHK_cambios_cita_pedido_por` (solo `cancelada`/`reagendada`) y `CHK_cambios_cita_pedido_por_paciente` (actor `paciente` ⇒ vacío o `paciente`). Sin relleno (H12) |
| `enlaces_cita` | `primera_apertura_en` TIMESTAMPTZ NULL | por versión del enlace; la escribe `registrarPrimeraApertura` (`UPDATE … WHERE primera_apertura_en IS NULL`, `true` si escribió). `guardar` (revocación) no la toca |
| `citas` | `idx_cita_pendiente_inicio` ON (`inicio`) WHERE `estado = 'pendiente'` | índice del job G1: su consulta escribe `c."estado" = 'pendiente'` **sin cast** para usarlo |

- **Puertos:** `CambioCitaRepository.ultimosCambiosPorTipo` (antes `ultimoActorPorTipo`) devuelve
  `{ actor, ocurridoEn }` por tipo. `EnlaceCitaRepository.registrarPrimeraApertura(enlaceId, ahora, tx)`.
  `CandidatasGhosting` (`reclamarSiguiente` con `FOR NO KEY UPDATE OF c SKIP LOCKED`, `tx` obligatorio;
  `contar` sin bloqueo) → `SqlCandidatasGhosting` (registrado en `CitaModule`), barrido **global**
  (ADR-12 §6).
- **Un solo mapeo fila → `Cita`:** `citaDesdeFila` + `columnasCita(alias)` en `typeorm-cita.repository.ts`.
  El SQL a mano sobre `citas` los usa; una columna nueva se agrega ahí (el `Record` no compila sin ella).
- **Dependencia de esquema del job G1** (como `LectorCitas` en `recordatorio`): `sql-candidatas-ghosting.ts`
  lee `recordatorios.estado` (`enviado`/`entregado`), `proveedor` (≠ `registro`), `enviado_en` e
  `inicio_cita`, y `solicitudes_cita.tipo` (`reagendamiento`), `estado` (`recibida`) y `cita_origen_id`.
  Cambiar esas columnas o valores obliga a revisar ese archivo.
- En SQL a mano, **nunca castear a un tipo enum por nombre**: difiere entre la migración (`enum_citas_*`) y
  `synchronize` (tests). Comparar con literales sin cast o por `::text`.

### Job G1: cierre por `ghosting` (US-07.01, DT-11)

| Pieza | Archivo |
|---|---|
| corte y límite (puros) | `domain/cierre-ghosting.ts` (`CORTE_GHOSTING`, `limiteCierreGhosting(ahora, tz)` = 00:00 de hoy en `APP_TZ`) |
| puerto / adaptador | `domain/candidatas-ghosting.ts` / `infrastructure/persistence/sql-candidatas-ghosting.ts` |
| caso de uso | `application/cierre-ghosting.service.ts` (`CierreGhostingService.ejecutar({ activo, lote, continuar })`) |
| planificador | `infrastructure/planificacion/planificador-cierre-citas.ts` (`PlanificadorCierreCitas`) |
| módulo hermano | `cita-planificacion.module.ts` (`CitaPlanificacionModule`): importa `CitaModule`, **solo lo importa `AppModule`** |

- **Regla:** `pendiente` ∧ `corte < inicio < limite` ∧ un recordatorio `enviado|entregado` por un
  proveedor real (≠ `registro`), desde el corte y con `inicio_cita = citas.inicio` ∧ sin petición de otra
  hora `recibida`. Lo que queda fuera sigue `pendiente` (neutra). Una petición rechazada no protege.
- **Cron** `citas.cierre_ghosting` = `0 40 * * * *` en `APP_TZ` (cada hora, minuto 40), lote **200**
  (constante). Con `PLANIFICADOR_ACTIVO=false` no registra nada. Sin latido de Better Stack.
- **`CIERRE_GHOSTING_ACTIVO`** (`shared/infrastructure/config/entorno.ts`, `l.booleano(…, false)`):
  apagado por defecto en TODOS los entornos; se lee en cada tick y solo un `true` validado lo prende.
  - **Apagado:** UNA llamada a `contar` (sin transacción, sin bloqueo, sin `CitasService`): **no escribe
    nada** y deja siempre `citas.cierre_ghosting.simulado` `{ candidatas, masAntigua, limite, corte }`.
  - **Prendido:** una transacción por cita: `reclamarSiguiente` → `CitasService.cerrarPorGhostingEnTx`
    (bitácora `ghosting` con actor `sistema` y `actor_id` nulo + `CitaNoAsistida`, mismo `tx`). Una
    cita que falla se revierte sola, va a `fallidas` y se excluye del resto del tick; un fallo del
    reclamo (infraestructura) sube. Log `citas.cierre_ghosting` `{ cerradas, fallidas, interrumpido,
    limite }`; por cita fallida, `citas.cierre_ghosting.cita_fallida` `{ citaId, tenantId, codigo }`;
    si el tick falla, `citas.cierre_ghosting.fallido`.
- **Idempotente y seguro con varias réplicas:** `SKIP LOCKED` reparte las citas, `TrabajoSinSolapamiento`
  impide dos ticks en un proceso y una cita cerrada deja de ser candidata (si una lectura vieja la
  reclamara, el dominio la rechaza: de un terminal no se sale). Apagado ordenado como los demás jobs.
- **Logs solo con ids, conteos y fechas**; nunca datos del paciente. `ejecutarCierre()` es público
  (pruebas y prueba manual).

## Quién lee mis tablas (ADR-17, regla 6)

Otros módulos leen tablas de `cita` con su propio SQL, **solo lectura**, sin importar `CitaModule`. Están en el
inventario de `src/lectores-sql.spec.ts` ([ADR-17](../../../context/Decisions/ADR-17.md), aceptado el 2026-12-12). Cambiar una
columna o un valor de abajo obliga a revisar ese lector y su prueba de integración.

| Lector | Módulo | Tablas de `cita` y lo que usa |
|---|---|---|
| `recordatorio/infrastructure/persistence/sql-lector-citas.ts` | `recordatorio` (ADR-13 §1) | `citas`: `id`, `tenant_id`, `usuario_id`, `paciente_id`, `inicio`, `estado`, para planificar y reconciliar recordatorios (además lee `pacientes`, `usuarios` y `tenants`, que no son de `cita`) |
| `riesgo/infrastructure/persistence/sql-lector-senales.ts` | `riesgo` (US-07.02) | `citas`: `id`, `tenant_id`, `usuario_id`, `inicio`, `estado` (`pendiente`/`confirmada` por `::text`), `creado_en` · `cambios_cita`: `cita_id`, `tenant_id`, `tipo` (`creada`, `reagendada`), `pedido_por` (`paciente`), `ocurrido_en`, `id` · `enlaces_cita`: `cita_id`, `tenant_id`, `primera_apertura_en`. Prueba: `riesgo/integration/lector-senales.integration.spec.ts` |
| `horario/infrastructure/persistence/sql-lector-citas-vigentes.ts` | `horario` (ADR-18) | `citas`: `id` (solo para ordenar), `tenant_id`, `usuario_id`, `inicio`, `duracion_min`, `estado` (`pendiente`/`confirmada` por `::text`), para contar las citas que quedan fuera del horario recién guardado. Prueba: `horario/integration/horario-persistencia.integration.spec.ts` |
| `alerta/infrastructure/persistence/sql-lector-alertas.ts` | `alerta` (ADR-19) | `citas`: `id`, `tenant_id`, `paciente_id`, para mostrar el nombre del paciente en cada alerta. Además, `alertas.cita_id` tiene FK a `citas` (`RESTRICT`). Prueba: `alerta/integration/alertas-persistencia.integration.spec.ts` |

- **Lo que lee `riesgo` depende del orden de la bitácora** (`max(ocurrido_en)` de `creada|reagendada` es la reserva):
  `clock_timestamp()` (DT-47) es parte del contrato. Un tipo de cambio nuevo, renombrar `pedido_por` o cambiar el
  significado de `primera_apertura_en` obliga a revisar `sql-lector-senales.ts` y las reglas de `riesgo/domain/reglas/`.
- **Lo que `cita` lee de otros** (el otro sentido): `sql-candidatas-ghosting.ts` (job G1) lee `recordatorios` y
  `solicitudes_cita` (ver "Esquema de US-07.01"). `sql-lector-historial-paciente.ts` (la ficha) solo lee tablas propias
  y está en el inventario con cero tablas ajenas.
- Un lector nuevo de estas tablas se declara en el inventario y en esta tabla.

## Tests

- Unitarios junto a cada archivo. `application/` no importa `infrastructure/` (ni en los specs:
  `src/arquitectura.spec.ts`): usa `test/support/derivador-token-enlace-de-prueba.ts` y los dobles de
  `test/support/in-memory-repositories.ts` (`InMemoryCitaRepository`, `InMemoryEnlaceCitaRepository`…).
- Las pruebas de dominio que no miran la hora usan un reloj posterior a todas sus citas; la guarda de
  la hora tiene las suyas (`cita.entity.spec.ts`, "guarda de la hora"). Las e2e con el reloj REAL que
  marcan asistencia sobre una cita futura mueven antes su `inicio` al pasado con SQL.
- e2e sin BD: `test/citas-detalle.e2e-spec.ts` (voucher, invalidar), `test/citas-rango.e2e-spec.ts`.
- Rutas de US-08 sin BD (pila HTTP con `ValidationPipe` y `ParseUUIDPipe`): `presentation/citas.controller.spec.ts`
  (corregir-cierre, sin-cerrar antes de `:id`) y `presentation/ficha-paciente.controller.spec.ts`.
- Con Postgres: `integration/*.integration.spec.ts`, `test/citas-dashboard.e2e-spec.ts`,
  `test/pacientes.e2e-spec.ts`. Las que listan entidades a mano deben incluir `EnlaceCitaOrmEntity`
  (lo registra `CitaModule`) y, si truncan `citas`, también `enlaces_cita` (FK).
