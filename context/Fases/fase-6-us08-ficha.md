# Fase 6 — US-08: Ficha del paciente (monitoreo y seguimiento, RF-01; reducida)

> **Fase del roadmap** (construcción). Índice: [Fases](README.md) · Estado y desglose de tareas en el
> [ROADMAP § Fase 6](../ROADMAP.md#fase-6--us-08-monitoreo-y-seguimiento-del-paciente).
>
> *Antes (hasta el 2026-12-02):* compartía guía con US-09 en `fases-6-us09-sin-diseno.md` (hoy
> [`us09-sin-definir.md`](us09-sin-definir.md)), porque no tenía diseño.

| | |
|---|---|
| **Objetivo** | Que el profesional vea la **ficha de un paciente** desde su cita —contacto, dos contadores de los últimos 12 meses e historial de citas— y que el registro de asistencia sea confiable: corregir un cierre equivocado y ver las citas pasadas sin cerrar (RF-01). |
| **Entregable** | **Reducido** por decisión del usuario (2026-12-02, P7): ficha **sin notas y sin lista de pacientes**. *Antes: "el profesional gestiona y sigue a sus pacientes con notas e historial" (ROADMAP).* |
| **Estado (2026-12-12)** | ✅ **cerrada (2026-12-12)**, por decisión del usuario, junto con US-07.02: las [pruebas de etapas](../Features/us0702-riesgo-cita.md#pruebas-de-etapas-de-ausencia-en-production-2026-12-07) (2026-12-07 → 2026-12-12) probaron también la corrección de un cierre y la ficha, y [ADR-17](../Decisions/ADR-17.md) quedó aceptado. **En producción desde el 2026-12-04** (backend citia-backend#28, `dddaba1`; frontend citia-frontend#25, `d1188d4`), con un [incidente de orden](#release-a-producción-2026-12-04) de ~5 minutos: el frontend salió primero. **Verificada en production** el 2026-12-04 con la cuenta de prueba; staging no se probó. *Antes (2026-12-04 → 2026-12-12): «**Cierre pendiente** de las pruebas de etapas del 2026-12-07 (con US-07.02)».* DT-47 y DT-48, **cerradas** con el release; DT-64, **abierta**. Feature [us08-ficha-paciente](../Features/us08-ficha-paciente.md). *Antes (2026-12-02 → 2026-12-04): 🔶 implementada en `feature/fase6-ficha-riesgo`, sin release*: unitarios, integración y e2e en verde (corrida completa de la rama: 3016, 400 y 494); frontend `b6bf759`; faltaban el PR a `develop`, la verificación manual en staging y production y el release. *Antes (2026-12-02, en la mañana): 🔶 en diseño*: decisiones del usuario P6 a P10, contrato en el plan [US-08](../US/08-ficha-paciente.md), diseño en la [enmienda de ADR-14](../Decisions/ADR-14.md#enmienda-2026-12-02-riesgo-de-la-cita-sin-calificar-al-paciente) (E9, E10, E11). Es la **entrega 1** de la rama `feature/fase6-ficha-riesgo`; la entrega 2 es US-07.02 · riesgo de la cita ([Fase 5](fase-5-us07-scoring.md)). *Antes (hasta el 2026-12-02): 🔶 solo `POST /api/pacientes` (Fase 0, sin consumidor) y `PATCH /api/pacientes/:id` (Fase 2).* |
| **Fechas** | decisiones y diseño: 2026-12-02 · implementación y tests en la rama: 2026-12-02 (16:45 → 21:19) · merge a `develop`: 2026-12-02, 23:31 de Chile (PR #27) · **release a producción: 2026-12-04** (18:21 UTC el backend; el frontend, a las 18:17 UTC) · verificación en production: 2026-12-04 · pruebas de etapas: 2026-12-07 → 2026-12-12 · **cierre: 2026-12-12**. |
| **Historia** | US-08, con plan propio en [US/08-ficha-paciente.md](../US/08-ficha-paciente.md). Trae piezas que eran de US-07.02 (la corrección de un cierre y la lista de citas sin cerrar) y la corrección de [DT-47](../Deudas/DT-47.md). |
| **Rama** | `feature/fase6-ficha-riesgo` (backend), desde `develop`. |
| **Depende de** | [Fase 1](fase-1-us02-gestion-citas.md) (citas y bitácora) y **US-07.01** ([Fase 5](fase-5-us07-scoring.md): `pedido_por`, cierre `ghosting`). **Ya no** depende de US-07.02: la ficha no muestra calificación. *Antes: "Fase 1 y Fase 5 (US-07)".* |

---

## Qué se construye (entrega 1)

| Pieza | Ruta o cambio | Decisión |
|---|---|---|
| Orden fiable de la bitácora | `DEFAULT clock_timestamp()` en `cambios_cita.ocurrido_en` (migración `1750000023000` + ORM; sin reparar filas viejas) | P10 · [DT-47](../Deudas/DT-47.md) |
| Corrección de un cierre en 7 días | `PATCH /api/citas/:id/corregir-cierre`; `corregirCierre` y `corregibleHasta` en el voucher | P10 · [ADR-14 §9 y E9](../Decisions/ADR-14.md#e9-corrección-de-un-cierre-y-citas-sin-cerrar-pasan-a-us-08-y-se-cierran-las-a-precisar-p10-decisión-9) · [DT-48](../Deudas/DT-48.md) |
| Citas pasadas sin cerrar | `GET /api/citas/sin-cerrar` (del profesional del token, `inicio` desc, tope 100) | P10 · Q6 pregunta 2 · [DT-30](../Deudas/DT-30.md) punto 3 |
| Historial de la cita sin ids internos | `GET /api/citas/:id/historial` → `CambioCitaDto` (sin `tenantId` ni `actorId`) | P10 |
| Ficha del paciente | `GET /api/pacientes/:id` (contacto + dos contadores) y `GET /api/pacientes/:id/citas?pagina` | P7, P8, P9 |

**Fuera:** notas, lista y búsqueda de pacientes ([DT-15](../Deudas/DT-15.md) sigue abierta), %, "tarde" y etiquetas
(eso es la calificación, US-07.04).

---

## Release a producción (2026-12-04)

Las dos entregas de la rama salieron juntas. Detalle en [us08 § Release](../Features/us08-ficha-paciente.md#release-2026-12-04)
y en [us0702 § Release](../Features/us0702-riesgo-cita.md#release-2026-12-04).

| Paso | Backend | Frontend |
|---|---|---|
| A `develop` (staging) | PR #27, `1e2b982`, 2026-12-03 02:31:56 UTC (2026-12-02, 23:31 de Chile) | citia-frontend#24, `afdf1a7`, 02:32:13 UTC |
| Staging | ⬜ no se probó (estaba en el checklist) | ⬜ ídem |
| A `main` (production) | PR #28, `dddaba1`, **2026-12-04 18:21:44 UTC**; el contenedor arrancó a las 18:23:15 y aplicó `1750000023000` y `1750000024000` | citia-frontend#25, `d1188d4`, **18:17:59 UTC**: **antes que el backend** |
| Verificación en production | ✅ 2026-12-04, cuenta de prueba `admin-clinica` (no la del piloto): corrección de un cierre, ficha y riesgo medio y alto | ✅ consola sin errores |

**Incidente de orden (~5 minutos, 18:17:59 → 18:23:15 UTC):** el frontend nuevo llamó rutas que el backend viejo no
tenía (`GET /api/riesgo/citas` y `GET /api/pacientes/:id` → 404; `GET /api/citas/sin-cerrar` → 400 por
`ParseUUIDPipe`); la agenda y las citas existentes, sin impacto. Comparable al
[corte de ~9 minutos de la Fase 3](fase-3-us04-respuesta-paciente.md#incidente-production-caído-9-minutos). Lecciones
en [us0702 § Incidente](../Features/us0702-riesgo-cita.md#incidente-el-frontend-salió-primero): seguir el orden del
checklist, probar staging y considerar un chequeo previo de rutas o un *feature flag* en el frontend.

---

## Orden de lectura

0. **[Feature us08-ficha-paciente](../Features/us08-ficha-paciente.md)** — lo que existe en el código de la rama, sus
   desviaciones del contrato, las pruebas y el orden de despliegue.
1. **[Plan US-08](../US/08-ficha-paciente.md)** — el contrato: decisiones, esquema, rutas, DTO, orden por agente,
   Definición de Terminado y verificación manual.
2. **[ADR-14, enmienda del 2026-12-02](../Decisions/ADR-14.md#enmienda-2026-12-02-riesgo-de-la-cita-sin-calificar-al-paciente)**
   — E9 (corrección y lista: las "a precisar" cerradas), E10 (la ficha no es la calificación), E11 (aislamiento).
3. **[ADR-14 §9](../Decisions/ADR-14.md#9-cambio-en-la-máquina-de-estados-extiende-adr-04)** — la corrección de un
   cierre, aprobada el 2026-10-30, y la nota en [ADR-04](../Decisions/ADR-04.md) §2.
4. **[DT-47](../Deudas/DT-47.md)** y **[DT-48](../Deudas/DT-48.md)** — las dos deudas que esta fase cierra.
5. **[DT-64](../Deudas/DT-64.md)** — la deuda que contrae: aislamiento solo por clínica.

---

## Decisiones

| Documento | Qué aporta | Estado |
|---|---|---|
| [ADR-14](../Decisions/ADR-14.md) (enmienda E9–E11) | corrección de un cierre, lista de citas sin cerrar, la ficha sin calificación, aislamiento | enmienda del 2026-12-02 (decisiones del usuario P6–P10; las "a precisar", del `architecture-agent`) |
| [ADR-04](../Decisions/ADR-04.md) §2 | "de un terminal no se sale", con la excepción de la corrección | Aceptado, con nota (2026-10-30) |
| [ADR-09](../Decisions/ADR-09.md) §3 y §6 | el paciente por RUT dentro del tenant; la bitácora | Aceptado |

## Features, planes y commits

| Tipo | Documento | Estado |
|---|---|---|
| Plan | [US-08 · ficha del paciente](../US/08-ficha-paciente.md) | ✅ **cerrada (2026-12-12)** · *antes: ✅ Definición de Terminado en la rama (2026-12-02); 🔶 en diseño* |
| Feature | [us08-ficha-paciente](../Features/us08-ficha-paciente.md) | ✅ cerrada (2026-12-12) · en producción desde el 2026-12-04, verificada en production · *antes (2026-12-04 → 2026-12-12): en producción, verificada; antes: 🔶 implementada, sin release (2026-12-02); se crea al cerrar* |
| Commits | rama `feature/fase6-ficha-riesgo`: `b9c24e3` (diseño), `a2bc366`, `6efc28d`, `cba39c0`; frontend `b6bf759` · el docs `f6592c4`, el merge `1e2b982` (PR #27) y el release `dddaba1` (PR #28) · frontend: merge `afdf1a7` (#24) y release `d1188d4` (#25) | filas 161, 162, 164, 167 y 169 de la [TRAZABILIDAD](../TRAZABILIDAD.md); 171–173 (docs, merge y release, compartidas con la Fase 5) y 174–175 (docs del release) · *antes: sin filas* |

## Deudas

| Deuda | Relación |
|---|---|
| [DT-47](../Deudas/DT-47.md) | 🟢 **resuelta en código** en la rama (`clock_timestamp()`, su escenario en verde con caso de control); ✅ **cerrada** con el release del 2026-12-04 (`dddaba1`) · *antes: «se cierra con el release»* |
| [DT-48](../Deudas/DT-48.md) | 🟢 **resuelta en código** en la rama (corrección en 7 días); ✅ **cerrada** con el release del 2026-12-04 (`dddaba1`), probada en production ese día · *antes: «se cierra con el release»* |
| [DT-66](../Deudas/DT-66.md) | **nueva** (detectada al implementar): la ficha lee `citas` por paciente sin un índice propio ([Q24](../PREGUNTAS-ABIERTAS.md#q24--índice-de-citas-por-paciente)) |
| [DT-64](../Deudas/DT-64.md) | **abierta** desde el release del 2026-12-04 (*antes: nueva, prevista*): el aislamiento es solo por clínica; el plan clínica y el plan profesional obligan a revisarlo |
| [DT-15](../Deudas/DT-15.md) | sigue abierta: a la ficha se entra desde el voucher; no hay lista ni búsqueda |
| [DT-30](../Deudas/DT-30.md) | la lista de citas sin cerrar es su punto 3 |
| [DT-29](../Deudas/DT-29.md) | `POST /api/pacientes` sigue sin consumidor propio |
| [DT-63](../Deudas/DT-63.md) | sigue abierta: la ficha no muestra la aceptación de los términos |

## Preguntas abiertas relacionadas

- [Q6](../PREGUNTAS-ABIERTAS.md#q6--planificador-para-el-proceso-de-cierre-dev-a--prioridad-1), pregunta 2 — la lista de
  citas pasadas sin cerrar, que aquí se construye.
- [Q21](../PREGUNTAS-ABIERTAS.md#q21--editar-el-contacto-desde-la-ficha) — editar el contacto desde la ficha (hoy, desde
  el voucher) · [Q24](../PREGUNTAS-ABIERTAS.md#q24--índice-de-citas-por-paciente) — el índice de citas por paciente
  (2026-12-02, tras implementar).

## Contraparte en el frontend

*Ver paciente* en el voucher, la página de la ficha, *Corregir* en el voucher con la fecha límite y la lista de citas sin
cerrar. Brief en el [plan § Frontend](../US/08-ficha-paciente.md#frontend-citia-frontend-en-vue).

**Implementado (2026-12-02):** citia-frontend `b6bf759`, en su rama `feature/fase6-ficha-riesgo`; su documentación, en
`citia-frontend/context/Features/ficha-paciente.md`. La card *Citas pasadas sin cerrar* va en el Resumen y solo aparece
si hay alguna; el contacto se sigue editando desde el voucher ([Q21](../PREGUNTAS-ABIERTAS.md#q21--editar-el-contacto-desde-la-ficha)).
Probado solo con `npm run build` y en el navegador con respuestas simuladas. **Se despliega después del backend**
([feature § Orden de despliegue](../Features/us08-ficha-paciente.md#orden-de-despliegue)).

**En producción desde el 2026-12-04** (citia-frontend#24 a `develop`, #25 a `main`, `d1188d4`), probado contra el
backend en local (2026-12-02) y en production (2026-12-04). **Se mergeó antes que el backend** (3 min 45 s antes; la
ventana sin las rutas nuevas fue de ~5 min, hasta que arrancó el contenedor), al revés de lo previsto
([arriba](#release-a-producción-2026-12-04)).

## Depende de / desbloquea

- **Depende de:** Fase 1 y US-07.01.
- **Desbloquea:** la entrega 2, **US-07.02 · riesgo de la cita** ([Fase 5](fase-5-us07-scoring.md)), que lee el orden de
  la bitácora corregido aquí.
