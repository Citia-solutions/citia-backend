# ADR-18: Horario de atención del profesional — semana habitual más fechas con horario propio

> **Fase:** — (transversal; historia [US-12](../Features/us12-horario-atencion.md)) · **Feature:** [us12](../Features/us12-horario-atencion.md) · **Relacionado:** [ADR-02](ADR-02.md), [ADR-07](ADR-07.md), [ADR-09](ADR-09.md) §2, [ADR-11](ADR-11.md), [ADR-17](ADR-17.md), [DT-67](../Deudas/DT-67.md), [Q9](../PREGUNTAS-ABIERTAS.md#q9--modelo-de-disponibilidad-no-construir--solo-evaluar)

**Fecha:** 2026-12-23
**Estado:** ✅ **Aceptado** por el usuario (2026-12-23: semanas, tramos, aviso al profesional y rama) ·
**implementado** (`9d827e2`, `7714635`, `de26120`), en producción desde el 2026-12-23 (`18c25a3`)
**Relación:** es el "ADR propio" que [ADR-09 §2](ADR-09.md) dejó pendiente para el modelo de disponibilidad, pero
**solo su primera mitad**: cuándo atiende el profesional. Descontar las horas ya ocupadas y reservar un hueco siguen
fuera ([Q9](../PREGUNTAS-ABIERTAS.md#q9--modelo-de-disponibilidad-no-construir--solo-evaluar)) · **aplica** el criterio
de [ADR-11](ADR-11.md) (avisar y permitir) · **suma** un lector al inventario de [ADR-17](ADR-17.md).

---

## Contexto

Las horas que se ofrecían eran una lista fija del frontend (07:00 a 21:00, todos los días) y el backend no validaba
ninguna. Pedido del usuario: definir el horario de atención por día (por ejemplo, de lunes a viernes de 11:00 a 17:00),
cambiar cada día por separado y que la semana siguiente pueda ser distinta.

Hay un piloto con pacientes reales: quien no configure nada tiene que seguir exactamente igual, y las citas ya
agendadas no se pueden mover.

## Opciones evaluadas

| Tema | Elegida | Descartada |
|---|---|---|
| **Semanas distintas** | **Semana habitual + fechas con horario propio.** Se define una vez y solo se tocan los días que cambian | Cada semana por separado: más trabajo semanal, y hay que decidir qué pasa si se olvida llenar una |
| **Tramos por día** | **Hasta 3**, para dejar libre una pausa | Uno solo: obliga a rehacer los datos cuando alguien pida la pausa |
| **Profesional fuera de su horario** | **Avisar y permitir** (urgencias, sobrecupos) | Bloquear: para una excepción habría que cambiar antes el horario · No avisar |
| **Guardado** | **JSONB con los tramos**, una fila por profesional y una por fecha: se leen y se reemplazan siempre enteros | Una fila por tramo: más filas y reemplazos parciales, sin ninguna consulta que filtre por tramo |

## Decisión

1. **Qué rige un día, en este orden:** lo guardado para esa **fecha** → la **semana habitual** → la **jornada
   predeterminada** (07:00 a 22:00). Un día guardado sin tramos significa "no atiende"; no tener fila significa "rige lo
   siguiente de la lista".
2. **El horario es del profesional**, no de la organización. La vía pública se dirige a la organización, así que ofrece
   la **unión** de los profesionales que definieron ese día. Hoy cada organización tiene un solo profesional.
3. **Son horas de reloj de la clínica** (`APP_TZ`, [ADR-07](ADR-07.md)), no instantes: `DATE` y `HH:mm`.
4. **Reglas de un tramo:** dentro de 07:00–22:00, a la hora en punto o a la media, de al menos 60 minutos y sin cruces.
   Dos tramos pegados se unen, para que una cita que cruza esa hora no quede "fuera" por cómo se escribió.
5. **Horas ofrecidas:** bloques de 1 hora completos dentro de cada tramo (11:00–17:00 → la última es 16:00).
6. **El paciente solo puede pedir una hora ofrecida**, y lo valida el backend (409). **El profesional recibe un aviso**
   (`avisos.fueraDeHorario`) al crear, reagendar o aceptar, y la cita se guarda igual. La cita tiene que caber entera en
   un tramo. Sin configurar nada, nunca hay aviso.
7. **Guardar no toca citas ni solicitudes.** La respuesta dice cuántas citas futuras vigentes quedan fuera
   (`citasFuera`), contadas en la misma transacción.
8. **Cambiar un mes es copiar una semana** (2026-12-24, pedido del usuario): se repite una semana guardada en las
   siguientes hasta una fecha. No hay un nivel "mes" en los datos: se escriben las mismas fechas con horario propio, así
   que el punto 1 no cambia. Un día que sigue el habitual lo sigue haciendo en las copias. Reemplaza lo que hubiera en ese
   período, y la pantalla dice antes cuántos días son.
9. **Módulo propio, `horario`.** `cita`, `solicitud` y `portal-paciente` lo importan. Él no importa a ninguno: para
   contar citas lee `citas` con un lector SQL declarado ([ADR-17](ADR-17.md)), y así no hay ciclo.

## Consecuencias

- **El horario pasa a ser público**: quien tenga el enlace de la organización lo puede ver. Es el objetivo de la función.
- **Un slug inexistente responde la jornada predeterminada**, nunca un 404: así no se pueden enumerar clientes. El 409 de
  la solicitud se decide antes de buscar la organización, por la misma razón.
- **No es una reserva.** Una hora ofrecida puede estar ya tomada: la solicitud sigue siendo una petición que el
  profesional acepta o rechaza.
- **"Pedir otra hora" sigue siendo texto libre** ([ADR-10](ADR-10.md)); la página solo muestra el horario como guía, y
  solo el habitual: no dice si una semana concreta es distinta.
- `fecha` y `hora` son opcionales en la solicitud pública para no romper una pestaña abierta con el frontend anterior.
  Mientras lo sean, la validación se puede saltar no enviándolas: [DT-67](../Deudas/DT-67.md).
- Con varios profesionales por organización, el paciente no sabe de quién es la hora. Habrá que revisarlo cuando exista
  el segundo usuario por organización.
