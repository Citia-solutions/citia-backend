# Módulo: horario

Horario de atención del profesional (ADR-18): una semana habitual, con hasta 3 tramos por día, y semanas distintas a la
habitual. El paciente solo puede pedir horas dentro de él; al profesional se le avisa y se le permite.
**Quien no configuró nada sigue como antes** (07:00 a 22:00, sin avisos).

## Estructura

```
src/modules/horario/
├── domain/
│   ├── horario-atencion.ts              ← reglas de los tramos, horasOfrecidas, HorarioAtencion (dia, dejaFuera)
│   ├── horario-atencion.repository.ts   ← puerto de las dos tablas
│   ├── lector-citas-vigentes.ts         ← puerto de SOLO LECTURA sobre `citas` (ADR-17)
│   └── horario-invalido.error.ts        ← → 400
├── application/
│   ├── horario-atencion.service.ts      ← el profesional del token: habitual, semanas, días y `citasFuera`
│   ├── consulta-horario.service.ts      ← EXPORTADO: fueraDeHorario · habitual · horasPublicas · ofrece
│   └── rango-horario.ts                 ← fechasDelRango (tope de 124 días → RangoHorarioInvalidoError, 400)
├── infrastructure/persistence/          ← adaptadores TypeORM y SQL
├── presentation/                        ← HorarioController (JWT), HorarioPublicoController (anónimo), dto/
└── horario.module.ts
```

## Endpoints (prefijo global `/api`)

| Método | Ruta | Guard | Respuesta |
|---|---|---|---|
| GET | `/horario` | JWT | `{ configurado, dias: [{ dia: 1..7, tramos }] }` (1 = lunes) |
| PUT | `/horario` | JWT | cuerpo `{ dias }` con los 7 → lo mismo + `citasFuera` |
| GET | `/horario/semanas/:lunes` | JWT | `{ lunes, dias: [{ fecha, tramos, origen }] }` |
| PUT | `/horario/semanas/:lunes` | JWT | cuerpo `{ dias: [{ fecha, tramos }] }` → lo mismo + `citasFuera` |
| POST | `/horario/semanas/:lunes/copiar` | JWT | cuerpo `{ hasta }` → 200 `{ desde, hasta, citasFuera }` |
| GET | `/horario/dias?desde&hasta` | JWT | `{ dias: [{ fecha, tramos, horas, origen }] }` |
| GET | `/publico/:tenantSlug/horario?desde&hasta` | — (60/min por IP) | `{ dias: [{ fecha, horas }] }` |

Un tramo es `{ desde, hasta }` en `HH:mm`. Reglas incumplidas → 400 con el mensaje del dominio.

## Reglas del módulo

- **Qué rige un día:** la fecha con horario propio, si no el habitual, si no la jornada predeterminada (`origen`).
- **`PUT` de una semana** recibe solo los días con horario propio: los que no vienen vuelven al habitual; `[]` = toda la
  semana. Un día con `tramos: []` está cerrado. Sirven (también para el `GET`) las semanas que no han terminado y que
  empiezan a lo más 370 días después de hoy.
- **Copiar una semana** repite lo GUARDADO en las siguientes, hasta `hasta` inclusive (puede ser a mitad de semana; tope de
  124 días), y reemplaza las fechas propias de ese período. Un día que sigue el habitual no se copia como fecha propia.
- **Guardar nunca toca las citas.** `citasFuera` cuenta las vigentes futuras que no caben (en una semana, solo las de
  esa semana), leídas en la misma transacción, después de guardar.
- **La vía pública nunca responde 404:** una organización que no existe responde como una sin configurar.
- **Varios profesionales:** la vía pública ofrece la unión de las horas de quienes definieron ESE día. Se decide por día
  para que `horasPublicas` (un rango) y `ofrece` (un día) digan siempre lo mismo.
- **Dependencias:** lo importan `cita`, `solicitud` y `portal-paciente`. No importa ninguno de ellos (lee `citas` con
  SQL propio): si lo hiciera, habría un ciclo.
- Horas de reloj de pared en `APP_TZ`; las fechas pasan por `shared/domain/timezone.ts`.
