# Fase 4 — US-05: Alertas al profesional (RF-05)

> **Fase del roadmap** (construcción). Índice: [Fases](README.md) · Estado y desglose de tareas en el
> [ROADMAP § Fase 4](../ROADMAP.md#fase-4--us-05-alertas-al-profesional).

| | |
|---|---|
| **Objetivo** | Que el profesional se entere, sin entrar a mirar la app, cuando un paciente confirma, cancela o pide otra hora, o llega una solicitud nueva. *(2026-12-27; antes: "que reciba en menos de 3 s una alerta cuando se reagenda, se cancela o llega una solicitud, y que pueda gestionarlas".)* |
| **Entregable** | Campana con historial, web push y correo de respaldo ([plan](../US/05-alertas-profesional.md)). |
| **Estado** | 🔶 **en curso (2026-12-27)**: [ADR-19](../Decisions/ADR-19.md) aceptado; entrega **1a (campana) en producción desde el 2026-12-27** (backend `6f20543`, [PR #34](https://github.com/Citia-solutions/citia-backend/pull/34); frontend `ae3a41b`, citia-frontend#30) y probada ahí por el usuario; entrega **2 (web push y sonido) construida, sin publicar**. Faltan 1b, 3a y 3b. Fuera del MVP. *(Antes: ⬜ nada propio, solo el outbox de la Fase 2.)* |
| **Fechas** | decisiones y diseño: 2026-12-27 |
| **Historia** | US-05 — [plan](../US/05-alertas-profesional.md), en cinco entregas (1a, 1b, 2, 3a y 3b). |
| **Commits** | ninguno propio. |

---

## Orden de lectura recomendado

0. **[ADR-19](../Decisions/ADR-19.md)** y el **[plan de US-05](../US/05-alertas-profesional.md)** — qué se decidió y en qué
   orden se construye. Lo que sigue es el contexto anterior.
1. **[ROADMAP § Fase 4](../ROADMAP.md#fase-4--us-05-alertas-al-profesional)** — las tareas de backend,
   frontend e integración.
2. **[ADR-09 §7](../Decisions/ADR-09.md)** — por qué los hechos se publican "aunque nadie escuche": es el
   enchufe de RF-05.
3. **[ADR-12](../Decisions/ADR-12.md)** — §4 (reglas de los suscriptores: las alertas serán uno más) y
   *Consecuencias*: la latencia de segundos del despachador **no** alcanza para los 3 s; la evolución
   anotada es `LISTEN/NOTIFY`.
4. **[DT-28](../Deudas/DT-28.md)** — *Lo que queda*: avisar al profesional de solicitudes sin atender.

---

## Lo que ya hay

- Los casos de uso de cita y bandeja publican `CitaCreada`, `CitaReagendada`, `CitaCancelada`,
  `SolicitudCitaAceptada`, … ([ADR-12, *Lo que hay hoy*](../Decisions/ADR-12.md)).
- Con la [Fase 2](fase-2-us03-recordatorios.md), esos hechos pasan por el outbox; las alertas se
  enchufan como otro suscriptor.

## Lo que faltaba decidir (resuelto el 2026-12-27)

- **Tiempo real:** ni WebSockets ni SSE. Consulta cada 30 s, y el push refresca la pantalla al llegar.
- **Latencia de menos de 3 s:** no se busca en esta fase. [DT-33](../Deudas/DT-33.md) sigue abierta.
- **Riesgo alto:** genera alerta, solo en la campana. Es la única parte de US-07.03 que se desbloquea.

---

## Decisiones

| ADR | Qué aporta a esta fase | Estado |
|---|---|---|
| [ADR-19](../Decisions/ADR-19.md) | el diseño de la fase | ✅ Aceptado (2026-12-27) |
| [ADR-09](../Decisions/ADR-09.md) §7 | los hechos ya se publican | Aceptado · implementado |
| [ADR-12](../Decisions/ADR-12.md) §4 | reglas de suscriptores; latencia y `LISTEN/NOTIFY` | Aceptado · implementado con la Fase 2, en producción (sin `LISTEN/NOTIFY`) |
| [ADR-10](../Decisions/ADR-10.md) | prevé la deuda "sin aviso en tiempo real al profesional" mientras RF-05 esté fuera: es [DT-43](../Deudas/DT-43.md), abierta desde el 2026-10-17 y se cierra en esta fase | ✅ Aceptado (2026-10-14) · en producción (2026-10-17) · *(antes figuraba como "Propuesto")* |

**Decisiones del frontend:** ninguna.

---

## Features, planes y commits

- **Plan:** [US-05](../US/05-alertas-profesional.md). Entrega 1a: filas 190 a 199 de la [TRAZABILIDAD](../TRAZABILIDAD.md); entrega 2: desde la 200.
- **Feature:** [us05-alertas](../Features/us05-alertas.md).

---

## Deudas

- [DT-28](../Deudas/DT-28.md) — el aviso al profesional de solicitudes sin atender es la pieza 1 de lo
  que queda.
- **Cierra** al implementarse: [DT-32](../Deudas/DT-32.md), [DT-43](../Deudas/DT-43.md) y [DT-59](../Deudas/DT-59.md).
  **Avanza** [DT-36](../Deudas/DT-36.md). **No cierra** [DT-33](../Deudas/DT-33.md), la latencia de segundos.

---

## Preguntas abiertas relacionadas

Ninguna fichada en [PREGUNTAS-ABIERTAS](../PREGUNTAS-ABIERTAS.md). Las decisiones **(AA)** del
[plan](../US/05-alertas-profesional.md#decisiones) quedaron aprobadas el 2026-12-27.

---

## Contraparte en el frontend

Página *Alertas*, service worker, manifest y la pestaña *Notificaciones* de Mi perfil. El detalle, en el
[plan](../US/05-alertas-profesional.md).

---

## Depende de / desbloquea

- **Depende de:** [Fase 1](fase-1-us02-gestion-citas.md) (disparadores de reagendar y cancelar),
  [Fase 2](fase-2-us03-recordatorios.md) (outbox) y [Fase 3](fase-3-us04-respuesta-paciente.md)
  (confirmar y cancelar del paciente; ✅ en producción desde el 2026-10-17, con los hechos ya publicados con
  actor).
- **Desbloquea:** nada declarado en el ROADMAP.
