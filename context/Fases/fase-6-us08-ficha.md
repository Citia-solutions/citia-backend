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
| **Estado** | 🔶 **en diseño desde el 2026-12-02**: decisiones del usuario P6 a P10, contrato en el plan [US-08](../US/08-ficha-paciente.md), diseño en la [enmienda de ADR-14](../Decisions/ADR-14.md#enmienda-2026-12-02-riesgo-de-la-cita-sin-calificar-al-paciente) (E9, E10, E11). Sin implementar. Es la **entrega 1** de la rama `feature/fase6-ficha-riesgo`; la entrega 2 es US-07.02 · riesgo de la cita ([Fase 5](fase-5-us07-scoring.md)). *Antes (hasta el 2026-12-02): 🔶 solo `POST /api/pacientes` (Fase 0, sin consumidor) y `PATCH /api/pacientes/:id` (Fase 2).* |
| **Fechas** | decisiones y diseño: 2026-12-02. |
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

## Orden de lectura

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
| Plan | [US-08 · ficha del paciente](../US/08-ficha-paciente.md) | 🔶 en diseño (2026-12-02) |
| Feature | — | se crea al cerrar |
| Commits | rama `feature/fase6-ficha-riesgo` | sin filas en la [TRAZABILIDAD](../TRAZABILIDAD.md) todavía |

## Deudas

| Deuda | Relación |
|---|---|
| [DT-47](../Deudas/DT-47.md) | **se cierra** aquí (`clock_timestamp()`), con la prueba de su escenario en verde |
| [DT-48](../Deudas/DT-48.md) | **se cierra** aquí (corrección en 7 días) |
| [DT-64](../Deudas/DT-64.md) | **nueva, prevista**: el aislamiento es solo por clínica; el plan clínica y el plan profesional obligan a revisarlo |
| [DT-15](../Deudas/DT-15.md) | sigue abierta: a la ficha se entra desde el voucher; no hay lista ni búsqueda |
| [DT-30](../Deudas/DT-30.md) | la lista de citas sin cerrar es su punto 3 |
| [DT-29](../Deudas/DT-29.md) | `POST /api/pacientes` sigue sin consumidor propio |
| [DT-63](../Deudas/DT-63.md) | sigue abierta: la ficha no muestra la aceptación de los términos |

## Preguntas abiertas relacionadas

- [Q6](../PREGUNTAS-ABIERTAS.md#q6--planificador-para-el-proceso-de-cierre-dev-a--prioridad-1), pregunta 2 — la lista de
  citas pasadas sin cerrar, que aquí se construye.

## Contraparte en el frontend

*Ver paciente* en el voucher, la página de la ficha, *Corregir* en el voucher con la fecha límite y la lista de citas sin
cerrar. Brief en el [plan § Frontend](../US/08-ficha-paciente.md#frontend-citia-frontend-en-vue).

## Depende de / desbloquea

- **Depende de:** Fase 1 y US-07.01.
- **Desbloquea:** la entrega 2, **US-07.02 · riesgo de la cita** ([Fase 5](fase-5-us07-scoring.md)), que lee el orden de
  la bitácora corregido aquí.
