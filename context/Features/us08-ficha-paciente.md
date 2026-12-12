# Feature: US-08 — Ficha del paciente, corrección de un cierre y citas sin cerrar (RF-01; reducida)

> **Fase:** [Fase 6 — US-08](../Fases/fase-6-us08-ficha.md) · **Feature:** este documento · **Plan:** [US-08](../US/08-ficha-paciente.md) · **Relacionado:** [ADR-14](../Decisions/ADR-14.md) ([enmienda E9–E11](../Decisions/ADR-14.md#e9-corrección-de-un-cierre-y-citas-sin-cerrar-pasan-a-us-08-y-se-cierran-las-a-precisar-p10-decisión-9)), [ADR-04](../Decisions/ADR-04.md) §2, [ADR-09](../Decisions/ADR-09.md) §3 y §6, [ADR-17](../Decisions/ADR-17.md), [ADR-02](../Decisions/ADR-02.md), [ADR-07](../Decisions/ADR-07.md), [DT-47](../Deudas/DT-47.md), [DT-48](../Deudas/DT-48.md), [DT-15](../Deudas/DT-15.md), [DT-30](../Deudas/DT-30.md), [DT-63](../Deudas/DT-63.md), [DT-64](../Deudas/DT-64.md), [DT-65](../Deudas/DT-65.md), [DT-66](../Deudas/DT-66.md), [Q20](../PREGUNTAS-ABIERTAS.md#q20--aceptar-adr-17), [Q21](../PREGUNTAS-ABIERTAS.md#q21--editar-el-contacto-desde-la-ficha), [Q24](../PREGUNTAS-ABIERTAS.md#q24--índice-de-citas-por-paciente), [feature del riesgo de la cita](us0702-riesgo-cita.md) (entrega 2)

**Historia:** US-08 (RF-01), **reducida** por decisión del usuario (P6 a P10, 2026-12-02): ficha sin notas y sin lista
de pacientes · es la **entrega 1** de la rama `feature/fase6-ficha-riesgo`; la entrega 2 es
[US-07.02 · riesgo de la cita](us0702-riesgo-cita.md)
**Estado:** ✅ **cerrada (2026-12-12)**, junto con US-07.02, por decisión del usuario, tras las
[pruebas de etapas](us0702-riesgo-cita.md#pruebas-de-etapas-de-ausencia-en-production-2026-12-07) (que probaron también
la corrección de un cierre y la ficha) y la aceptación de [ADR-17](../Decisions/ADR-17.md) · **en producción desde el 2026-12-04** (backend citia-backend#28, `dddaba1`, mergeado a las 18:21:44 UTC;
frontend citia-frontend#25, `d1188d4`, a las 18:17:59 UTC: **el frontend salió primero**, al revés del orden previsto,
[incidente](us0702-riesgo-cita.md#incidente-el-frontend-salió-primero)) · **verificada en production** el 2026-12-04 con
la cuenta de prueba ([abajo](#verificación-en-production-2026-12-04)); **staging no se probó** · *antes (2026-12-04 →
2026-12-12): «cierre pendiente, junto con US-07.02, de las pruebas de etapas del 2026-12-07»* · *antes (2026-12-02 → 2026-12-04): «🔶 implementada en `feature/fase6-ficha-riesgo`,
sin release»; en `develop` (staging) desde el 2026-12-02 a las 23:31 de Chile (PR #27)*
**Pruebas (2026-12-02, corrida completa de la rama en `aea5103`, con US-07.02):** **3016** unitarios (158 suites),
**400** de integración (22 suites) y **494** e2e (22 suites) en verde contra Postgres local, con `npm run lint` y
`npm run build` limpios; los e2e, con la autorización del usuario ([abajo](#tests-y-verificación))
**Commits:** `b9c24e3` (diseño), `a2bc366` (persistencia y DT-47), `6efc28d` (dominio, API y DTO), `cba39c0`
(Definición de Terminado) · `1e2b982` (merge a `develop`, PR #27), `dddaba1` (release a `main`, PR #28) · filas 161, 162,
164, 167 y 171–173 de la [TRAZABILIDAD](../TRAZABILIDAD.md) · en el frontend: `b6bf759` (fila 169), su merge `afdf1a7`
(citia-frontend#24) y su release `d1188d4` (citia-frontend#25), con su documentación en
`citia-frontend/context/Features/ficha-paciente.md`
**ADRs:** [14](../Decisions/ADR-14.md) (enmienda E9: la corrección y la lista; E10: la ficha no es la calificación; E11:
aislamiento) · [04](../Decisions/ADR-04.md) §2 (la única salida de un terminal) · [17](../Decisions/ADR-17.md)
(aceptado el 2026-12-12; *antes: propuesto*: el lector de la ficha queda en el inventario) · replica [02](../Decisions/ADR-02.md) y
[07](../Decisions/ADR-07.md)

> El porqué está en la enmienda de ADR-14; el contrato completo (decisiones P y F, SQL, DTO, orden por agente y
> Definición de Terminado), en el plan US-08. Este documento resume **lo que existe en el código** (en production desde
> el 2026-12-04; *antes: «de la rama»*) y, en [Desviaciones del contrato](#desviaciones-del-contrato), dónde se apartó
> de él. **Ninguna desviación rediseña.** Las
> reglas locales para los agentes viven en el `CLAUDE.md` de `cita` (y una línea en el de `paciente`).

---

## Qué hace

> *Como profesional quiero abrir la ficha de un paciente desde su cita y ver su contacto, cuántas veces pidió cambiar la
> hora y cuántas veces no confirmó ni llegó en el último año, y todas sus citas.*
> *Como profesional quiero corregir un cierre equivocado dentro de 7 días.*
> *Como profesional quiero ver las citas pasadas que nadie cerró, para marcarlas antes de que el sistema las cierre.*

- **Ficha.** Desde el voucher, *Ver paciente* abre `/pacientes/:id`: nombre, RUT, teléfono y correo; **dos contadores de
  los últimos 365 días** —*Cambios de hora pedidos por el paciente* (con *"Se registra desde el 20 de octubre de
  2026"*) y *No confirmó ni llegó*—, **sin %, sin "tarde", sin etiqueta**; y el historial de citas del paciente en la
  clínica, de la más nueva a la más antigua, de a 20. Sin notas, sin lista de pacientes.
- **Corrección de un cierre** ([DT-48](../Deudas/DT-48.md)). En una cita `asistio`, `no_asistio` o `ghosting`, el
  voucher ofrece *Corregir cierre* mientras no pasen **7 × 24 h desde el primer cierre**, con la fecha límite. Una
  cancelada nunca se corrige. La corrección es una fila nueva en la bitácora; la original no se toca.
- **Citas pasadas sin cerrar.** `pendiente` o `confirmada` ya empezadas del profesional del token, de la más reciente a
  la más antigua, hasta 100. En el frontend es una card del Resumen que solo aparece si hay alguna.
- **La bitácora en orden** ([DT-47](../Deudas/DT-47.md)). `cambios_cita.ocurrido_en` pasa a `DEFAULT clock_timestamp()`:
  la hora de la escritura, no la del comienzo de la transacción.
- **El historial de la cita sin ids internos.** `GET /api/citas/:id/historial` devuelve `CambioCitaDto`, sin `tenantId`,
  `actorId` ni `citaId`, y con `correccion`.

---

## Arquitectura (hexagonal)

Todo vive en el módulo **`cita`** (decisión F1): los contadores y el historial son de tablas de `cita`, y `cita` ya
importa `paciente` (lee el contacto con `PacienteRepository`). Sin módulo nuevo, sin ciclo, sin SQL sobre tablas ajenas.

| Capa | Qué se agrega |
|---|---|
| `domain/` | `primer-cierre.ts` (`PrimerCierre { ocurridoEn, estadoAnterior }`, `TIPOS_CIERRE`) · `correccion-cierre.ts` (`PLAZO_CORRECCION_CIERRE_MS` = 7 × 24 h, `Desenlace`, `corregibleHasta`, puros) · `Cita.corregirCierre(desenlace, ahora, cierre)` y `accionesPermitidas(ahora, cierre?)` con `corregirCierre` · `PlazoCorreccionVencidoError` (409) · puerto de solo lectura `LectorHistorialPaciente` (contadores y citas paginadas) · `CambioCitaRepository.primerCierre` · `CitaRepository.buscarSinCerrar` |
| `application/` | `CitasService`: `corregirCierre`, `sinCerrar`, `detalle` con `corregibleHasta`, `historial` como `CambioCitaDto[]`; `OperacionCita` recibe el `tx` y puede ser asíncrona · `FichaPacienteService` (nuevo: `ficha`, `citas`) |
| `infrastructure/persistence/` | `SqlLectorHistorialPaciente` (solo `citas` y `cambios_cita`) · `primerCierre` en `TypeOrmCambioCitaRepository` · `buscarSinCerrar` en `TypeOrmCitaRepository` · `CambioCitaOrmEntity.ocurridoEn` con `default: () => 'clock_timestamp()'` |
| `presentation/` | `FichaPacienteController` (`@Controller('pacientes')`, solo los `GET` de la ficha) · en `CitasController`: `GET sin-cerrar` (antes de `:id`) y `PATCH :id/corregir-cierre` · DTO: `CorregirCierreDto`, `CambioCitaDto`, `FichaPacienteDto`, `CitasDePacienteDto` / `CitaDePacienteDto`, `ListarCitasPacienteQueryDto`, `corregibleHasta` en `CitaDetalleDto` |

- `paciente` sigue sin importar a nadie de negocio. **Dos controllers comparten el prefijo `pacientes`** en módulos
  distintos (`POST` y `PATCH` en `paciente`; los `GET` de la ficha en `cita`): no chocan porque los métodos son
  distintos. Está anotado en los dos `CLAUDE.md`.
- El servicio sigue con **un solo esqueleto de mutación** (`mutarComoProfesional` → `aplicar`): la corrección lee el
  primer cierre **dentro del `tx`, con la cita ya bloqueada**, y deja la regla a la entidad.
- `src/arquitectura.spec.ts` sigue en verde; `sql-lector-historial-paciente.ts` está en el inventario de
  `src/lectores-sql.spec.ts` con **cero tablas ajenas** ([ADR-17](../Decisions/ADR-17.md), regla 5: todo `sql-*.ts` se
  declara).

---

## Endpoints

Prefijo global `/api`; todas con `JwtAuthGuard`. Tenant y usuario **del token**; nada del cuerpo. `:id` pasa por
`ParseUUIDPipe` (un UUID mal formado → 400).

| Método | Ruta | Controller | Respuesta | Errores |
|---|---|---|---|---|
| `GET` | `/api/pacientes/:id` | `FichaPacienteController` | 200 `FichaPacienteDto` | 400 · 401 · 404 |
| `GET` | `/api/pacientes/:id/citas?pagina` | `FichaPacienteController` | 200 `CitasDePacienteDto` | 400 · 401 · 404 |
| `GET` | `/api/citas/sin-cerrar` | `CitasController` (declarada antes de `:id`) | 200 `CitaDashboardDto[]` | 401 |
| `PATCH` | `/api/citas/:id/corregir-cierre` | `CitasController` | 200 `CitaResponseDto` sin `avisos` | 400 · 401 · 404 · 409 |
| `GET` | `/api/citas/:id/historial` | `CitasController` | 200 **`CambioCitaDto[]`** (cambia el DTO) | 400 · 401 · 404 |
| `GET` | `/api/citas/:id` | `CitasController` | 200 `CitaDetalleDto` **+ `corregibleHasta`** | 400 · 401 · 404 |

### Ficha

`GET /api/pacientes/:id` → `{ id, nombre, rut (formateado, como el voucher), telefono, correo, contadores: { desde,
cambiosPedidosPorPaciente, noConfirmoNiLlego } }`. **Sin `consentimiento` ni `tenantId`** ([DT-63](../Deudas/DT-63.md)
sigue abierta). Paciente inexistente o de otra clínica → el **mismo 404**.

| Contador | Regla (`desde = ahora − 365 × 24 h`, constante `VENTANA_HISTORIAL_MS`) |
|---|---|
| `cambiosPedidosPorPaciente` | `count(*)` de `cambios_cita` con `tipo = 'reagendada'`, `pedido_por = 'paciente'` y `ocurrido_en ≥ desde`, de citas del paciente en el tenant. **No mira el actor**: el profesional puede reagendar por teléfono a pedido del paciente. `pedido_por` vacío no cuenta |
| `noConfirmoNiLlego` | `count(*)` de `citas` del paciente en el tenant con estado **actual** `ghosting` y `desde ≤ inicio ≤ ahora`. Un `ghosting` corregido a `asistio` deja de contar; un `no_asistio` no cuenta |

`GET /api/pacientes/:id/citas?pagina` → `{ citas: [{ id, inicio, fecha, hora, duracionMin, tipoConsulta, estado }],
pagina, porPagina: 20, total }`. Todas las citas del paciente en la clínica (pasadas y futuras, de cualquier estado),
`inicio DESC, id DESC`; `fecha` y `hora` en `APP_TZ` (ADR-07). `pagina` entero de 1 a 10.000 (ausente = 1); fuera de
rango → `citas: []` con el `total`.

**Los contadores no entran a ningún cálculo** ([ADR-14 E10](../Decisions/ADR-14.md#e10-la-ficha-del-paciente-us-08-no-es-la-calificación-p7-p8-p9)):
viven en `cita` y el módulo `riesgo` no los lee.

### Corrección de un cierre

`PATCH /api/citas/:id/corregir-cierre` con `{ desenlace: 'asistio' | 'no_asistio', motivo? }` (`motivo` ≤ 300, como
`MotivoCitaDto`).

| Paso (en `Cita.corregirCierre`) | Si falla |
|---|---|
| el estado es `asistio`, `no_asistio` o `ghosting` (una `cancelada`, `pendiente` o `confirmada` no) | 409 `TransicionEstadoInvalidaError` |
| hay primer cierre en la bitácora (dato inconsistente si no) | 409 |
| `ahora < primerCierre.ocurridoEn + 7 × 24 h` (a los 7 días exactos ya no) | **409** *"El cierre ya no se puede corregir: pasaron 7 días"* (`PlazoCorreccionVencidoError`) |
| destino: `asistio` → `asistio`; `no_asistio` → `no_asistio` si el **primer** cierre fue desde `confirmada`, si no `ghosting` | — |
| el destino es distinto del estado actual (no hay corrección vacía) | 409 |

- **Bitácora:** fila nueva con el tipo del destino (`asistio`, `no_asistio` o `ghosting`, sin valor nuevo en el enum),
  `estado_anterior` = el terminal previo, actor `profesional` y el motivo. Corregir **no alarga** el plazo: se mide
  siempre desde el primer cierre.
- **Hecho:** ninguno nuevo. `CitaAsistida` si el desenlace es `asistio`, si no `CitaNoAsistida`, en el mismo `tx`. Los
  suscriptores de `recordatorio` y `solicitud` reconcilian por el estado actual y no hacen nada con una cita terminal.
- **Voucher:** `accionesPermitidas` suma `corregirCierre` (al final de la lista) solo con primer cierre y dentro del
  plazo; `corregibleHasta` viene **aunque haya vencido** (el voucher dice *"el plazo venció el …"*) y es `null` sin
  primer cierre. El portal llama a `accionesPermitidas` sin cierre: nada cambia para el paciente.
- **Sin log** de negocio: la prueba es la fila de la bitácora.

### Citas sin cerrar

`GET /api/citas/sin-cerrar` → `CitaDashboardDto[]` (la misma forma que la agenda): `estado IN ('pendiente',
'confirmada')`, `inicio ≤ ahora` (las mismas que el voucher deja marcar), del profesional del token, sin límite hacia
atrás, `inicio DESC`, tope `TOPE_SIN_CERRAR = 100`. Con 100, el frontend dice *"Mostramos las 100 más recientes"*.

### Historial de la cita

`GET /api/citas/:id/historial` → `CambioCitaDto[]`: `{ id, tipo, estadoAnterior, estadoNuevo, inicioAnterior,
inicioNuevo, motivo, actorTipo, pedidoPor, correccion, ocurridoEn }`, orden `ocurrido_en ASC, id ASC`. `correccion` =
`estadoAnterior ∈ {asistio, no_asistio, ghosting}`. Deja de exponer `tenantId`, `actorId` y `citaId`: cambio de contrato
**sin consumidor** (el frontend no usa esta ruta).

---

## Esquema de BD

| Migración | Qué hace | `down` |
|---|---|---|
| `1750000023000-ClockTimestampEnCambiosCita` | `cambios_cita.ocurrido_en` pasa de `DEFAULT now()` a `DEFAULT clock_timestamp()`. **No toca datos**: las filas viejas no se reparan (P10) | vuelve a `now()`, sin pérdida |

- La entidad ORM declara el mismo default (el esquema de `synchronize` de los tests queda igual) y el adaptador **no**
  manda `ocurrido_en` en el `INSERT`: lo pone siempre la base.
- Dos cambios en la misma transacción quedan en orden y con horas distintas.
- Sin tablas ni índices nuevos. **No hay índice de `citas` por paciente**: la ficha filtra por `paciente_id` y
  `tenant_id` y hoy se apoya en el índice que empieza por `tenant_id` ([DT-66](../Deudas/DT-66.md),
  [Q24](../PREGUNTAS-ABIERTAS.md#q24--índice-de-citas-por-paciente)).
- Son 25 migraciones con la de US-07.02 (`1750000024000`).

---

## Seguridad y privacidad

| Qué | Cómo |
|---|---|
| Aislamiento | por **clínica** (P6, [DT-64](../Deudas/DT-64.md)): la ficha y su historial muestran todas las citas del paciente en el tenant; las citas sin cerrar son del profesional del token. Paciente de otra clínica → el mismo 404 que uno inexistente (matriz de aislamiento en los e2e) |
| Vocabulario | ningún texto dice "paciente con riesgo", "confiable" ni "%": los contadores son conteos (P8) |
| Datos expuestos | la ficha no trae `consentimiento` ni `tenantId`; el historial de la cita ya no trae `actorId` (el id del usuario o del enlace) |
| Logs | ninguno nuevo; nunca datos del paciente |

---

## Tests y verificación

| Archivo | Tipo | Cubre |
|---|---|---|
| `cita/domain/cita.entity.spec.ts` | unit | la corrección en todas sus combinaciones (desde `confirmada` → `no_asistio`, desde `pendiente` → `ghosting`, `ghosting` de G1 → `asistio`), 409 en terminales canceladas y vigentes, mismo desenlace y sin primer cierre; bordes `+ 7 días − 1 ms` / `+ 7 días` exactos; una segunda corrección no alarga; `accionesPermitidas` con y sin cierre |
| `cita/application/citas.service.spec.ts`, `ficha-paciente.service.spec.ts` | unit | fila de la bitácora y hecho en el mismo `tx`; `detalle` con `corregibleHasta`; `sinCerrar` con el reloj y 100; `desde = ahora − 365 días`; `pagina` → offset; 404 de otro tenant; DTO sin `consentimiento` ni `tenantId` |
| `cita/presentation/citas.controller.spec.ts`, `ficha-paciente.controller.spec.ts`, `dto/*.spec.ts` | unit (pila HTTP con `ValidationPipe` y `ParseUUIDPipe`) | 409 con el mensaje fijo, 404, 400 de `desenlace`, `pagina` 0 o `x`, `motivo` de 301; `sin-cerrar` no se lee como `:id`; `CambioCitaDto` sin ids internos |
| `cita/infrastructure/persistence/*.spec.ts` | unit | adaptadores de `primerCierre`, `buscarSinCerrar` y el lector de la ficha |
| `database/integration/migraciones-us08.integration.spec.ts` | integración | el historial en un lote; default `clock_timestamp()`; `down` a `now()` y subir otra vez |
| `cita/integration/ficha-paciente.integration.spec.ts` | integración | los dos contadores con datos reales (vacío, `profesional`, 366 días, `ghosting` corregido, `no_asistio` y otro tenant no cuentan); página 2 y `total` |
| `cita/integration/cierres-sin-cerrar-persistencia.integration.spec.ts` | integración | `primerCierre` (orden `ocurrido_en, id`) y `buscarSinCerrar` (estados, `inicio ≤ ahora`, usuario y tenant, orden y tope) |
| `cita/integration/correccion-cierre.integration.spec.ts` | integración | corregir un cierre de G1 (actor `sistema`); la bitácora append-only; el hecho en `eventos_salida`; los suscriptores no hacen nada con la terminal |
| `portal-paciente/integration/portal-paciente-concurrencia.integration.spec.ts` | integración | **el escenario de DT-47**, con su caso de control: la bandeja espera el bloqueo mientras el profesional confirma y la bitácora queda `confirmada` antes que `reagendada`; `confirmadaPor` ya no se equivoca |
| `test/ficha-paciente.e2e-spec.ts` (14), `test/corregir-cierre.e2e-spec.ts` (15, con el historial), `test/citas-sin-cerrar.e2e-spec.ts` (7) | e2e con Postgres | las rutas nuevas con su matriz de aislamiento; mover el primer cierre 8 días atrás por SQL → 409 |
| `test/citas-detalle.e2e-spec.ts` (50), `test/pacientes.e2e-spec.ts` (39), `test/citas-dashboard.e2e-spec.ts` (9) | e2e | lo anterior sigue en verde (`PATCH /pacientes/:id` sigue en `paciente`) |

**Resultado de los agentes (2026-12-02):** unitarios de `cita` y `portal-paciente` 962, integración 193 y e2e 134 en
las suites de arriba; cobertura de lo nuevo de US-08 ~98 % de sentencias. **Sin bugs de producción.**

**Corrida completa de la rama (2026-12-02, `aea5103`, junto con US-07.02):** `npm run lint` y `npm run build` limpios;
**3016** unitarios (158 suites), **400** de integración (22 suites) y **494** e2e (22 suites) en verde. Los e2e, con la
autorización del usuario. *Referencia anterior, US-11 (2026-11-14): 2577, 316 y 418.*

**Frontend (`b6bf759`):** `npm run build` (vue-tsc + vite) limpio; no tiene suite de tests. Probado en el navegador con
respuestas simuladas, después contra el backend de la rama en local (2026-12-02) y en production (2026-12-04); **en
staging, no**. *(Antes, al 2026-12-02: «falta probarlo contra el backend real y en staging».)*

### Verificación manual

La [verificación manual mínima del plan](../US/08-ficha-paciente.md#verificación-manual-mínima) pedía staging y, después
del release, production. **Staging no se probó** antes del release, aunque estaba en el checklist de los PR de release
(citia-backend#28 y citia-frontend#25): la verificación se hizo en local y en production. *(Antes, al 2026-12-02, esta
sección se llamaba «Verificación manual pendiente»: ninguna hecha.)*

#### Verificación en local (2026-12-02)

Backend y frontend de la rama contra `citia_dev`, todo bien: la corrección de un cierre con motivo y la ficha del
paciente, junto con el riesgo de la cita de [US-07.02](us0702-riesgo-cita.md#verificación-en-local-2026-12-02). Corrida
completa de tests: 3016 unitarios, 400 de integración y 494 e2e ([arriba](#tests-y-verificación)).

#### Verificación en production (2026-12-04)

En `app.citiahealth.cl`, con la **cuenta de prueba** `admin-clinica` (tenant `d10df7c3`), **no la del piloto**.

| Qué | Lo que se hizo | Lo que se vio |
|---|---|---|
| Corrección de un cierre | una cita de *Paciente 3* del 2026-11-19, marcada *Asistió* y corregida a *No asistió* con motivo | la corrección se guardó; el voucher mostró el plazo *"hasta el viernes, 11 de diciembre a las 15:29"*: 7 días desde el primer cierre (2026-12-04, 15:29 de Chile) |
| Ficha de *Paciente 3* | *Ver paciente* | **0** cambios de hora pedidos por el paciente, **2** *No confirmó ni llegó*, historial con **3** citas |
| Consola del navegador | toda la prueba | sin errores |

Las dos consultas de solo lectura del plan (el default `clock_timestamp()` de `ocurrido_en` y el conteo de
correcciones) **no constan**; la migración `1750000023000` sí se vio aplicada en los Deploy Logs del arranque
([release](#release-2026-12-04)). La card de citas sin cerrar no tiene una prueba propia anotada.

**Pruebas de etapas (2026-12-07, production, cuenta de prueba):** Carla Muñoz (prueba F6) confirmó, quedó como *No
asistió* y se corrigió a *Asistió* con motivo, con el plazo *"hasta el lunes, 14 de diciembre a las 19:01"*; su ficha
quedó con 1 cita (*Asistió*) y *No confirmó ni llegó* en 0. La cita de Ana Torres (prueba F6) apareció en la card
*Citas pasadas sin cerrar*, y el job G1 de las 00:40 la cerró como *Sin respuesta* y la sacó de la card (de 9 a 8).
Detalle en
[us0702 § Pruebas de etapas](us0702-riesgo-cita.md#pruebas-de-etapas-de-ausencia-en-production-2026-12-07).
*(Antes, en el párrafo anterior: «la card de citas sin cerrar no tiene una prueba propia anotada»; ahora la tiene,
ahí.)*

---

## Desviaciones del contrato

El contrato es el plan [US-08](../US/08-ficha-paciente.md). **Ninguna rediseña.**

| Contrato | Implementado |
|---|---|
| "si el esqueleto no deja leer dentro del `tx`, se agrega lo mínimo" | `OperacionCita` recibe el `tx` y puede devolver una promesa; las demás operaciones lo ignoran. Sin copia del esqueleto |
| `accionesPermitidas` suma `corregirCierre` | al **final** de la lista, para no mover el orden de las acciones de US-07.01 |
| historial de la ficha `inicio DESC, id` | `inicio DESC, id DESC`; el `total` va en una consulta aparte y una página fuera de rango no hace la segunda |
| `primerCierre` (orden `ocurrido_en, id`) | igual; el tipo `PrimerCierre` y la lista `TIPOS_CIERRE` viven en `domain/primer-cierre.ts` y `ESTADOS_CON_CIERRE` en la entidad |
| "cuando exista el test de ADR-17, este archivo queda declarado sin tablas ajenas" | declarado en `src/lectores-sql.spec.ts` con `[]` (en la entrega 2) |
| la prueba de DT-47 | con un **caso de control**: con `DEFAULT now()` (lo de antes) el mismo escenario invierte el orden y `confirmadaPor` se equivoca, para que la prueba no pase en falso |
| — | helper nuevo `test/support/app-citas-e2e.ts` para armar la app de las e2e de citas; dobles nuevos en `test/support/in-memory-repositories.ts` |

---

## Orden de despliegue

**Backend antes que frontend**, como en las fases anteriores. El frontend lee `corregibleHasta` (lo tolera ausente) y
llama a rutas que solo existen con este backend: si saliera antes, *Ver paciente* daría 404 y la card de citas sin
cerrar quedaría en error. La migración es aditiva y su `down` no pierde datos. Va en el mismo release que
[US-07.02](us0702-riesgo-cita.md#orden-de-despliegue): un PR `feature/fase6-ficha-riesgo` → `develop` (staging), la
verificación manual en staging, y después el release `develop` → `main`, primero el backend y, con el backend
verificado, el frontend.

---

## Release (2026-12-04)

Mismo release que [US-07.02](us0702-riesgo-cita.md#release-2026-12-04), donde está la tabla de pasos completa. En
resumen:

- **A `develop` (staging):** backend citia-backend#27 (`1e2b982`) el 2026-12-03 a las 02:31:56 UTC (2026-12-02, 23:31
  de Chile) y frontend citia-frontend#24 (`afdf1a7`) a las 02:32:13 UTC. **Staging no se probó.**
- **A `main` (production):** frontend citia-frontend#25 (`d1188d4`) el **2026-12-04 a las 18:17:59 UTC** y backend
  citia-backend#28 (`dddaba1`) a las **18:21:44 UTC**: **al revés del orden previsto**. El contenedor del backend arrancó
  a las 18:23:15 UTC y aplicó `1750000023000` (`ClockTimestampEnCambiosCita`, la de esta entrega) y `1750000024000`
  (*"23 migrations already loaded … 2 new"*).
- **Incidente:** durante ~5 minutos (18:17:59 → 18:23:15 UTC) el frontend nuevo llamó rutas que el backend viejo no
  tenía. Las de esta entrega: `GET /api/pacientes/:id` → **404** (*Ver paciente*) y `GET /api/citas/sin-cerrar` → **400**
  (cayó en `GET /api/citas/:id` y `ParseUUIDPipe` lo rechazó, después de la autenticación). Agenda y citas existentes,
  sin impacto; sin pérdida de datos. Detalle y lecciones en
  [us0702 § Incidente](us0702-riesgo-cita.md#incidente-el-frontend-salió-primero).

---

## Pendientes

| Qué | Nota |
|---|---|
| ~~PR a `develop` y release~~ | ✅ PR #27 a `develop` (2026-12-02) y release PR #28 a `main` (2026-12-04) ([arriba](#release-2026-12-04)) · *antes: «la rama no tiene PR al 2026-12-02»* |
| Verificación manual | ✅ en local (2026-12-02) y en production (2026-12-04) ([arriba](#verificación-manual)); **staging, no** |
| ~~Pruebas de etapas~~ | ✅ 2026-12-07 → 2026-12-12, con US-07.02 ([us0702](us0702-riesgo-cita.md#pruebas-de-etapas-de-ausencia-en-production-2026-12-07)); con eso y ADR-17 aceptado, el usuario **cerró la US el 2026-12-12** |
| ~~Cerrar DT-47 y DT-48 en su índice~~ | ✅ **cerradas** con el release del 2026-12-04, en sus fichas y en el [índice](../Deudas/README.md) (2026-12-07) · *antes: «quedan resueltas en código; se cierran con el release»* |
| [Q21](../PREGUNTAS-ABIERTAS.md#q21--editar-el-contacto-desde-la-ficha) | el contacto se edita desde el voucher, no desde la ficha (decisión del frontend; el usuario la revisa) |
| [Q24](../PREGUNTAS-ABIERTAS.md#q24--índice-de-citas-por-paciente) | índice de `citas` por paciente ([DT-66](../Deudas/DT-66.md)) |
| Las decisiones (AA) F1 a F7 | quedan para que el usuario las revise (el código las sigue) |

---

## Deudas técnicas asociadas

**Cierra (con el release del 2026-12-04; *antes: «resuelve en código, se cierran con el release»*):** [DT-47](../Deudas/DT-47.md) (`clock_timestamp()`, con la prueba de
su escenario en verde) · [DT-48](../Deudas/DT-48.md) (la corrección en 7 días).

**Contrae (con el release):** [DT-64](../Deudas/DT-64.md) (aislamiento solo por clínica). *(2026-12-07: **abierta**,
contraída con el release del 2026-12-04.)*

**Detectó:** [DT-66](../Deudas/DT-66.md) (la ficha y el barrido del riesgo sin índice propio).

**Toca:** [DT-15](../Deudas/DT-15.md) (sigue abierta: a la ficha se entra desde el voucher, sin lista ni búsqueda) ·
[DT-30](../Deudas/DT-30.md) (la lista de citas sin cerrar es su punto 3) · [DT-63](../Deudas/DT-63.md) (la ficha no
muestra la aceptación) · [DT-46](../Deudas/DT-46.md) (sin columnas nuevas; `ocurrido_en` ya declara `timestamptz`) ·
[DT-29](../Deudas/DT-29.md) (las rutas nuevas nacen consumidas; `GET /citas/:id/historial` sigue sin consumidor).

Índice completo: [`../Deudas/README.md`](../Deudas/README.md).
