# Módulo: riesgo

Riesgo de la cita (US-07.02, RF-08; entrega 2 de la Fase 6). Diseño en [ADR-14](../../../context/Decisions/ADR-14.md)
§5.b y la [enmienda del 2026-12-02](../../../context/Decisions/ADR-14.md#enmienda-2026-12-02-riesgo-de-la-cita-sin-calificar-al-paciente)
(E1, E4–E8, E11) y en [ADR-17](../../../context/Decisions/ADR-17.md) (lectores SQL de tablas ajenas). Plan, contrato y
Definición de Terminado: `context/US/07.02-riesgo-cita.md` (**el plan manda**).

**Qué hace:** dice qué citas futuras (`pendiente` o `confirmada`) están en riesgo de perderse, con sus motivos y una
sugerencia **para el profesional**. **Solo muestra**: ninguna acción automática (US-07.03 está fuera de alcance). La
calificación del paciente (US-07.04) vale 0 para todos y no existe todavía.

## Estructura

```
src/modules/riesgo/
├── domain/                                  ← puro (ADR-02)
│   ├── senales-cita.ts                      ← SenalesCita, RecordatorioLeido (sin pacienteId: el riesgo no lo necesita)
│   ├── regla-riesgo.ts                      ← NIVELES_RIESGO, MOTIVOS_RIESGO (orden de las reglas), AporteRegla,
│   │                                           ReglaRiesgo (Estrategia), EvaluacionRiesgo, guards
│   ├── parametros-riesgo.ts                 ← PARAMETROS_RIESGO: pesos, umbrales, plazos en ms, motivosFalla, version
│   ├── reglas/                              ← una clase por señal: ReservaLejana, ReagendadaPorPaciente,
│   │                                           RecordatorioNoEntregado, EnlaceSinAbrir, SinConfirmar, Confirmada
│   ├── evaluar-riesgo.ts                    ← evaluarRiesgo (función pura, null = no aplica), REGLAS_RIESGO, nivelDePuntos
│   ├── sugerencia.ts                        ← sugerir(nivel, motivos) → código de sugerencia | null (R6)
│   ├── lector-senales.ts                    ← puerto de SOLO LECTURA (delProfesional · proximas = BARRIDO GLOBAL)
│   ├── evaluaciones-riesgo.repository.ts    ← puerto de SOLO INSERCIÓN (ultimosNiveles, insertar; tx obligatorio)
│   └── candado-tarea.ts                     ← puerto del candado de transacción entre réplicas
├── application/
│   ├── consultar-riesgo.service.ts          ← GET /riesgo/citas: rango ≤ 8 días, calcula al leer, ordena
│   ├── registrar-evaluaciones.service.ts    ← el tick `riesgo.evaluacion`: candado → proximas → evaluar → foto si cambió
│   ├── observador-cambio-riesgo.ts          ← punto de extensión de las acciones (Observador); hoy sin observadores
│   └── rango-riesgo-invalido.error.ts       ← → 400
├── infrastructure/
│   ├── persistence/                         ← SqlLectorSenales (ADR-17), TypeOrmEvaluacionesRiesgoRepository,
│   │                                           PgCandadoTarea, EvaluacionRiesgoOrmEntity (= migración 1750000024000)
│   └── config/riesgo-cita-activo.ts         ← riesgoCitaActivo(config): RIESGO_CITA_ACTIVO, prendido por defecto
├── integration/                             ← contra Postgres (npm run test:integration)
├── presentation/
│   ├── riesgo.controller.ts                 ← GET /riesgo/citas (JwtAuthGuard)
│   └── dto/                                 ← ListarRiesgoQueryDto, RiesgoCitasDto / RiesgoCitaDto
└── riesgo.module.ts                         ← providers con useFactory; exporta solo RegistrarEvaluacionesService
```

El planificador (`infrastructure/planificacion/planificador-riesgo.ts`) y el módulo hermano
`riesgo-planificacion.module.ts` (lo importa solo `AppModule`) llevan el cron `riesgo.evaluacion`.

## Endpoint (prefijo global `/api`)

| Método | Ruta | Guard | Status | Respuesta |
|--------|------|-------|--------|-----------|
| GET | `/riesgo/citas?desde&hasta` | JWT | 200 / 400 / 401 | `RiesgoCitasDto` |

- `desde` y `hasta`: instantes ISO 8601 **con zona** (`@IsInstanteConZona`). `hasta > desde` y `hasta − desde ≤ 8 días`
  (en ms); si no, 400 con mensaje.
- Las citas del **profesional del token** (tenant y usuario del JWT) con `desde ≤ inicio < hasta`, `inicio > ahora`,
  `pendiente` o `confirmada`.
- Respuesta: `{ activo, evaluadoEn, citas: [{ citaId, inicio, nivel, motivos, sugerencia }] }`, ordenadas alto → medio
  → bajo y, dentro de cada nivel, por `inicio`. **Sin puntos** (ADR-14 §5.g) y **sin datos del paciente** (R5): el
  frontend cruza por `citaId` con `GET /api/citas?desde&hasta`.
- Con `RIESGO_CITA_ACTIVO=false`: `{ activo: false, evaluadoEn, citas: [] }`, sin leer la base ni validar el rango.

## Reglas locales

1. **No importar `paciente`** (ni su módulo, ni su dominio, ni su entidad) desde ningún archivo de `riesgo`
   (ADR-14 decisión 7 y E8). Tampoco `CitaModule` ni `RecordatorioModule`: el dominio puede importar **enums puros** de
   `cita/domain` y `recordatorio/domain` (`EstadoCita`, `ESTADOS_VIGENTES`, `MotivoRecordatorio`, `EstadoRecordatorio`)
   y nada más. **Nadie importa `riesgo`** salvo su módulo hermano de planificación.
2. **Vocabulario: "citas en riesgo", nunca "pacientes con riesgo"** (E7): en nombres de código, logs, mensajes y textos.
   Se califica la hora, no a la persona.
3. **El lector SQL sigue ADR-17**: solo lee `citas`, `cambios_cita`, `recordatorios`, `enlaces_cita`; columnas
   explícitas; enums con `::text`; cada `LATERAL` filtra por `tenant_id`; **nunca** `pacientes`, `tipo_consulta` ni
   columnas de la persona. Está declarado en el inventario de `src/lectores-sql.spec.ts`.
4. **Pesos, umbrales y plazos solo en `parametros-riesgo.ts`.** Calibrar = cambiar un valor y la `version` (va en cada
   foto). Cambiar **qué datos** entran exige un ADR nuevo. Plazos en **ms entre instantes**, nunca días del calendario.
5. **Una regla nueva = una clase en `domain/reglas/`** con `motivo` y `aporte(senales, ahora, parametros)`; se agrega a
   `REGLAS_RIESGO` y su motivo a `MOTIVOS_RIESGO` (mismo orden). El motor no cambia.
6. **La ruta y la foto usan la misma función** (`evaluarRiesgo`). La foto es de **solo inserción** y solo cuando cambia
   el nivel; **no se publica nada en el outbox** (R4). Las acciones futuras (US-07.03) se cuelgan como
   `ObservadorCambioRiesgo` en `RegistrarEvaluacionesService` (misma transacción, solo ids).
7. **Logs solo con conteos e ids**; nunca el nivel junto a un nombre ni datos del paciente.
