# Feature: US-12 — Horario de atención del profesional

> **Fase:** — (transversal) · **Feature:** este documento · **Plan:** no hubo plan aparte: el contrato está aquí · **Relacionado:** [ADR-18](../Decisions/ADR-18.md), [ADR-11](../Decisions/ADR-11.md), [ADR-17](../Decisions/ADR-17.md), [DT-67](../Deudas/DT-67.md)

**Historia:** US-12, pedida por el usuario el 2026-12-23
**Estado:** 🔶 implementada (backend y frontend), en `develop` desde el 2026-12-23, sin release
**Pruebas:** (2026-12-23, corrida completa de la rama) **3166** unitarios (168 suites) y **419** de integración
(23 suites) en verde contra Postgres local, con lint y build limpios. Probado en el navegador contra el backend local:
[lista](#verificación-en-local-2026-12-23). **Los e2e no se corrieron** (piden autorización del usuario): solo compilan.
Staging y production, sin probar
**Commits:** `9d827e2` (dominio y persistencia), `7714635` (API), `de26120` (citas, solicitudes y portal); en
citia-frontend, `1936486` (página) y `ea4d910` (flujos) · filas 177 a 181 de la [TRAZABILIDAD](../TRAZABILIDAD.md)
**ADRs:** [18](../Decisions/ADR-18.md) (el porqué) · aplica [07](../Decisions/ADR-07.md), [11](../Decisions/ADR-11.md) y
[17](../Decisions/ADR-17.md)

---

## Qué hace

> *Como profesional quiero definir en qué horas atiendo cada día, y que una semana pueda ser distinta de otra, para que
> mis pacientes solo pidan horas en las que atiendo.*

- El profesional define su **semana habitual** (hasta 3 tramos por día, o "no atiende") y **cambia los días que quiera de
  una semana concreta**.
- El formulario público solo ofrece las horas de ese horario, y el backend rechaza las demás.
- Al crear, reagendar o aceptar una cita fuera de su horario, el profesional recibe un **aviso** y la cita se guarda.
- Quien no configura nada sigue como antes: 07:00 a 22:00, todos los días y sin avisos.

## Endpoints

| Método y ruta | Acceso | Qué hace |
|---|---|---|
| `GET /api/horario` | JWT | `{configurado, dias: [{dia: 1..7, tramos: [{desde, hasta}]}]}`. Sin configurar: `false` y la jornada predeterminada |
| `PUT /api/horario` | JWT | `{dias}` con los 7 días → lo mismo más `citasFuera` |
| `GET /api/horario/semanas/:lunes` | JWT | `{lunes, dias: [{fecha, tramos, origen}]}`; `origen`: `predeterminado`, `habitual` o `fecha` |
| `PUT /api/horario/semanas/:lunes` | JWT | `{dias: [{fecha, tramos}]}`, **solo los días con horario propio**; los demás vuelven al habitual y `[]` devuelve toda la semana → lo mismo que el `GET` más `citasFuera` |
| `GET /api/horario/dias?desde&hasta` | JWT | `{dias: [{fecha, tramos, horas, origen}]}` |
| `GET /api/publico/:tenantSlug/horario?desde&hasta` | pública, 60/min por IP | `{dias: [{fecha, horas}]}`. Un slug inexistente responde la jornada predeterminada |

- Rango máximo de las consultas: 124 días. La semana editable va desde la que está en curso hasta la que empieza a lo más
  370 días después de hoy.
- El profesional sale siempre del token. `tramos: []` significa "no atiende".
- Reglas incumplidas → 400 con un mensaje legible (reglas en [ADR-18](../Decisions/ADR-18.md#decisión), punto 4).

### Cambios en endpoints que ya existían

| Endpoint | Cambio |
|---|---|
| Crear, reagendar y aceptar (`avisos`) | gana `fueraDeHorario: boolean` |
| `POST /api/publico/:tenantSlug/solicitudes` | gana `fecha` (`YYYY-MM-DD`) y `hora` (`HH:mm`), opcionales pero juntas ([DT-67](../Deudas/DT-67.md)). Si la hora no se ofrece → **409**. Con ellas, el backend arma `preferenciaHoraria` (*"jueves, 17 de septiembre a las 10:00"*): lo guardado es lo validado |
| `GET /api/publico/cita` | gana `horarioAtencion: [{dia, tramos}] \| null` (el habitual del profesional; `null` = sin configurar) |

## Esquema de BD

Migración `1750000025000-CreateHorariosAtencion`: dos tablas nuevas, sin tocar ninguna existente ni migrar datos.

- `horarios_atencion`: una fila por profesional; `semana` JSONB con 7 días, de lunes a domingo.
- `horarios_atencion_fechas`: una fila por profesional y `fecha` (`DATE`); `tramos` JSONB, vacío = no atiende.

Las dos tienen su clave única empezando por `tenant_id`, que sirve a todas las consultas. El `down` borra los horarios
guardados y no toca las citas.

## Dónde vive

`src/modules/horario/` (reglas locales en su `CLAUDE.md`). `HorarioAtencionService` configura;
`ConsultaHorarioService` responde a `cita`, `solicitud`, `portal-paciente` y la vía pública. El lector
`sql-lector-citas-vigentes.ts` cuenta las citas que quedan fuera.

## Orden del release

**Primero el backend.** Con el frontend nuevo y el backend anterior, la página *Horario* respondería 404 (el formulario
público seguiría ofreciendo las horas de siempre). Al revés no hay problema: el frontend anterior funciona con el backend
nuevo.

## Qué no hace

- No descuenta las horas ya ocupadas ni reserva: la solicitud sigue siendo una petición.
- No bloquea al profesional ni mueve, cancela o avisa citas ya agendadas que queden fuera: solo dice cuántas son.
- "Pedir otra hora" del paciente sigue siendo texto libre, con el horario habitual como guía.
- No maneja feriados: se marcan como un día sin atención en su semana.

## Verificación en local (2026-12-23)

Con una cuenta nueva, en escritorio y en móvil (375 px):

- Sin configurar: 07:00 a 21:00 todos los días, sin avisos; un slug inexistente responde lo mismo.
- Habitual de lunes a viernes de 11:00 a 17:00 con *Copiar a martes–viernes*; una cita ya agendada a las 20:00 se cuenta
  como fuera y no se mueve.
- Semana del 28 de diciembre distinta: lunes con dos tramos y miércoles sin atención. El formulario público ofrece esas
  horas, sin la pausa, y desactiva el miércoles y el fin de semana.
- El profesional cambia el horario con el formulario abierto: al enviar, 409, y el formulario vuelve al paso *Horario*
  con las horas nuevas.
- Aviso al aceptar, crear y reagendar; también cuando solo la duración se pasa del tramo (16:00 con 90 minutos). Las tres
  se guardan.
- *Volver al habitual*, un tramo inválido y la guía de *Pedir otra hora* en `/cita`.
- `npm run seed` limpia una cuenta demo con horario guardado.
