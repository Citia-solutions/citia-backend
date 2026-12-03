# Feature: US-07.02 — Riesgo de la cita (RF-08; sin calificar al paciente)

> **Fase:** [Fase 5 — US-07](../Fases/fase-5-us07-scoring.md) (se construye con la [Fase 6](../Fases/fase-6-us08-ficha.md), como entrega 2) · **Feature:** este documento · **Plan:** [US-07.02](../US/07.02-riesgo-cita.md) · **Relacionado:** [ADR-14](../Decisions/ADR-14.md) (§5.b y [enmienda del 2026-12-02](../Decisions/ADR-14.md#enmienda-2026-12-02-riesgo-de-la-cita-sin-calificar-al-paciente), E1 y E4–E8, E11), [ADR-17](../Decisions/ADR-17.md), [ADR-12](../Decisions/ADR-12.md) §4–§6, [ADR-13](../Decisions/ADR-13.md) §4, [ADR-02](../Decisions/ADR-02.md), [ADR-07](../Decisions/ADR-07.md), [DT-50](../Deudas/DT-50.md), [DT-49](../Deudas/DT-49.md), [DT-26](../Deudas/DT-26.md), [DT-64](../Deudas/DT-64.md), [DT-65](../Deudas/DT-65.md), [DT-66](../Deudas/DT-66.md), [Q20](../PREGUNTAS-ABIERTAS.md#q20--aceptar-adr-17), [Q22](../PREGUNTAS-ABIERTAS.md#q22--textos-de-motivos-y-sugerencias-del-riesgo), [Q23](../PREGUNTAS-ABIERTAS.md#q23--marca-de-riesgo-en-la-agenda-y-en-el-historial), [feature de la ficha](us08-ficha-paciente.md) (entrega 1)

**Historia:** US-07.02, que el 2026-12-02 pasó a ser **riesgo de la cita**: solo señales de la cita, **no califica a la
persona** (decisiones del usuario P1 a P5, P6 y P11). La calificación del paciente es US-07.04 (espera los términos
v2.0) y las acciones, US-07.03 (🚧, fuera de alcance) · es la **entrega 2** de la rama `feature/fase6-ficha-riesgo`,
después de [US-08](us08-ficha-paciente.md), que corrigió el orden de la bitácora (DT-47)
**Estado:** 🔶 **implementada en `feature/fase6-ficha-riesgo`, sin release** (2026-12-02) · sin PR a `develop` todavía ·
**prendida por defecto** al desplegar (`RIESGO_CITA_ACTIVO=true`, P11) · verificación manual pendiente en staging y
production ([abajo](#verificación-manual-pendiente))
**Pruebas (2026-12-02, corrida completa de la rama en `aea5103`, con US-08):** **3016** unitarios (158 suites),
**400** de integración (22 suites) y **494** e2e (22 suites) en verde contra Postgres local, con `npm run lint` y
`npm run build` limpios; los e2e, con la autorización del usuario ([abajo](#tests-y-verificación))
**Commits:** `b9c24e3` (diseño), `9daab20` (persistencia), `d461e2c` (reglas y ruta), `05669ac` (tarea, interruptor y
ADR-17 como test), `aea5103` (Definición de Terminado) · filas 161, 163, 165, 166 y 168 de la
[TRAZABILIDAD](../TRAZABILIDAD.md) · en el frontend: `97f3f97` (fila 170), con su documentación en
`citia-frontend/context/Features/riesgo-cita.md`
**ADRs:** [14](../Decisions/ADR-14.md) (pesos y umbrales de §5.b sin cambios; la enmienda fija las dos capas, el cálculo
al leer más la foto, los límites de tiempo, las Estrategias y el Observador, el módulo `riesgo` y el interruptor) ·
[17](../Decisions/ADR-17.md) (**propuesto**, implementado: `src/lectores-sql.spec.ts`; falta que el usuario lo acepte,
[Q20](../PREGUNTAS-ABIERTAS.md#q20--aceptar-adr-17)) · usa [12](../Decisions/ADR-12.md) §5–§6 (planificador y barrido
global) · replica [02](../Decisions/ADR-02.md)

> El porqué está en la enmienda de ADR-14 y en ADR-17; el contrato completo (decisiones R1 a R9, SQL, DTO, casos
> dorados, orden por agente y Definición de Terminado), en el plan US-07.02. Este documento resume **lo que existe en
> el código de la rama** y, en [Desviaciones del contrato](#desviaciones-del-contrato), dónde se apartó de él.
> **Ninguna desviación rediseña.** Las reglas locales viven en el `CLAUDE.md` de `riesgo` (nuevo) y en la sección
> *Quién lee mis tablas* de los de `cita` y `recordatorio`.

---

## Qué hace

> *Como profesional quiero ver qué citas de hoy y mañana están en riesgo de perderse y por qué, con una sugerencia de
> qué hacer, para llamar o reorganizar a tiempo.*

- **Califica la hora, no a la persona.** Seis señales de la cita (reserva lejana, la hora cambiada 2 o más veces a pedido
  del paciente, el recordatorio que no llegó, el enlace sin abrir, sin confirmar a 3 horas, confirmada) suman puntos;
  la calificación del paciente vale 0 para todos (rango −4..+6). Tres niveles: **bajo** (≤ 0), **medio** (1 a 3),
  **alto** (≥ 4).
- **Solo muestra.** Una sugerencia para el profesional (*llamar o hacer sobrecupo*, *confirmar por otro medio*, *pedir
  confirmación*); nada se hace solo.
- **Al leer.** La ruta calcula en el momento con una función pura. Una **foto** cada 15 minutos guarda el nivel de las
  citas de los próximos 7 días **solo cuando cambia**, para calibrar después (ADR-14 §5.f).
- **Solo citas vigentes y futuras.** Una cita que ya empezó, o que está cerrada o cancelada, no tiene riesgo.
- **Frontend (`97f3f97`):** pestaña **"Riesgo de ausencia"** en el Resumen (hoy y mañana o 7 días), card **"Citas en
  riesgo"** (*"Hoy: 1 alto · 4 medio · 12 en orden"*) y una **marca solo para medio y alto** en *Citas de hoy* y en el
  voucher. **"Citas en riesgo", nunca "pacientes con riesgo".** Nada de esto lo ve el paciente. Con el cálculo apagado
  no aparece nada.

---

## Arquitectura (hexagonal)

Módulo nuevo **`riesgo`** (decisión R1, enmienda E8). No importa `paciente`, `CitaModule` ni `RecordatorioModule`; lee
`citas`, `cambios_cita`, `recordatorios` y `enlaces_cita` con su propio SQL de solo lectura bajo
[ADR-17](../Decisions/ADR-17.md). **Nadie importa `riesgo`**, salvo su módulo hermano de planificación.

| Capa | Qué hay |
|---|---|
| `domain/` (TS puro) | `SenalesCita` y `RecordatorioLeido` (**sin `pacienteId`**) · `ReglaRiesgo` (Estrategia), `MOTIVOS_RIESGO` y `NIVELES_RIESGO` · **seis reglas, una clase por archivo** en `reglas/` · `evaluarRiesgo` (función pura; `null` = no aplica) y `REGLAS_RIESGO` · `PARAMETROS_RIESGO` (pesos, umbrales, plazos en ms, `motivosFalla`, `version`; un solo lugar) · `sugerir` · puertos `LectorSenales` (solo lectura), `EvaluacionesRiesgoRepository` (solo inserción) y `CandadoTarea` |
| `application/` | `ConsultarRiesgoService` (la ruta) · `RegistrarEvaluacionesService` (el tick de la foto) · `ObservadorCambioRiesgo` (punto de extensión de US-07.03; **sin observadores**) · `RangoRiesgoInvalidoError` (400) |
| `infrastructure/` | `persistence/`: `SqlLectorSenales`, `TypeOrmEvaluacionesRiesgoRepository`, `PgCandadoTarea`, `EvaluacionRiesgoOrmEntity`, `soporte-sql.ts` · `config/riesgo-cita-activo.ts` · `planificacion/planificador-riesgo.ts` |
| `presentation/` | `RiesgoController` (`JwtAuthGuard` sin importar `AuthModule`, como `tenant`) · `ListarRiesgoQueryDto`, `RiesgoCitasDto` / `RiesgoCitaDto` |
| módulos | `riesgo.module.ts` (providers con `useFactory`; exporta solo `RegistrarEvaluacionesService`) · `riesgo-planificacion.module.ts` (lo importa solo `AppModule`) |

```mermaid
flowchart LR
  APP["AppModule"] --> R["riesgo"]
  APP --> RP["riesgo-planificacion"]
  RP --> R
  R --> S["SharedModule<br/>(TransactionRunner)"]
  R -. SQL de solo lectura (ADR-17) .-> T["citas · cambios_cita · enlaces_cita (cita)<br/>recordatorios (recordatorio)"]
  R -. enums puros por archivo .-> D["cita/domain · recordatorio/domain"]
```

- **Regla estricta de ADR-14 (decisión 7) como test:** `src/arquitectura.spec.ts` comprueba que **ningún archivo de
  `src/modules/riesgo/` importa de `modules/paciente`** (con su caso del detector), y `src/lectores-sql.spec.ts`, que el
  SQL de `riesgo` no nombra `pacientes` ni columnas de la persona (`tipo_consulta`, `nombre`, `rut`, `telefono`,
  `correo`, …).
- El dominio importa solo **enums puros** de `cita/domain` y `recordatorio/domain` (`EstadoCita`, `ESTADOS_VIGENTES`,
  `TipoCambio`, `PedidoPor`, `MotivoRecordatorio`); si `recordatorio` renombra un motivo de falla, no compila y su
  spec falla ([DT-31](../Deudas/DT-31.md) no cambia).
- **La ruta y la foto usan la misma función** (`evaluarRiesgo`). **No se publica nada en el outbox** (R4).

### Las reglas

| Regla (motivo) | Suma cuando | Puntos |
|---|---|---|
| `ReservaLejana` (`reserva_lejana`) | `inicio − reservadaEn > 14 días` (en ms; 14 días exactos no). `reservadaEn` = el último cambio `creada` o `reagendada`; si no hay, `citas.creado_en` | +1 |
| `ReagendadaPorPaciente` (`reagendada_por_paciente`) | 2 o más `reagendada` con `pedido_por = 'paciente'` (vacío = profesional, no cuenta) | +1 |
| `RecordatorioNoEntregado` (`recordatorio_no_entregado`) | algún recordatorio de la **hora vigente** falló (`fallido`: `correo_invalido`, `rechazado`, `vencido`, `cuota_agotada`, `rebote`; `omitido`: `sin_correo`, `correo_suprimido`, `limite_tenant`) y **ninguno** salió (`enviado`/`entregado`) | +3 |
| `EnlaceSinAbrir` (`enlace_sin_abrir`) | pasaron 12 h (exactas suman) desde la primera entrega de la hora vigente y el enlace no se abrió después de `reservadaEn`. **Sin umbral** para aperturas pegadas a la entrega ([DT-49](../Deudas/DT-49.md), R3) | +1 |
| `SinConfirmar` (`sin_confirmar`) | `pendiente` y faltan 3 h o menos (exactas suman) | +1 |
| `Confirmada` (`confirmada`) | `confirmada` | −4 |

No son falla: `creada_tarde`, `fusionado`, `sin_consentimiento` ni ningún `cancelado`. Un recordatorio de la hora
anterior a un reagendamiento no cuenta. Los motivos salen en el orden de las reglas. **Una regla nueva es una clase
más** en `reglas/` y un motivo en `MOTIVOS_RIESGO`; el motor no cambia (US-07.04 agregará la suya).

**Sugerencia (R6):** `alto` → `llamar_o_sobrecupo`; `medio` con `recordatorio_no_entregado` →
`contactar_por_otro_medio` (no se insiste por el canal que falló); `medio` → `pedir_confirmacion`; `bajo` → `null`.

---

## Endpoint

| Método | Ruta | Respuesta | Errores |
|---|---|---|---|
| `GET` | `/api/riesgo/citas?desde&hasta` | 200 `RiesgoCitasDto` | 400 · 401 |

- `desde` y `hasta`: instantes ISO 8601 **con zona** (`@IsInstanteConZona`, como `GET /api/citas`). `hasta > desde` y
  `hasta − desde ≤ 8 días` (en ms; 8 exactos sí); si no, 400 con mensaje en español.
- Las citas **del profesional del token** (tenant y usuario del JWT) con `desde ≤ inicio < hasta`, `inicio > ahora`,
  `pendiente` o `confirmada`.
- Respuesta: `{ activo, evaluadoEn, citas: [{ citaId, inicio, nivel, motivos, sugerencia }] }`. Orden alto → medio →
  bajo; dentro de cada nivel, por `inicio` (y `citaId`). **Sin puntos** (ADR-14 §5.g) y **sin datos del paciente**
  (R5): el frontend cruza por `citaId` con `GET /api/citas?desde&hasta`. Motivos y sugerencia son **códigos**; el texto
  lo pone el frontend.
- El voucher usa la misma ruta con un rango de un minuto que contiene solo el inicio de su cita (sin ruta nueva).
- Con `RIESGO_CITA_ACTIVO=false`: `{ activo: false, evaluadoEn, citas: [] }`, **sin leer la base ni validar el rango**
  (el token se sigue exigiendo).
- `GET /api/citas/hoy` **no cambia**: el dashboard no trae riesgo (lo prueba la e2e).

---

## La foto: tarea `riesgo.evaluacion`

`PlanificadorRiesgo` (patrón de `PlanificadorCierreCitas`, [ADR-12 §5](../Decisions/ADR-12.md)): cron
**`30 */15 * * * *`** en `APP_TZ` (cada 15 minutos, segundo 30), lote **2000** (constante `LOTE_RIESGO`). No se registra
con `PLANIFICADOR_ACTIVO=false` ni con `RIESGO_CITA_ACTIVO=false`; `TrabajoSinSolapamiento` en el proceso; apagado
ordenado; **sin latido** de Better Stack; `ejecutarEvaluacion()` público para pruebas.

En **una transacción** (`RegistrarEvaluacionesService.ejecutar`):

1. `pg_try_advisory_xact_lock(hashtext('riesgo.evaluacion'))`; si otra réplica lo tiene, no lee ni escribe;
2. `LectorSenales.proximas`: citas vigentes de **todos los tenants** (barrido global, ADR-12 §6) con
   `ahora < inicio ≤ ahora + 7 días`, `inicio ASC`, hasta 2000;
3. `evaluarRiesgo` sobre cada una (las `null` se descartan);
4. `ultimosNiveles` (una consulta, `DISTINCT ON (cita_id)`) y una foto por cada cita **sin foto o con otro nivel**, con
   `version_parametros` y `evaluada_en = ahora` (reloj de la aplicación), en un solo `INSERT`;
5. los observadores (hoy ninguno) en la misma transacción.

Un error revierte todo y el próximo tick reintenta. La foto va hasta 15 minutos detrás de la pantalla, que calcula al
momento.

---

## Esquema de BD

| Migración | Qué hace | `down` |
|---|---|---|
| `1750000024000-CreateEvaluacionesRiesgo` | tabla `evaluaciones_riesgo` (`tenant_id`, `cita_id`, `nivel` `VARCHAR(10)` + CHECK `bajo`/`medio`/`alto`, `puntos` con CHECK −20..20, `motivos TEXT[]` de códigos, `version_parametros`, `evaluada_en TIMESTAMPTZ` sin DEFAULT), FK `RESTRICT` / `ON UPDATE CASCADE` a `tenants` y `citas`, índice `idx_evaluaciones_riesgo_cita (cita_id, evaluada_en DESC)` | **destructivo**: borra todas las fotos (nada de la operación depende de ellas) |

- **Solo inserción**: el puerto no tiene `UPDATE` ni `DELETE` (como `cambios_cita` y `aceptaciones_terminos`).
- `motivos` sin CHECK sobre los códigos, a propósito: US-07.04 agregará uno sin migración.
- Sin índice por `tenant_id` (nada consulta por organización todavía) y **sin plazo de conservación**
  ([DT-26](../Deudas/DT-26.md)). Las fechas declaran `timestamptz` también en el ORM ([DT-46](../Deudas/DT-46.md)).
- Con la de US-08 (`1750000023000`), son **25 migraciones**.

### El lector SQL

`sql-lector-senales.ts`: **una consulta por método**, sin N+1. `citas` y un `CROSS JOIN LATERAL` por tabla ajena, cada
uno filtrado también por `tenant_id = c.tenant_id`: `cambios_cita` (`max(ocurrido_en)` de `creada|reagendada` y el
conteo de `reagendada` del paciente), `recordatorios` (los de `inicio_cita = c.inicio`, como tres arreglos paralelos de
estado, motivo y entrega, ordenados por `programado_para, id`) y `enlaces_cita` (`max(primera_apertura_en)` entre
versiones). Columnas explícitas, enums con `::text`, sin bloqueos. `delProfesional` usa
`idx_cita_tenant_usuario_inicio`; **`proximas` no tiene un índice propio** ([DT-66](../Deudas/DT-66.md)).

---

## Configuración y logs

| Variable | Default | Para qué |
|---|---|---|
| `RIESGO_CITA_ACTIVO` | **`true`** en **todos** los entornos (también production y test) | el interruptor para **apagar** (P11). `false`: la ruta responde `activo: false` y la tarea no se programa. Opcional (regla de las variables nuevas desde el [incidente de la Fase 3](../Fases/fase-3-us04-respuesta-paciente.md#incidente-production-caído-9-minutos)); un valor inválido (no `true`/`false`/`1`/`0`) **detiene el arranque**. Se lee **al arrancar**: cambiarla exige redesplegar |

Está en `entorno.ts` (`l.booleano('RIESGO_CITA_ACTIVO', true)`), `entorno.spec.ts` y `.env.example` (comentada). Sin
dependencias nuevas.

| Evento | Nivel | Campos |
|---|---|---|
| `riesgo.evaluacion` | `log` (con `msg`) | `{ evaluadas, fotos, truncado }` |
| `riesgo.evaluacion.omitida` | `debug` | otra réplica tiene el candado |
| `riesgo.evaluacion.fallida` | `error` | `{ codigo }` (`name[:code]` del error, nunca el mensaje) |
| `riesgo.desactivado` | `warn` al arrancar (lo deja `RiesgoModule`) | con `RIESGO_CITA_ACTIVO=false` |
| `planificador.activo` / `planificador.inactivo` | `log` | `jobs: ['riesgo.evaluacion']` o el motivo |

**Solo conteos**: nunca ids de citas ni de pacientes, ni el nivel junto a un nombre.

---

## Seguridad y privacidad

| Qué | Cómo |
|---|---|
| No perfila a la persona | solo señales de la cita, que los términos 1.0 ya informan; sin `pacienteId` en las señales; los contadores de la ficha (US-08) no entran (ADR-14 E10). Lo vigilan `arquitectura.spec.ts` y `lectores-sql.spec.ts` |
| Respuesta | sin puntos, sin datos del paciente, sin tipo de consulta (probado en la e2e) |
| Vocabulario | "citas en riesgo", nunca "pacientes con riesgo", en código, logs y textos |
| Aislamiento | la ruta, por profesional del token; la foto es un barrido global que solo usa el `tenant_id` de cada cita ([DT-64](../Deudas/DT-64.md)) |
| Las fotos | códigos y números, sin plazo de conservación ([DT-26](../Deudas/DT-26.md)) |

---

## Tests y verificación

| Archivo | Tipo | Cubre |
|---|---|---|
| `riesgo/domain/evaluar-riesgo.spec.ts` | unit | los **casos dorados** del plan (tabla `it.each`, máximo 6 puntos); **bordes** de 14 días, 12 h y 3 h (exactos y ±1 ms), `ahora = inicio` → `null`, apertura anterior o posterior a la reserva, una reserva que cruza el cambio de hora de Chile; estados cerrados → `null`; umbrales 0/1/3/4; una regla extra inyectada (la Estrategia) |
| `riesgo/domain/parametros-riesgo.spec.ts`, `sugerencia.spec.ts` | unit | cada motivo de falla existe en `MotivoRecordatorio`; formato de `version`; la tabla de R6 |
| `riesgo/application/*.spec.ts` | unit | apagado sin leer; rango > 8 días o invertido → 400; orden; sin candado no lee ni escribe; foto solo si cambia el nivel; `truncado`; **no publica en el outbox**; los observadores reciben solo los cambios |
| `riesgo/presentation/*.spec.ts`, `riesgo.module.spec.ts`, `infrastructure/**/*.spec.ts` | unit | 400 sin zona, el cableado, el interruptor, el planificador (no registra con cualquiera de las dos banderas en `false`; cron y zona; apagado ordenado) |
| `src/lectores-sql.spec.ts` (nuevo), `src/arquitectura.spec.ts`, `shared/.../entorno.spec.ts` | unit | el inventario de los **cinco** lectores y las reglas de ADR-17, con los casos del detector; `riesgo` no importa `paciente`; `RIESGO_CITA_ACTIVO` ausente → `true`, `'false'` → `false`, `'x'` → error |
| `database/integration/migraciones-us0702.integration.spec.ts` | integración | la tabla, sus CHECK, FK e índice; `down` y subir otra vez |
| `riesgo/integration/lector-senales.integration.spec.ts` | integración | cada señal con datos reales (reagendamientos del paciente, del profesional y vacíos; recordatorios de la hora vigente y de la anterior; dos versiones del enlace; una cita sin cambio `creada` → `creado_en`); otro tenant no aparece; `proximas` barre todos los tenants y respeta el límite |
| `riesgo/integration/evaluaciones-riesgo.integration.spec.ts`, `registrar-evaluaciones.integration.spec.ts` | integración | el `INSERT` por lote; `ultimosNiveles` por `evaluada_en`; el candado excluye sin esperar y se suelta con la transacción; **dos ticks en paralelo → una sola foto por cita** |
| `test/riesgo-citas.e2e-spec.ts` (39, nuevo) | e2e con Postgres | niveles, motivos, sugerencia y orden; citas empezadas, cerradas o fuera del rango no aparecen; forma sin datos del paciente ni puntos; aislamiento por tenant y profesional; validación del rango; 401; `GET /api/citas/hoy` igual que antes; la foto coincide con la ruta y solo cambia lo que cambió; el log del tick sin ids; apagado (`activo: false` y el `warn`) |
| `test/planificador.e2e-spec.ts` (9), `test/citas-dashboard.e2e-spec.ts` (9) | e2e | `riesgo.evaluacion` no se registra con el planificador apagado; el dashboard no cambia |

**Resultado de los agentes (2026-12-02):** unitarios de `riesgo` 222, integración 47, e2e 57 en las suites de arriba y
106 de arquitectura, lectores SQL y entorno; cobertura de `riesgo` ~98 % de líneas. **Sin bugs de producción.**

**Corrida completa de la rama (2026-12-02, `aea5103`, junto con US-08):** `npm run lint` y `npm run build` limpios;
**3016** unitarios (158 suites), **400** de integración (22 suites) y **494** e2e (22 suites) en verde. Los e2e, con la
autorización del usuario.

**Frontend (`97f3f97`):** `npm run build` (vue-tsc + vite) limpio; no tiene suite de tests. Probado en el navegador con
respuestas simuladas; **falta probarlo contra el backend real y en staging**.

### Verificación manual pendiente

Ninguna hecha al 2026-12-02. Es la [verificación manual mínima del plan](../US/07.02-riesgo-cita.md#verificación-manual-mínima):

- **En staging:** (1) los Deploy Logs muestran la migración `1750000024000` y `planificador.activo` con
  `riesgo.evaluacion`; (2) una cita para dentro de 2 h sin confirmar aparece `medio` (`sin_confirmar`) en la pestaña,
  en el card y con su marca; confirmarla la pasa a *en orden*; (3) tras el siguiente tick, `evaluaciones_riesgo` tiene
  las fotos de esos dos niveles; (4) revisar el vocabulario en pantalla. Staging no ve `enlace_sin_abrir`: con
  `MENSAJERIA_ADAPTADOR=registro` ningún recordatorio llega a `entregado`.
- **En production**, después del release, solo lectura: el conteo de fotos por nivel y las 20 últimas (consultas en el
  plan); un tick `riesgo.evaluacion` en los Deploy Logs.

---

## Desviaciones del contrato

El contrato es el plan [US-07.02](../US/07.02-riesgo-cita.md). **Ninguna rediseña.**

| Contrato | Implementado |
|---|---|
| `json_agg` de los recordatorios de la hora vigente | **tres `array_agg` paralelos** (estado, motivo, entrega) con el mismo orden `programado_para, id`, dentro de un `CROSS JOIN LATERAL` por tabla; `node-postgres` entrega `timestamptz[]` como `Date[]` |
| `delProfesional` / `proximas` | además rechazan un periodo vacío o invertido (`RangeError`) y `delProfesional` devuelve `[]` con un id que no es UUID (nunca un error de la base) |
| `PARAMETROS_RIESGO` `as const` | una interfaz `ParametrosRiesgo` y el tipo `MotivoRecordatorioLeido` (`${MotivoRecordatorio}`): el compilador ya vigila los motivos de falla, además del spec |
| "aquí se publicaría `RiesgoCitaCambiado`" (un comentario) | la interfaz **`ObservadorCambioRiesgo`** y la lista de observadores en `RegistrarEvaluacionesService`, **vacía**; se llama en la misma transacción solo con las citas que cambiaron |
| `RangoRiesgoInvalidoError` | también para instantes inválidos; el orden desempata por `citaId` |
| `riesgo.desactivado` "al arrancar" | lo deja la fábrica de `RiesgoModule`; el planificador además deja `planificador.inactivo` con el planificador apagado |
| `riesgo.evaluacion.fallida` con `{ codigo }` | `codigoDeError` copiado por **tercera vez** (está en `cita` y `recordatorio`; `riesgo` no los importa) ([DT-65](../Deudas/DT-65.md)) |
| ayudas SQL | `riesgo/infrastructure/persistence/soporte-sql.ts` repite `esUuid` y `exigirTransaccion` del de `recordatorio` ([DT-65](../Deudas/DT-65.md)) |
| FK de `evaluaciones_riesgo` | con `ON UPDATE CASCADE`, la convención del proyecto |
| inventario de ADR-17 con **cuatro** lectores | **cinco**: se suma `cita/infrastructure/persistence/sql-lector-historial-paciente.ts` (US-08) con cero tablas ajenas, porque todo `sql-*.ts` va en el inventario ([nota en ADR-17](../Decisions/ADR-17.md#notas-de-implementación-2026-12-02)) |
| el test de ADR-17 recorre `src/modules/*/infrastructure/` | recorre también `src/shared/infrastructure/`, lee los literales con el parser de TypeScript (los comentarios no cuentan) y suma dos reglas: una tabla sin comillas tras `FROM`/`JOIN`/`UPDATE`/`INTO` falla (el detector solo ve identificadores citados) y el mapa de dueños tiene que coincidir con los `@Entity('<tabla>')` de cada módulo |
| el horario | comparte el segundo 30 de :00/:15/:30/:45 con la tasa de fallo de recordatorios: tareas cortas, de tablas distintas y con candados propios |
| — | helper nuevo `test/support/riesgo-activo-e2e.ts` |

Los textos del frontend son **los del plan** (§ Frontend), en `citia-frontend/src/entities/riesgo/model/presentacion.ts`;
los niveles se muestran *Riesgo alto*, *Riesgo medio* y *En orden*. Los códigos y sus textos viven a los dos lados
(el backend solo en comentarios) sin un contrato compartido: pendiente menor, junto con
[Q22](../PREGUNTAS-ABIERTAS.md#q22--textos-de-motivos-y-sugerencias-del-riesgo).

---

## Orden de despliegue

**Backend antes que frontend.** El frontend llama a `GET /api/riesgo/citas`; con un backend viejo recibiría 404 y la
pestaña y el card quedarían en error (la marca del voucher falla en silencio). Va en el mismo release que
[US-08](us08-ficha-paciente.md#orden-de-despliegue): un PR `feature/fase6-ficha-riesgo` → `develop` (staging), la
verificación manual en staging, y después el release `develop` → `main`, primero el backend y, con el backend verificado
en los Deploy Logs (migración, `planificador.activo` con `riesgo.evaluacion`, sin `riesgo.desactivado`), el frontend.
`RIESGO_CITA_ACTIVO` **no hace falta cargarla** en Railway: el default es prendido. Para apagar: `false` y redesplegar.

---

## Pendientes

| Qué | Nota |
|---|---|
| PR a `develop` y release | la rama no tiene PR al 2026-12-02 |
| Verificación manual | [arriba](#verificación-manual-pendiente), en staging y en production |
| [Q20](../PREGUNTAS-ABIERTAS.md#q20--aceptar-adr-17) | ADR-17 sigue **propuesto**: está implementado y su test en verde, falta que el usuario lo acepte |
| [Q22](../PREGUNTAS-ABIERTAS.md#q22--textos-de-motivos-y-sugerencias-del-riesgo) | textos de motivos y sugerencias (los del plan, provisionales) |
| [Q23](../PREGUNTAS-ABIERTAS.md#q23--marca-de-riesgo-en-la-agenda-y-en-el-historial) | marca también en `/agenda` y en el historial de la ficha |
| Calibración | el primer mes, con las fotos (ADR-14 §5.f): si `medio` sale en casi todas, se cambia un parámetro y su `version`, sin migración |
| Las decisiones (AA) R1 a R9 | quedan para que el usuario las revise (el código las sigue) |
| Códigos y textos a los dos lados | pendiente menor, sin deuda: un código nuevo exige tocar el frontend |

---

## Deudas técnicas asociadas

**Resuelve en código:** [DT-50](../Deudas/DT-50.md) (ADR-17 con `src/lectores-sql.spec.ts` en verde; cierre definitivo
con el release y la aceptación del ADR).

**Contrae / amplía (con el release):** [DT-64](../Deudas/DT-64.md) (aislamiento por clínica; la ruta filtra por
profesional del token).

**Detectó:** [DT-65](../Deudas/DT-65.md) (`codigoDeError` y `soporte-sql.ts` copiados) · [DT-66](../Deudas/DT-66.md)
(el barrido `proximas` y la ficha sin índice propio).

**Toca:** [DT-49](../Deudas/DT-49.md) (la apertura sin umbral; sigue abierta) · [DT-26](../Deudas/DT-26.md) (una tabla
más sin plazo) · [DT-46](../Deudas/DT-46.md) (las fechas nuevas declaran `timestamptz`) · [DT-31](../Deudas/DT-31.md)
(imports de enums puros entre `domain/`, permitidos por ADR-17 §3) · [DT-40](../Deudas/DT-40.md) (con `registro`,
`enlace_sin_abrir` no se ve en staging) · [DT-36](../Deudas/DT-36.md) (sin cambios: mostrar no gasta cuota).

Índice completo: [`../Deudas/README.md`](../Deudas/README.md).
