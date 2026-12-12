# Feature: US-07.02 — Riesgo de la cita (RF-08; sin calificar al paciente)

> **Fase:** [Fase 5 — US-07](../Fases/fase-5-us07-scoring.md) (se construye con la [Fase 6](../Fases/fase-6-us08-ficha.md), como entrega 2) · **Feature:** este documento · **Plan:** [US-07.02](../US/07.02-riesgo-cita.md) · **Relacionado:** [ADR-14](../Decisions/ADR-14.md) (§5.b y [enmienda del 2026-12-02](../Decisions/ADR-14.md#enmienda-2026-12-02-riesgo-de-la-cita-sin-calificar-al-paciente), E1 y E4–E8, E11), [ADR-17](../Decisions/ADR-17.md), [ADR-12](../Decisions/ADR-12.md) §4–§6, [ADR-13](../Decisions/ADR-13.md) §4, [ADR-02](../Decisions/ADR-02.md), [ADR-07](../Decisions/ADR-07.md), [DT-50](../Deudas/DT-50.md), [DT-49](../Deudas/DT-49.md), [DT-26](../Deudas/DT-26.md), [DT-64](../Deudas/DT-64.md), [DT-65](../Deudas/DT-65.md), [DT-66](../Deudas/DT-66.md), [Q20](../PREGUNTAS-ABIERTAS.md#q20--aceptar-adr-17), [Q22](../PREGUNTAS-ABIERTAS.md#q22--textos-de-motivos-y-sugerencias-del-riesgo), [Q23](../PREGUNTAS-ABIERTAS.md#q23--marca-de-riesgo-en-la-agenda-y-en-el-historial), [feature de la ficha](us08-ficha-paciente.md) (entrega 1)

**Historia:** US-07.02, que el 2026-12-02 pasó a ser **riesgo de la cita**: solo señales de la cita, **no califica a la
persona** (decisiones del usuario P1 a P5, P6 y P11). La calificación del paciente es US-07.04 (espera los términos
v2.0) y las acciones, US-07.03 (🚧, fuera de alcance) · es la **entrega 2** de la rama `feature/fase6-ficha-riesgo`,
después de [US-08](us08-ficha-paciente.md), que corrigió el orden de la bitácora (DT-47)
**Estado:** ✅ **cerrada (2026-12-12)**, por decisión del usuario: las
[pruebas de etapas de ausencia](#pruebas-de-etapas-de-ausencia-en-production-2026-12-07) cubrieron las seis reglas y
[ADR-17](../Decisions/ADR-17.md) quedó aceptado ese día · **en producción desde el 2026-12-04** (backend citia-backend#28, `dddaba1`, mergeado a las 18:21:44 UTC;
frontend citia-frontend#25, `d1188d4`, a las 18:17:59 UTC: **el frontend salió primero**, al revés del orden previsto,
[incidente](#incidente-el-frontend-salió-primero)) · **prendida** (`RIESGO_CITA_ACTIVO` sin definir en Railway: default
`true`, P11) · **verificada en production** el 2026-12-04 con la cuenta de prueba
([abajo](#verificación-en-production-2026-12-04)); **staging no se probó** · *antes (2026-12-04 → 2026-12-12): «cierre
pendiente de las pruebas de etapas de ausencia»* · *antes (2026-12-02 →
2026-12-04): «🔶 implementada en `feature/fase6-ficha-riesgo`, sin release»; en `develop` (staging) desde el 2026-12-02
a las 23:31 de Chile (PR #27)*
**Pruebas (2026-12-02, corrida completa de la rama en `aea5103`, con US-08):** **3016** unitarios (158 suites),
**400** de integración (22 suites) y **494** e2e (22 suites) en verde contra Postgres local, con `npm run lint` y
`npm run build` limpios; los e2e, con la autorización del usuario ([abajo](#tests-y-verificación))
**Commits:** `b9c24e3` (diseño), `9daab20` (persistencia), `d461e2c` (reglas y ruta), `05669ac` (tarea, interruptor y
ADR-17 como test), `aea5103` (Definición de Terminado) · `1e2b982` (merge a `develop`, PR #27), `dddaba1` (release a
`main`, PR #28) · filas 161, 163, 165, 166, 168 y 171–173 de la [TRAZABILIDAD](../TRAZABILIDAD.md) · en el frontend:
`97f3f97` (fila 170), su merge `afdf1a7` (citia-frontend#24) y su release `d1188d4` (citia-frontend#25), con su
documentación en `citia-frontend/context/Features/riesgo-cita.md`
**ADRs:** [14](../Decisions/ADR-14.md) (pesos y umbrales de §5.b sin cambios; la enmienda fija las dos capas, el cálculo
al leer más la foto, los límites de tiempo, las Estrategias y el Observador, el módulo `riesgo` y el interruptor) ·
[17](../Decisions/ADR-17.md) (**aceptado** el 2026-12-12, [Q20](../PREGUNTAS-ABIERTAS.md#q20--aceptar-adr-17);
implementado: `src/lectores-sql.spec.ts` · *antes: «propuesto, implementado; falta que el usuario lo acepte»*) · usa [12](../Decisions/ADR-12.md) §5–§6 (planificador y barrido
global) · replica [02](../Decisions/ADR-02.md)

> El porqué está en la enmienda de ADR-14 y en ADR-17; el contrato completo (decisiones R1 a R9, SQL, DTO, casos
> dorados, orden por agente y Definición de Terminado), en el plan US-07.02. Este documento resume **lo que existe en
> el código** (en production desde el 2026-12-04; *antes: «de la rama»*) y, en
> [Desviaciones del contrato](#desviaciones-del-contrato), dónde se apartó de él.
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
respuestas simuladas, después contra el backend de la rama en local (2026-12-02) y en production (2026-12-04); **en
staging, no**. *(Antes, al 2026-12-02: «falta probarlo contra el backend real y en staging».)*

### Verificación manual

La [verificación manual mínima del plan](../US/07.02-riesgo-cita.md#verificación-manual-mínima) pedía staging y,
después del release, production. **Staging no se probó** antes del release, aunque estaba en el checklist de los PR de
release (citia-backend#28 y citia-frontend#25): la verificación se hizo en local y en production. *(Antes, al
2026-12-02, esta sección se llamaba «Verificación manual pendiente»: ninguna hecha.)*

#### Verificación en local (2026-12-02)

Backend y frontend de la rama contra `citia_dev`, todo bien: una cita **alta** (5 puntos), una **media** (2) y
**bajas**; la foto del tick de las **22:15:30** dejó **4 fotos**, coherentes con la pantalla. En la misma prueba, la
corrección de un cierre y la ficha de [US-08](us08-ficha-paciente.md#verificación-en-local-2026-12-02). Corrida completa
de tests: 3016 unitarios, 400 de integración y 494 e2e ([arriba](#tests-y-verificación)).

#### Verificación en production (2026-12-04)

En `app.citiahealth.cl`, con la **cuenta de prueba** `admin-clinica` (tenant `d10df7c3`), **no la del piloto**. Horas
de Chile.

| Qué | Lo que se hizo | Lo que se vio |
|---|---|---|
| Cita *Prueba Riesgo Medio* (2026-12-04, 17:00; correo `delivered@resend.dev`) | sin confirmar, a menos de 3 h | **medio** por `sin_confirmar`; el card dijo *"Hoy: 1 medio"* |
| Cita *Prueba Riesgo Alto* (2026-12-05, 16:00; correo `bounced@resend.dev`) | reagendada **2 veces** con *"¿Quién lo pidió?" = El paciente* | **medio** por `reagendada_por_paciente` (+1) |
| la misma, con el recordatorio de 24 h | salió el 2026-12-04 a las **16:00** por Resend; el webhook registró `rebotado` → el recordatorio quedó `fallido` y el correo, suprimido | **alto**, 4 puntos (`reagendada_por_paciente` + `recordatorio_no_entregado`), sugerencia *"Considera llamar o hacer sobrecupo"*. Los recordatorios de 1 h y de 30 min se **omitieron** por `correo_suprimido`, como corresponde |
| La foto (`riesgo.evaluacion`, logs de Railway) | tick de las **15:30:30**, el primero después del despliegue | *"2 citas evaluadas, 2 cambios de nivel"*: las dos citas, sin foto anterior (la tabla nació con la migración de ese despliegue) |
| | tick de las **16:00:30** | *"2 evaluadas, 1 cambio"*, `truncado: false`: la alta, de medio a alto después del rebote |
| Consola del navegador | toda la prueba | sin errores |

Las dos citas de prueba quedaron **Sin respuesta** (`ghosting`): la media, cerrada por el job G1; la alta, marcada a
mano el 2026-12-07. Las dos consultas de solo lectura del plan (fotos por nivel y las 20 últimas) **no constan**: la
foto se comprobó en los logs de los ticks. El barrido es global (todos los tenants, ADR-12 §6), así que los conteos
del log no son solo de la cuenta de prueba.

**Observaciones** (ninguna es un bug de Citia):

- El filtro de logs de Railway necesita **comillas** para buscar una frase (por ejemplo, el texto del `msg` de
  `riesgo.evaluacion`). Es del filtro de Railway, no de los logs de Citia.
- El formulario público limita a **5 solicitudes por hora por IP** (desde la Fase 3, [DT-18](../Deudas/DT-18.md)): ya
  conocido.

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

## Release (2026-12-04)

Mismo release que [US-08](us08-ficha-paciente.md#release-2026-12-04). **El orden previsto (backend antes que frontend)
no se cumplió.**

| # | Paso | Cómo se hizo |
|---|---|---|
| 1 | PR `feature/fase6-ficha-riesgo` → `develop` (staging) | ✅ backend citia-backend#27 (`1e2b982`), mergeado el 2026-12-03 a las 02:31:56 UTC (2026-12-02, 23:31 de Chile); frontend citia-frontend#24 (`afdf1a7`), a las 02:32:13 UTC |
| 2 | Verificación manual en staging | ⬜ **no se hizo**, aunque estaba en el checklist de #28 y #25 |
| 3 | Backend a production (Railway), **primero** | ⚠️ citia-backend#28 (`dddaba1`), mergeado el **2026-12-04 a las 18:21:44 UTC** (15:21 de Chile), **después** del frontend. El contenedor arrancó a las **18:23:15 UTC**: aplicó `1750000023000` (`ClockTimestampEnCambiosCita`) y `1750000024000` (`CreateEvaluacionesRiesgo`) (*"23 migrations already loaded … 2 new"*), registró `GET /api/riesgo/citas` y activó `PlanificadorRiesgo` (cada 15 min, segundo 30, `America/Santiago`, lote 2000). `RIESGO_CITA_ACTIVO` no se definió: prendido por defecto |
| 4 | Frontend a production (Netlify), con el backend verificado | ⚠️ citia-frontend#25 (`d1188d4`), mergeado el **2026-12-04 a las 18:17:59 UTC** (15:17 de Chile), **antes** que el backend; Netlify desplegó `app.citiahealth.cl` |
| 5 | Verificación en production | ✅ 2026-12-04, con la cuenta de prueba ([arriba](#verificación-en-production-2026-12-04)) |

### Incidente: el frontend salió primero

| Efecto | Causa | Resolución |
|---|---|---|
| Durante **~5 minutos** (de 18:17:59 a 18:23:15 UTC; 15:17 a 15:23 de Chile) el frontend nuevo llamó a rutas que el backend de production todavía no tenía: `GET /api/riesgo/citas` → **404** (la pestaña y el card, en error; la marca del voucher falla en silencio); `GET /api/citas/sin-cerrar` cayó en `GET /api/citas/:id` → **400** (`ParseUUIDPipe`, después de la autenticación); `GET /api/pacientes/:id` → **404** (*Ver paciente*). **La agenda y las citas existentes no se vieron afectadas** | el checklist de los PR de release decía backend antes que frontend y **se mergeó al revés** | se resolvió solo cuando arrancó el contenedor nuevo del backend; sin pérdida de datos y sin acción adicional |

La ventana es una **cota superior**: empieza cuando Netlify publicó el frontend, unos instantes después del merge, y esa
hora no consta. Es comparable al [corte de ~9 minutos de la Fase 3](../Fases/fase-3-us04-respuesta-paciente.md#incidente-production-caído-9-minutos),
con menos alcance: aquí solo fallaron las pantallas nuevas.

**Lecciones:**

1. **El orden del checklist se sigue al pie de la letra.** Backend primero; esperar a que el contenedor arranque y
   mirar los Deploy Logs (migraciones y rutas nuevas); recién entonces el frontend. La lección 4 de la Fase 3 (*"el
   orden backend → frontend protegió a los usuarios"*) se confirmó al revés.
2. **Staging antes del release.** No habría evitado el desorden, pero era parte del checklist y se saltó.
3. **No depender solo de la disciplina** (propuestas, sin decidir): un chequeo previo de rutas antes de mergear el
   release del frontend (pedir una ruta nueva al backend de production: un 401 en lugar de un 404 dice que ya está
   desplegado), o un *feature flag* en el frontend que oculte lo nuevo hasta que el backend lo tenga.
4. **Una ruta estática nueva bajo un prefijo con `:id` no da 404 en un backend viejo**: `/citas/sin-cerrar` respondió
   400 por `ParseUUIDPipe`. En los logs de un release desordenado, un 400 de UUID en una ruta nueva significa "backend
   viejo".

---

## Pruebas de etapas de ausencia en production (2026-12-07)

Una corrida de punta a punta por las etapas de una cita (solicitud, recordatorios, respuesta del paciente, riesgo,
cierre y corrección), hecha por el usuario el **2026-12-07** en production con la **cuenta de prueba** `admin-clinica`,
no la del piloto. Todos los pacientes llevan el sufijo **"(prueba F6)"**; abajo se nombran sin él. Los correos son alias
de Gmail del usuario, salvo el de Héctor (`bounced@resend.dev`). Horas de Chile.

**Método:**

- **20 solicitudes** por el formulario público (`POST /api/publico/admin-clinica/solicitudes`), en **4 lotes de 5** por
  el límite de 5 por hora por IP ([DT-18](../Deudas/DT-18.md)): el primero hacia las 15:3x (la hora exacta no se
  anotó), y después a las 16:33, 17:34 y 18:35. Todas respondieron **202**. Dos (P02 y P03) se descartaron porque
  llegaron con los tildes rotos: fue un problema del script, no de Citia (Git Bash dañó el UTF-8). Se corrigió
  enviando el JSON desde un archivo con `--data-binary`.
- **2 citas creadas a mano** desde el modal *Nueva cita* (Bruno y Carla).
- Para simular al paciente, el usuario abrió el enlace de su recordatorio desde Gmail.

### Resultados

| Paciente | Cita | Lo que se hizo | Lo que se vio |
|---|---|---|---|
| **Ana Torres** | lun 7, 17:00 | nada: no abrió ningún correo | **medio** a las 16:02 (*"Faltan 3 horas o menos y sigue sin confirmar"*); después de la hora quedó en la card *Citas pasadas sin cerrar* (9 citas). Job G1 de las 00:40 (mar 8): la cita quedó **Sin respuesta** (revisado a las 00:42) y salió de la card, que bajó a 8 citas |
| **Bruno Díaz** (manual) | lun 7, 18:00 | confirmó desde el enlace del recordatorio de 1 h (17:00); después, marcado *Asistió* | **medio** a las 16:02; después, *Confirmada*. Recordatorios: el de 24 h **omitido** (*"la cita se agendó cuando este momento ya había pasado"*), y los de 1 h y 30 min **entregados**. Su enlace mostró el aviso de los términos (US-11), por ser una cita creada a mano; confirmó sin aceptarlos, y la página lo permite |
| **Carla Muñoz** (manual) | lun 7, 19:00 | confirmó (18:00) → *No asistió* → *Corregir cierre* a *Asistió* con motivo (*"Llegó 20 min tarde…"*) | **medio** a las 16:02; después, *Confirmada*. Plazo mostrado: *"hasta el lunes, 14 de diciembre a las 19:01"* (7 días desde el primer cierre). Ficha: 1 cita, *Asistió*, *No confirmó ni llegó* 0 |
| **Diego Rojas** | lun 7, 20:00 | canceló con motivo desde el recordatorio de 1 h (19:00), una hora antes | *Cancelada*; el enlace queda inservible |
| **Elena Soto** | mar 8, 16:00 | desde el recordatorio de 24 h (lun 7, 16:00) pidió otra hora (*"miércoles o jueves después de las 17:00"*); el usuario aceptó en la bandeja | llegó a la bandeja como *Pide otra hora*; aceptada → la cita pasó al **mié 9, 17:00**, `pendiente`. Con **un** cambio pedido por el paciente, *Sin señales* (la regla pide 2 o más) |
| **Felipe Vera** | mar 8, 17:00 | confirmó desde el recordatorio de 24 h; el 2026-12-11 se marcó *Asistió* | *Confirmada* · *En orden*. G1 no la tocó (estaba confirmada) y quedó en la card *Citas pasadas sin cerrar* hasta el cierre a mano |
| **Gabriela Pino** | mar 8, 18:00 | canceló desde el recordatorio de 24 h, con motivo (*"Me surgió un viaje"*) | *Cancelada*, con tiempo |
| **Héctor Lagos** | mar 8, 19:00; correo `bounced@resend.dev`, suprimido desde la prueba del 2026-12-04 | reagendada 2 veces con *"¿Quién lo pidió?" = El paciente* (19:00 → 21:00 → 19:00) | el recordatorio de 24 h (lun 7, 19:00) quedó **omitido**: *"No se escribe a este correo porque antes rebotó o el paciente lo marcó como spam"*; el voucher muestra *"Hubo un problema con el correo del paciente"* y *Revisar correo*. **Alto**, calculado a las 19:02: *"La hora se cambió 2 o más veces a pedido del paciente · El recordatorio no llegó"*, sugerencia *"Considera llamar o hacer sobrecupo"*. Los recordatorios de 1 h y 30 min también quedaron **omitidos**, así que G1 **no la cerró** (ningún recordatorio entregado: condición 2 de G1) y quedó `pendiente` en la card; el 2026-12-11 se marcó *No asistió* → *Sin respuesta* |
| **Isabel Fuentes** | mar 8, 20:00 | nada: el enlace queda sin abrir a propósito | *en orden* el día 7. El tick del **mar 8 a las 08:00** registró **1 cambio de nivel**: justo 12 h después de la entrega de su recordatorio de 24 h (lun 7, 20:00), cuando suma `enlace_sin_abrir` → **medio**. A las 17:00 sumó `sin_confirmar` (2 puntos, sigue medio): ese día no hubo más cambios. Evidencia **indirecta**: el log no nombra la cita, pero es la única con un recordatorio entregado a esa hora. G1 la cerró como **Sin respuesta** el mié 9 a las 00:40 (`cerradas: 1`) |
| **Javier Molina** · **Olga Campos** | 22-dic, 10:00 · 28-dic, 10:00 | reservadas con más de 14 días de anticipación | fuera de la ventana de 7 días de la pestaña. El **2026-12-12** se consultó `GET /api/riesgo/citas` con el rango del 21 al 29-dic (el endpoint acepta cualquier rango futuro de hasta 8 días): las dos, **medio**, motivo `reserva_lejana`, sugerencia `pedir_confirmacion` |
| **Karen**, **Pablo**, **Luis**, **Rosa**, **Sergio**, **Marta**, **Tamara** | 9-dic 10:00 y 11:00 · 10-dic 11:00 y 12:00 · 11-dic 10:00 y 12:00 · 12-dic 10:00 | aceptadas en la bandeja, sin más | *Sin señales* · *En orden*. Al 2026-12-11, G1 cerró como *Sin respuesta* las ya pasadas (Karen, Pablo, Luis, Rosa; también Elena, del mié 9); Sergio y Marta (hoy) y Tamara siguen `pendiente` |
| **Nicolás Silva** | — | solicitud rechazada en la bandeja | *Rechazada* |
| **Ulises Castro** | — | solicitud sin responder | sigue en *Recibidas* |

**La pestaña *Riesgo de ausencia*** (próximos 7 días) a las 19:02: **1 alto** (Héctor) y **10 en orden**.

**Qué señal cubrió cada caso:**

| Regla (motivo) | Caso | Resultado |
|---|---|---|
| `sin_confirmar` | Ana, Bruno, Carla | ✅ medio a menos de 3 h |
| `confirmada` | Felipe (Bruno y Carla también confirmaron, ya cerca de su hora) | ✅ *Confirmada* · *En orden* |
| `reagendada_por_paciente` | Héctor (2 cambios) · Elena (1, no suma) | ✅ |
| `recordatorio_no_entregado` | Héctor (omitido por `correo_suprimido`) | ✅ alto junto con la anterior (4 puntos) |
| `enlace_sin_abrir` | Isabel | ✅ medio el mar 8 a las 08:00 (por el log del tick, indirecto) |
| `reserva_lejana` | Javier, Olga | ✅ medio (2026-12-12, por la API con un rango futuro) |

En la misma corrida también se probaron la corrección de un cierre y la ficha de [US-08](us08-ficha-paciente.md)
(Carla), cancelar tarde (Diego) y a tiempo (Gabriela), pedir otra hora (Elena) y la bandeja (aceptar, rechazar y dejar
sin responder).

### Lo que queda por ver

- ~~El **job G1** de las 00:40 sobre la cita de Ana~~ ✅ 2026-12-08 00:42: *Sin respuesta* (ver la tabla).
- ~~El **medio** de Isabel y el cierre de Héctor, Felipe e Isabel~~ ✅ revisado el 2026-12-11 con los logs de Railway
  y la agenda (ver la tabla).
- ~~`reserva_lejana` de Javier y Olga~~ ✅ 2026-12-12: medio, por la API (ver la tabla). **Todas las reglas quedaron
  probadas.**

### Observaciones (a evaluar, sin deuda abierta)

1. **El aviso de la bandeja está desactualizado.** La bandeja de solicitudes dice *"La página de solicitudes aún no
   limita cuántos envíos acepta"*, pero el backend limita a 5 por hora por IP desde la Fase 3. Es un texto del
   frontend, y probablemente el mismo pendiente F9 (`ENLACE_PUBLICO_LISTO`) de
   `citia-frontend/context/Features/perfil-cuenta.md`.
2. **El contador lateral no se refresca.** *"N por responder"* no se actualiza después de aceptar o rechazar una
   solicitud, hasta recargar la página.
3. **El detalle de la cita no siempre se refresca.** Después de marcar *Asistió* a Bruno, el detalle de la cita siguió
   mostrando *Confirmada* con los botones *Asistió* y *No asistió*, aunque la agenda ya decía *Asistió*. Con Carla
   (*No asistió*) el detalle sí se actualizó. Con Héctor (2026-12-11) mostró *Pendiente* un instante, con
   *"Actualizando…"*, y luego *Sin respuesta*: parece un estado transitorio mientras recarga, no un error fijo.
4. **No se avisa al paciente de una hora nueva.** Al aceptar un pedido de otra hora o al reagendar, el paciente no
   recibe un aviso aparte. La interfaz lo dice: es el comportamiento esperado, no una falla.

---

## Pendientes

| Qué | Nota |
|---|---|
| ~~PR a `develop` y release~~ | ✅ PR #27 a `develop` (2026-12-02) y release PR #28 a `main` (2026-12-04) ([arriba](#release-2026-12-04)) · *antes: «la rama no tiene PR al 2026-12-02»* |
| Verificación manual | ✅ en local (2026-12-02) y en production (2026-12-04) ([arriba](#verificación-manual)); **staging, no** |
| Pruebas de etapas de ausencia | ✅ corridas en production el 2026-12-07 ([arriba](#pruebas-de-etapas-de-ausencia-en-production-2026-12-07)); G1 sobre Ana, el medio de Isabel y los cierres, revisados el 2026-12-08 y el 2026-12-11. `reserva_lejana` (Javier y Olga), el 2026-12-12. ✅ **Todas las reglas probadas** |
| ~~[Q20](../PREGUNTAS-ABIERTAS.md#q20--aceptar-adr-17)~~ | ✅ respondida el 2026-12-12: ADR-17 **aceptado**; con eso el usuario **cerró la US** · *antes: «ADR-17 sigue propuesto: está implementado y su test en verde, falta que el usuario lo acepte»* |
| [Q22](../PREGUNTAS-ABIERTAS.md#q22--textos-de-motivos-y-sugerencias-del-riesgo) | textos de motivos y sugerencias (los del plan, provisionales) |
| [Q23](../PREGUNTAS-ABIERTAS.md#q23--marca-de-riesgo-en-la-agenda-y-en-el-historial) | marca también en `/agenda` y en el historial de la ficha |
| Calibración | el primer mes, con las fotos (ADR-14 §5.f), desde el release del 2026-12-04: si `medio` sale en casi todas, se cambia un parámetro y su `version`, sin migración |
| Las decisiones (AA) R1 a R9 | quedan para que el usuario las revise (el código las sigue) |
| Códigos y textos a los dos lados | pendiente menor, sin deuda: un código nuevo exige tocar el frontend |

---

## Deudas técnicas asociadas

**Cierra:** [DT-50](../Deudas/DT-50.md) (ADR-17 con `src/lectores-sql.spec.ts` en verde; cierre definitivo
con el release y la aceptación del ADR). *(2026-12-07: resuelta en código y en producción desde el 2026-12-04; el
cierre definitivo espera que el usuario acepte ADR-17, [Q20](../PREGUNTAS-ABIERTAS.md#q20--aceptar-adr-17).)*
*(2026-12-12: ✅ **cerrada**: ADR-17 aceptado. Antes, el rótulo decía «Resuelve en código».)*

**Contrae / amplía (con el release):** [DT-64](../Deudas/DT-64.md) (aislamiento por clínica; la ruta filtra por
profesional del token). *(2026-12-07: **abierta**, contraída con el release del 2026-12-04.)*

**Detectó:** [DT-65](../Deudas/DT-65.md) (`codigoDeError` y `soporte-sql.ts` copiados) · [DT-66](../Deudas/DT-66.md)
(el barrido `proximas` y la ficha sin índice propio).

**Toca:** [DT-49](../Deudas/DT-49.md) (la apertura sin umbral; sigue abierta) · [DT-26](../Deudas/DT-26.md) (una tabla
más sin plazo) · [DT-46](../Deudas/DT-46.md) (las fechas nuevas declaran `timestamptz`) · [DT-31](../Deudas/DT-31.md)
(imports de enums puros entre `domain/`, permitidos por ADR-17 §3) · [DT-40](../Deudas/DT-40.md) (con `registro`,
`enlace_sin_abrir` no se ve en staging) · [DT-36](../Deudas/DT-36.md) (sin cambios: mostrar no gasta cuota).

Índice completo: [`../Deudas/README.md`](../Deudas/README.md).
