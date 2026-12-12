# Plan US-08 — Ficha del paciente, corrección de un cierre y citas sin cerrar (RF-01; entrega 1)

> **Fase:** [Fase 6 — US-08](../Fases/fase-6-us08-ficha.md) · **Feature:** [us08-ficha-paciente](../Features/us08-ficha-paciente.md) · **Plan:** este documento · **Relacionado:** [ADR-14](../Decisions/ADR-14.md) ([enmienda E9 y E10](../Decisions/ADR-14.md#e9-corrección-de-un-cierre-y-citas-sin-cerrar-pasan-a-us-08-y-se-cierran-las-a-precisar-p10-decisión-9), decisión 9), [ADR-04](../Decisions/ADR-04.md) §2, [ADR-09](../Decisions/ADR-09.md) §3 y §6, [ADR-02](../Decisions/ADR-02.md), [ADR-07](../Decisions/ADR-07.md), [ADR-12](../Decisions/ADR-12.md) §4, [DT-15](../Deudas/DT-15.md), [DT-30](../Deudas/DT-30.md), [DT-46](../Deudas/DT-46.md), [DT-47](../Deudas/DT-47.md), [DT-48](../Deudas/DT-48.md), [DT-64](../Deudas/DT-64.md), [Q6](../PREGUNTAS-ABIERTAS.md#q6--planificador-para-el-proceso-de-cierre-dev-a--prioridad-1), [plan US-07.02](07.02-riesgo-cita.md) (entrega 2)

> **Estado (2026-12-12):** ✅ **cerrada (2026-12-12)** por el usuario, junto con US-07.02, tras las
> [pruebas de etapas](../Features/us0702-riesgo-cita.md#pruebas-de-etapas-de-ausencia-en-production-2026-12-07)
> (2026-12-07 → 2026-12-12, que probaron también la corrección de un cierre y la ficha) y la aceptación de
> [ADR-17](../Decisions/ADR-17.md). **En producción desde el 2026-12-04** (`a2bc366`, `6efc28d`, `cba39c0`; merge `1e2b982`,
> PR #27; release `dddaba1`, PR #28; frontend `b6bf759`, release citia-frontend#25). El frontend salió ~5 minutos antes
> que el backend ([incidente](../Features/us0702-riesgo-cita.md#incidente-el-frontend-salió-primero)). Definición de
> Terminado ✅ con la corrida completa de la rama (3016 unitarios, 400 de integración y 494 e2e en verde, lint y build
> limpios); [verificación manual](#verificación-manual-mínima) ✅ en local (2026-12-02) y en production (2026-12-04),
> **no en staging**. *Antes (2026-12-04 → 2026-12-12): «Cierre pendiente de las pruebas de etapas del 2026-12-07».* Lo construido, la verificación y las
> desviaciones, en la [feature](../Features/us08-ficha-paciente.md#desviaciones-del-contrato).
> *Antes (2026-12-02 → 2026-12-04): 🔶 implementada en `feature/fase6-ficha-riesgo`, sin release.*
> *Antes (2026-12-02, en la mañana): 🔶 en diseño.* Las decisiones de producto P6 a P10 son del usuario (2026-12-02) y no se
> reabren; el contrato técnico lo fija este plan. Rama: `feature/fase6-ficha-riesgo` (sale de `develop`; el PR va
> hacia `develop`). Es la **entrega 1**: va antes que el riesgo de la cita ([US-07.02](07.02-riesgo-cita.md), entrega 2),
> que lee el orden de la bitácora que aquí se corrige.

> Solo decisiones y orden. Sin código de negocio. Brief para los agentes. El porqué está en
> [ADR-14](../Decisions/ADR-14.md) (enmienda del 2026-12-02). **Este plan es el contrato:** si algo choca con el código,
> se implementa lo más cercano posible y se reporta; no se rediseña.

---

## Descripción

- Como **profesional** quiero abrir la **ficha de un paciente** desde su cita y ver sus datos de contacto, cuántas veces
  pidió cambiar la hora y cuántas veces no confirmó ni llegó en el último año, y todas sus citas, para conocerlo antes de
  atenderlo o de llamarlo.
- Como **profesional** quiero **corregir un cierre equivocado** (marqué *No asistió* y sí vino, o el sistema la cerró y sí
  vino) dentro de 7 días, para que el registro diga la verdad.
- Como **profesional** quiero ver la **lista de citas pasadas que nadie cerró**, para marcarlas antes de que el sistema
  cierre como inasistencia a alguien que sí llegó.

**Criterios de aceptación**

- En el voucher, *Ver paciente* abre la ficha. La ficha muestra nombre, RUT, teléfono y correo; **dos contadores de los
  últimos 12 meses** —*Cambios de hora pedidos por el paciente* y *No confirmó ni llegó*— **sin porcentajes, sin
  "tarde", sin etiqueta**; y el historial de citas del paciente, de la más nueva a la más antigua, de a 20, con enlace a
  cada voucher. Sin notas y sin lista de pacientes.
- Junto al primer contador, la aclaración: *"Se registra desde el 20 de octubre de 2026"*.
- En el voucher de una cita cerrada (`asistio`, `no_asistio`, `ghosting`) aparece *Corregir* mientras no pasen 7 días
  desde su primer cierre, con la fecha límite. Una cancelada nunca se corrige. La corrección queda en el historial de la
  cita como una fila nueva.
- Hay una lista de citas ya empezadas que siguen `pendiente` o `confirmada`, de la más reciente a la más antigua, hasta
  100, con enlace al voucher.
- Ningún texto dice "paciente con riesgo" ni califica a la persona.

---

## Punto de partida (verificado en el código, 2026-12-02)

- **`cambios_cita.ocurrido_en`**: `TIMESTAMPTZ NOT NULL DEFAULT now()` (migración `1750000005000`); en el ORM,
  `@CreateDateColumn({ name: 'ocurrido_en', type: 'timestamptz' })`. Índice `idx_cambio_cita_ocurrido` en
  `(cita_id, ocurrido_en)`. Sin CHECK sobre `estado_anterior` / `estado_nuevo`; los dos CHECK de `pedido_por` son de
  US-07.01 (`1750000016000`). `historialDeCita` ordena por `ocurridoEn ASC`, sin desempate.
- **`GET /api/citas/:id/historial`** devuelve `CambioCita[]` (la entidad de dominio): incluye `tenantId` y `actorId`. El
  frontend **no** consume esta ruta hoy (búsqueda en `citia-frontend/src`, 2026-12-02).
- **`Cita`** (`cita/domain/cita.entity.ts`): `accionesPermitidas(ahora)`; `AccionCita` = `confirmar · cancelar ·
  reagendar · asistencia · inasistencia · editar`. De un terminal no se sale (salvo lo que trae este plan).
- **`CitasService`**: un solo esqueleto de mutación (`mutar` → `aplicar`: dominio → `guardar` → `registrarCambio` →
  `publicar`, en el `tx`); reloj inyectado (`reloj: () => Date`). `detalle` arma `CitaDetalleDto` (con
  `paciente.id`, `accionesPermitidas`, `confirmadaPor`, `canceladaPor`).
- **`CitasController`**: `@Controller('citas')`, `ParseUUIDPipe` en `:id`; `hoy` va declarado antes de `:id`.
- **`paciente`**: `PacientesController` (`POST /pacientes`, `PATCH /pacientes/:id`); `PacienteRepository.buscarPorId`
  existe y se exporta. **`paciente` no importa ningún módulo de negocio**; `cita` importa `paciente`.
- **`pedido_por`** existe desde el release de US-07.01 (2026-10-20); vacío = profesional (H12, sin relleno).
- **Migraciones:** la última es `1750000022000`. Corren al arrancar, en un solo lote.

---

## Decisiones

Las de producto son del usuario (2026-12-02) y **no se reabren**. Las **(AA)** las tomó el `architecture-agent`; el
usuario las revisa.

| Id | Decisión | Fuente |
|---|---|---|
| P6 | Aislamiento **por clínica (tenant)**, como hoy; el plan clínica / plan profesional queda en [DT-64](../Deudas/DT-64.md) | usuario |
| P7 | US-08 **reducida**: ficha sin notas y **sin lista de pacientes** ([DT-15](../Deudas/DT-15.md) sigue abierta); se entra desde el voucher (*Ver paciente*) | usuario |
| P8 | Ficha: contacto + **dos contadores de 12 meses** (reagendamientos con `pedido_por = paciente`; citas en `ghosting`) + historial paginado. Sin %, sin "tarde", sin etiqueta. Rutas `GET /api/pacientes/:id` y `GET /api/pacientes/:id/citas?pagina` | usuario |
| P9 | Salvedad del primer contador: `pedido_por` existe desde el 2026-10-20 | usuario |
| P10 | Entrega 1 con datos limpios: **DT-47** (`clock_timestamp()`, migración + ORM, sin reparar filas viejas); **DT-48** (corrección de un cierre en 7 días, `PATCH /api/citas/:id/corregir-cierre`, `corregirCierre`/`corregibleHasta` en el voucher); **`GET /api/citas/sin-cerrar`** (citas pasadas `pendiente|confirmada` del profesional del token, orden `inicio` desc, tope 100); **`GET /api/citas/:id/historial`** con un DTO sin `tenantId` ni `actorId`. Próxima migración: `1750000023000` | usuario |
| F1 | **(AA)** La ficha **vive en el módulo `cita`**: un controller aparte, `FichaPacienteController` (`@Controller('pacientes')`), y un servicio `FichaPacienteService`. `cita` ya importa `paciente` (lee sus datos con `PacienteRepository`), y los contadores y el historial son de tablas de `cita`. Sin módulo nuevo, sin ciclo, sin SQL sobre tablas ajenas. Ver [Riesgos](#riesgos), 1 | AA |
| F2 | **(AA)** Puerto de solo lectura **`LectorHistorialPaciente`** en `cita/domain` (contadores e historial), con su adaptador SQL en `cita/infrastructure/persistence/sql-lector-historial-paciente.ts`. Solo lee `citas` y `cambios_cita` (tablas propias) | AA |
| F3 | **(AA)** "Últimos 12 meses" = **los últimos 365 días** (`desde = ahora − 365 × 24 h`), una constante `VENTANA_HISTORIAL_MS`. El de reagendamientos cuenta por `cambios_cita.ocurrido_en ≥ desde`; el de `ghosting`, por `citas.inicio ≥ desde` y `inicio ≤ ahora` (estado **actual** `ghosting`: si se corrigió a `asistio`, no cuenta) | AA |
| F4 | **(AA)** El historial trae **todas** las citas del paciente en la clínica (pasadas y futuras, de cualquier estado), `inicio` desc, **20 por página**; `pagina` entero de 1 a 10.000, por defecto 1; fuera de rango → lista vacía con el `total` | AA |
| F5 | **(AA)** Corrección: **7 × 24 h desde el primer cierre** (`ahora < primerCierre + 7 días`; a los 7 días exactos ya no); tipo del desenlace nuevo con `estado_anterior` terminal; **ningún hecho nuevo** (`CitaAsistida` / `CitaNoAsistida`); el destino de una inasistencia lo da el `estado_anterior` del **primer** cierre. Cuerpo `{ desenlace: 'asistio' \| 'no_asistio', motivo? }` | AA · ADR-14 E9 |
| F6 | **(AA)** "Citas sin cerrar" = `estado ∈ {pendiente, confirmada}` y **`inicio ≤ ahora`** (las mismas que el voucher deja marcar), sin límite hacia atrás, `inicio` desc, tope **100**. Responde `CitaDashboardDto[]` (el mismo DTO de la agenda); si llegan 100, el frontend dice *"las 100 más recientes"* | AA |
| F7 | **(AA)** El historial de la cita sale como `CambioCitaDto` (sin `tenantId`, `actorId` ni `citaId`) y suma `correccion: boolean` (= `estadoAnterior` terminal). Desempate del orden: `ocurrido_en ASC, id ASC` | AA |

### Observaciones (no bloquean)

1. **Los contadores son un agregado del historial de una persona.** El usuario los aprobó (P8) sin %, sin etiqueta y
   sin "tarde"; este plan los deja fuera de cualquier cálculo: viven en `cita` y el módulo `riesgo` no los lee
   ([ADR-14 E10](../Decisions/ADR-14.md#e10-la-ficha-del-paciente-us-08-no-es-la-calificación-p7-p8-p9)).
2. **El ROADMAP pedía para la Fase 6 "solo pacientes del profesional logueado"** (punto 3 de su desglose). Con P6, la
   ficha es por clínica; con un usuario por clínica da lo mismo hoy ([DT-64](../Deudas/DT-64.md)).

---

## Modelo de datos

### `1750000023000-ClockTimestampEnCambiosCita.ts` (`cambios_cita`, DT-47)

```sql
-- up
ALTER TABLE "cambios_cita" ALTER COLUMN "ocurrido_en" SET DEFAULT clock_timestamp();
-- down
ALTER TABLE "cambios_cita" ALTER COLUMN "ocurrido_en" SET DEFAULT now();
```

- **Las filas viejas no se reparan** (P10). La migración no toca datos.
- **ORM**: `@CreateDateColumn({ name: 'ocurrido_en', type: 'timestamptz', default: () => 'clock_timestamp()' })`, para que
  el esquema de `synchronize` de los tests sea igual. El adaptador **no** manda `ocurrido_en` en el `INSERT` (si hoy lo
  manda, se corrige: si no, el default no sirve).
- `clock_timestamp()` es la hora de la escritura: dos cambios en la misma transacción quedan en orden y distintos.

No hay más cambios de esquema en esta entrega: la corrección usa los valores existentes del enum de `tipo`.

---

## Dominio (`cita`)

### Corrección de un cierre

- **`PrimerCierre`** (tipo en `cita/domain`): `{ ocurridoEn: Date; estadoAnterior: EstadoCita }` — el primer cambio de la
  bitácora cuyo `tipo ∈ {asistio, no_asistio, ghosting}`.
- **`PLAZO_CORRECCION_CIERRE_MS = 7 × 24 × 3_600_000`** y `corregibleHasta(cierre: PrimerCierre): Date` (puro).
- **`Desenlace = 'asistio' | 'no_asistio'`** (lo que elige el profesional; "no_asistio" significa "No asistió" y el
  estado real lo decide el dominio).
- **`Cita.corregirCierre(desenlace, ahora, cierre: PrimerCierre | null): EstadoCita`**:
  1. estado actual ∉ {`asistio`, `no_asistio`, `ghosting`} (incluida `cancelada`) → `TransicionEstadoInvalidaError` (409);
  2. `cierre` nulo (dato inconsistente) → `TransicionEstadoInvalidaError` (409);
  3. `ahora ≥ corregibleHasta(cierre)` → **`PlazoCorreccionVencidoError`** (nuevo, 409, mensaje fijo: *"El cierre ya
     no se puede corregir: pasaron 7 días"*);
  4. destino: `asistio` → `asistio`; `no_asistio` → `no_asistio` si `cierre.estadoAnterior = confirmada`, si no
     `ghosting`;
  5. destino = estado actual → `TransicionEstadoInvalidaError` (409; no hay corrección vacía);
  6. aplica el destino y lo devuelve.
- **`accionesPermitidas(ahora, cierre?: PrimerCierre | null)`**: suma **`corregirCierre`** cuando el estado es
  `asistio`, `no_asistio` o `ghosting`, hay `cierre` y `ahora < corregibleHasta(cierre)`. Sin `cierre` (el portal y los
  llamadores de hoy), nada cambia. `AccionCita` suma `'corregirCierre'`.
- La regla vive en la entidad (ADR-04 §1); los comentarios que dicen "de un terminal no se sale" pasan a nombrar la
  excepción.

### Puertos

- **`CambioCitaRepository.primerCierre(citaId, tenantId, tx?)`** → `PrimerCierre | null` (orden `ocurrido_en, id`).
- **`LectorHistorialPaciente`** (nuevo, solo lectura, `cita/domain/lector-historial-paciente.ts`):
  - `contadores(pacienteId, tenantId, desde, ahora)` → `{ cambiosPedidosPorPaciente: number; noConfirmoNiLlego: number }`:
    - `cambiosPedidosPorPaciente` = `count(*)` de `cambios_cita` con `tipo = 'reagendada'`, `pedido_por = 'paciente'`,
      `ocurrido_en ≥ desde`, de citas del paciente en el tenant;
    - `noConfirmoNiLlego` = `count(*)` de `citas` del paciente en el tenant con `estado = 'ghosting'` y
      `desde ≤ inicio ≤ ahora`.
  - `citas(pacienteId, tenantId, { offset, limite })` → `{ items: CitaDePaciente[]; total: number }`, `inicio DESC, id`.
- **`CitaRepository.buscarSinCerrar(usuarioId, tenantId, ahora, limite)`** → `Cita[]` (`estado IN ('pendiente',
  'confirmada')` sin castear el enum, `inicio ≤ ahora`, `inicio DESC`, `LIMIT`).

### Errores y su código HTTP

| Error | HTTP |
|---|---|
| `PlazoCorreccionVencidoError` (nuevo) | 409, mensaje fijo |
| `TransicionEstadoInvalidaError` (corrección no permitida) | 409 |
| `CitaNoEncontradaError` | 404 |
| `PacienteNoEncontradoError` (ficha, otro tenant o inexistente, sin distinguir) | 404 |
| `pagina` inválida, `desenlace` inválido, `motivo` > 300, UUID mal formado | 400 |

---

## Aplicación y API

### Rutas (prefijo `/api`, todas con `JwtAuthGuard`)

| Método | Ruta | Módulo · controller | Respuesta | Errores |
|---|---|---|---|---|
| GET | `/citas/sin-cerrar` | `cita` · `CitasController` (**declarada antes de `:id`**) | 200 `CitaDashboardDto[]` | 401 |
| PATCH | `/citas/:id/corregir-cierre` | `cita` · `CitasController` | 200 `CitaResponseDto` sin `avisos` | 400, 401, 404, 409 |
| GET | `/citas/:id/historial` | `cita` · `CitasController` | 200 **`CambioCitaDto[]`** (cambia el DTO) | 400, 401, 404 |
| GET | `/citas/:id` | `cita` · `CitasController` | 200 `CitaDetalleDto` **+ `corregibleHasta`** | 400, 401, 404 |
| GET | `/pacientes/:id` | `cita` · **`FichaPacienteController`** (nuevo) | 200 `FichaPacienteDto` | 400, 401, 404 |
| GET | `/pacientes/:id/citas?pagina` | `cita` · `FichaPacienteController` | 200 `CitasDePacienteDto` | 400, 401, 404 |

- `POST /pacientes` y `PATCH /pacientes/:id` siguen en `paciente` · `PacientesController`. Dos controllers con el prefijo
  `pacientes` en módulos distintos: las rutas no chocan (métodos distintos); se anota en los dos `CLAUDE.md`.
- Tenant y usuario **del token**; nada del cuerpo.

### DTO

```ts
// cita/presentation/dto/corregir-cierre.dto.ts — cuerpo de PATCH /citas/:id/corregir-cierre
export class CorregirCierreDto {
  @IsIn(['asistio', 'no_asistio'], { message: 'desenlace debe ser "asistio" o "no_asistio"' })
  desenlace: 'asistio' | 'no_asistio';

  @IsOptional() @IsString() @MaxLength(300)   // mismo tope que MotivoCitaDto
  motivo?: string;
}

// cita/presentation/dto/cita-detalle.dto.ts — campo nuevo (aditivo)
corregibleHasta: Date | null;   // solo en asistio | no_asistio | ghosting con primer cierre; si no, null.
                                // Viene aunque ya haya vencido (el voucher puede decir "ya no se puede corregir").

// cita/presentation/dto/cambio-cita.dto.ts — respuesta de GET /citas/:id/historial
export class CambioCitaDto {
  id: string;
  tipo: TipoCambio;
  estadoAnterior: EstadoCita | null;
  estadoNuevo: EstadoCita | null;
  inicioAnterior: Date | null;
  inicioNuevo: Date | null;
  motivo: string | null;
  actorTipo: ActorCambio;          // 'profesional' | 'paciente' | 'sistema' — sin actorId
  pedidoPor: PedidoPor | null;
  correccion: boolean;             // estadoAnterior ∈ {asistio, no_asistio, ghosting}
  ocurridoEn: Date;
}

// cita/presentation/dto/ficha-paciente.dto.ts — respuesta de GET /pacientes/:id
export class FichaPacienteDto {
  id: string;
  nombre: string;
  rut: string | null;              // formateado, como el voucher
  telefono: string;
  correo: string | null;
  contadores: {
    desde: Date;                   // ahora − 365 días
    cambiosPedidosPorPaciente: number;
    noConfirmoNiLlego: number;
  };
}

// cita/presentation/dto/citas-de-paciente.dto.ts — respuesta de GET /pacientes/:id/citas
export class CitaDePacienteDto {
  id: string;
  inicio: Date;
  fecha: string;                   // YYYY-MM-DD en APP_TZ (ADR-07), como CitaDashboardDto
  hora: string;                    // HH:mm en APP_TZ
  duracionMin: number;
  tipoConsulta: string;
  estado: EstadoCita;
}
export class CitasDePacienteDto {
  citas: CitaDePacienteDto[];
  pagina: number;
  porPagina: number;               // 20
  total: number;
}

// cita/presentation/dto/listar-citas-paciente-query.dto.ts
export class ListarCitasPacienteQueryDto {
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(10_000)
  pagina?: number;                 // ausente → 1
}
```

- `FichaPacienteDto` **no** trae `consentimiento` ni `tenantId` ([DT-63](../Deudas/DT-63.md) sigue abierta).
- `CambioCitaDto` deja de exponer `tenantId`, `actorId` y `citaId`: cambio de contrato **sin consumidor** hoy.

### Casos de uso

**`CitasService`** (existente):

```
corregirCierre(citaId, dto, usuario):
  mutarComoProfesional(citaId, usuario, hecho según el destino, (cita, tx) => {
    cierre = cambioCitaRepository.primerCierre(cita.id, cita.tenantId, tx)   // dentro del tx, con la cita YA bloqueada
    destino = cita.corregirCierre(dto.desenlace, reloj(), cierre)
    return { tipo: destino (asistio | no_asistio | ghosting), estadoAnterior: <terminal anterior>, motivo: dto.motivo }
  })
  hecho: CitaAsistida si destino = asistio; CitaNoAsistida si no (payload de siempre: estado y actor profesional)
  → CitaResponseDto sin avisos
```

- Si el esqueleto actual no deja leer dentro del `tx` antes de la operación de dominio, se agrega lo mínimo (un
  parámetro) **sin copiarlo** (regla del módulo).
- `detalle(citaId, usuario)`: para `asistio | no_asistio | ghosting`, lee `primerCierre` (sin bloqueo) y lo pasa a
  `accionesPermitidas(ahora, cierre)` y a `corregibleHasta`.
- `historial(citaId, usuario)` → mapea a `CambioCitaDto[]`.
- `sinCerrar(usuario)` → `buscarSinCerrar(usuario.userId, usuario.tenantId, reloj(), 100)` → `aDashboard`.

**`FichaPacienteService`** (nuevo, `cita/application/ficha-paciente.service.ts`; `PacienteRepository`,
`LectorHistorialPaciente`, `reloj`):

```
ficha(pacienteId, usuario):
  paciente = pacienteRepository.buscarPorId(pacienteId, usuario.tenantId)  → null: PacienteNoEncontradoError (404)
  ahora = reloj(); desde = ahora − VENTANA_HISTORIAL_MS
  contadores = lector.contadores(pacienteId, usuario.tenantId, desde, ahora)
  → FichaPacienteDto
citas(pacienteId, pagina = 1, usuario):
  existe el paciente en el tenant, si no 404
  { items, total } = lector.citas(pacienteId, tenantId, { offset: (pagina − 1) × 20, limite: 20 })
  → CitasDePacienteDto
```

### Logs

Sin logs nuevos de negocio. La corrección no deja log aparte: la prueba es la fila de la bitácora. Nunca datos del
paciente.

---

## Módulos y dependencias

- Todo en **`cita`** (F1): `FichaPacienteController` y `FichaPacienteService` se registran en `CitaModule` con
  `useFactory`. `cita → paciente` ya existe; `paciente` sigue sin importar a nadie de negocio.
- **Ninguna lectura de tablas ajenas**: `sql-lector-historial-paciente.ts` solo nombra `citas` y `cambios_cita`
  (cuando exista el test de [ADR-17](../Decisions/ADR-17.md), en la entrega 2, este archivo queda declarado sin tablas
  ajenas).
- `CLAUDE.md` de `cita`: endpoints nuevos, la corrección, la ficha y la nota de que `/pacientes/:id` (GET) vive aquí.
  `CLAUDE.md` de `paciente`: una línea que apunta a la ficha en `cita`.

---

## Frontend (`citia-frontend`, en Vue)

Brief; las decisiones de pantalla son del frontend. Se despliega **después** del backend.

1. **Voucher:** botón *Ver paciente* → ficha. Si `accionesPermitidas` trae `corregirCierre`: *Corregir* con las dos
   opciones (*Asistió* / *No asistió*), el motivo opcional y *"Puedes corregir hasta el …"* (`corregibleHasta`, en la
   zona de la clínica). El 409 muestra el mensaje del backend.
2. **Ficha** (`/pacientes/:id`): contacto (con el editar contacto que ya existe), los dos contadores con *"Últimos 12
   meses"* y, en el primero, *"Se registra desde el 20 de octubre de 2026"*; historial paginado con enlace al voucher.
   Textos: nunca "paciente con riesgo", "confiable", "%".
3. **Citas sin cerrar:** un aviso o card en el dashboard con el total y la lista (`GET /citas/sin-cerrar`); cada fila
   abre el voucher.
4. El historial de la cita, si algún día se muestra, marca las filas con `correccion: true`.

---

## Orden de construcción

| # | Agente | Tarea | Depende de | Estado |
|---|---|---|---|---|
| 0 | `architecture-agent` | este plan, la enmienda de ADR-14, ADR-17 (propuesto; aceptado el 2026-12-12), DT-64, notas en DT-47, DT-48, DT-15, ROADMAP y Fases | — | ✅ 2026-12-02 |
| 1 | `database-agent` | migración `1750000023000` + ORM de `ocurrido_en`; `primerCierre`; `buscarSinCerrar`; puerto y adaptador `LectorHistorialPaciente`; sus specs | 0 (y la aprobación del usuario) | ✅ 2026-12-02 (`a2bc366`) |
| 2 | `api-agent` | dominio de la corrección (`corregirCierre`, `accionesPermitidas`, error nuevo); `CitasService` (corrección, detalle, historial, sin cerrar); `FichaPacienteService` y su controller; DTO; `CitaModule`; `CLAUDE.md` de `cita` y `paciente` | 1 | ✅ 2026-12-02 (`6efc28d`) |
| 3 | `testing-agent` | la [Definición de Terminado](#definición-de-terminado) | 1–2 | ✅ 2026-12-02 (`cba39c0`) |
| 4 | `architecture-agent` | cierre de docs: feature nueva, DT-47 y DT-48 cerradas, ROADMAP, Fases, TRAZABILIDAD | 3 y el release | 🔶 2026-12-02: feature, TRAZABILIDAD (filas 161–170), ROADMAP y Fases; DT-47 y DT-48 **resueltas en código**, se cierran con el release · 2026-12-07: release del 2026-12-04 y verificación en production en la feature, ROADMAP, Fases y TRAZABILIDAD (filas 171–173); DT-47 y DT-48 **cerradas** y DT-64 abierta · **2026-12-12: ✅** US cerrada (pruebas de etapas y ADR-17 aceptado) en la feature, ROADMAP y Fases; la TRAZABILIDAD, con el commit de estos docs |
| F | frontend | la sección [Frontend](#frontend-citia-frontend-en-vue) | 0 (en paralelo a 1–2) | ✅ 2026-12-02 (citia-frontend `b6bf759`; solo `npm run build` y el navegador con respuestas simuladas) |

> **E2e solo con autorización del usuario.** El usuario autorizó correrlas **al final** de esta entrega (2026-12-02);
> lint, unit e integración, siempre.

---

## Definición de Terminado

> **2026-12-02: ✅ en la rama** (`cba39c0` y la corrida completa sobre `aea5103`). Detalle por archivo en la
> [feature](../Features/us08-ficha-paciente.md#tests-y-verificación).

Rutas relativas a `src/` salvo las de `test/`.

**Dominio (unitarios)**

- [x] `modules/cita/domain/cita.entity.spec.ts`: corrección `asistio → no_asistio` con primer cierre desde `confirmada`
      → `no_asistio`, desde `pendiente` → `ghosting`; `ghosting` (de G1 o del profesional) → `asistio`; `no_asistio` →
      `asistio`; al mismo desenlace → 409; `cancelada`, `pendiente`, `confirmada` → 409; sin primer cierre → 409.
      **Bordes con reloj inyectado:** `primerCierre + 7 días − 1 ms` → corrige; `+ 7 días` exactos → `PlazoCorreccionVencidoError`;
      una segunda corrección dentro del plazo no lo alarga (se mide desde el primer cierre).
- [x] `accionesPermitidas(ahora, cierre)`: `corregirCierre` solo en terminales no canceladas y dentro del plazo; sin
      `cierre`, igual que hoy (los casos de US-07.01 siguen en verde).

**Aplicación y rutas (unitarios)**

- [x] `modules/cita/application/citas.service.spec.ts`: `corregirCierre` escribe una fila con el tipo del destino,
      `estado_anterior` terminal, actor `profesional`, el motivo, y publica `CitaAsistida` o `CitaNoAsistida` (ningún hecho
      nuevo), todo en el mismo `tx`; `detalle` trae `corregibleHasta` y la acción; `sinCerrar` pasa usuario, tenant, el
      reloj y 100.
- [x] `modules/cita/application/ficha-paciente.service.spec.ts`: paciente de otro tenant → 404; `desde = ahora − 365 días`
      con reloj inyectado; `pagina` → offset; DTO sin `consentimiento` ni `tenantId`.
- [x] `modules/cita/presentation/*.spec.ts`: errores a su código (409 con el mensaje fijo del plazo; 404; 400 de
      `desenlace`, `pagina` 0, `pagina` 'x', `motivo` de 301); `sin-cerrar` no se lee como `:id`; `CambioCitaDto` sin
      `tenantId`, `actorId` ni `citaId`, y con `correccion`.
- [x] `arquitectura.spec.ts` en verde.

**Integración (Postgres)**

- [x] `database/integration/migraciones-us08.integration.spec.ts` (nuevo, patrón de las anteriores): todo el historial en
      un lote; el default de `ocurrido_en` es `clock_timestamp()`; el `down` vuelve a `now()` y sube otra vez.
- [x] **DT-47:** el escenario de la deuda en `portal-paciente/integration/portal-paciente-concurrencia.integration.spec.ts`
      (la bandeja espera el bloqueo mientras el profesional confirma) deja `confirmada` **antes** que `reagendada`, y
      `confirmadaPor` ya no se equivoca. Dos cambios en la misma transacción quedan con `ocurrido_en` distintos y en
      orden.
- [x] `modules/cita/integration/ficha-paciente.integration.spec.ts` (nuevo): los dos contadores con datos reales —un
      `reagendada` con `pedido_por` vacío **no** cuenta; uno `profesional` no cuenta; uno `paciente` de hace 366 días no
      cuenta; un `ghosting` corregido a `asistio` no cuenta; un `no_asistio` no cuenta; otro tenant no cuenta—; la página
      2 trae las siguientes 20 y el `total`.
- [x] `modules/cita/integration/correccion-cierre.integration.spec.ts` (nuevo): corregir un cierre de G1 (actor
      `sistema`) a `asistio`; la bitácora queda append-only (la fila original intacta); el hecho en `eventos_salida`; los
      suscriptores de recordatorios y solicitudes no hacen nada con la cita terminal.
- [x] `buscarSinCerrar`: solo `pendiente|confirmada` con `inicio ≤ ahora`, del usuario y tenant, orden y tope.

**E2e (`test/`, con BD, al final y con la autorización del usuario)**

- [x] `test/ficha-paciente.e2e-spec.ts` (nuevo): `GET /api/pacientes/:id` 200 con los contadores; otro tenant → 404;
      UUID malo → 400; sin token → 401; `GET /api/pacientes/:id/citas?pagina=2`.
- [x] `test/corregir-cierre.e2e-spec.ts` (nuevo): marcar inasistencia y corregir a asistió → 200; el voucher trae
      `corregibleHasta`; mover el primer cierre 8 días atrás por SQL → 409 con el mensaje; una cancelada → 409.
- [x] `test/citas-sin-cerrar.e2e-spec.ts` (nuevo) y la e2e del historial con el DTO nuevo.
- [x] Las e2e existentes de `citas` y `pacientes`, en verde (el `PATCH /pacientes/:id` sigue en `paciente`).

**Calidad**

- [x] `npm run lint`, `npm test`, `npm run test:integration` y, al final, `npm run test:e2e` en verde.

### Verificación manual mínima

> **2026-12-07:** ✅ hecha en local (2026-12-02) y en production (2026-12-04), con la cuenta de prueba; **staging no se
> probó** antes del release. Las dos consultas de production no constan. Detalle en la
> [feature](../Features/us08-ficha-paciente.md#verificación-manual). *(Antes: «Pendiente (ninguna hecha al 2026-12-02)».)*

*En staging:*

1. Los Deploy Logs muestran la migración `1750000023000` aplicada y el arranque sin error.
2. Marcar *No asistió* en una cita ya empezada, ver *Corregir* en el voucher con la fecha límite y corregir a *Asistió*.
3. Abrir *Ver paciente* desde ese voucher: contacto, contadores e historial; la cita corregida no suma en *No confirmó ni
   llegó*.
4. La lista de citas sin cerrar muestra una `pendiente` de hoy ya empezada y, al marcarla, desaparece.

*En production* (después del release), solo lectura:

```sql
SELECT column_default FROM information_schema.columns
 WHERE table_name = 'cambios_cita' AND column_name = 'ocurrido_en';           -- clock_timestamp()
SELECT count(*) FROM cambios_cita
 WHERE estado_anterior::text IN ('asistio','no_asistio','ghosting');           -- correcciones hechas
```

---

## Riesgos

1. **Una ruta `pacientes/*` en el módulo `cita`** (F1). Quien busque `GET /api/pacientes/:id` en `paciente` no la
   encuentra: se mitiga con los dos `CLAUDE.md`. Si llegan las notas o la lista de pacientes ([DT-15](../Deudas/DT-15.md)),
   se reconsidera un módulo propio de la ficha.
2. **`clock_timestamp()` cambia el orden de filas futuras**, no las viejas: el orden invertido de antes del despliegue
   queda. Lo que lee la bitácora (corrección, riesgo) usa el **primer** cierre y el **último** cambio de hora: un caso raro
   de antes puede seguir mal.
3. **La corrección habilita cambiar un desenlace**: queda en la bitácora con actor y fecha, solo 7 días, nunca una
   cancelada. Los suscriptores reciben un `CitaAsistida` sobre una cita que ya era terminal: reconcilian y no hacen nada
   (cubierto por la integración).
4. **El primer contador no ve nada anterior al 2026-10-20** (P9) y los cambios pedidos por teléfono dependen de que el
   profesional elija *Paciente* al reagendar.

## Preguntas abiertas

Ninguna bloquea. Las decisiones (AA) F1 a F7 quedan para que el usuario las revise.

## Fuera de alcance

Notas de seguimiento, lista y búsqueda de pacientes ([DT-15](../Deudas/DT-15.md)), %, "tarde", etiquetas y la
calificación (US-07.04), ver la aceptación de los términos ([DT-63](../Deudas/DT-63.md)), el riesgo de la cita
([US-07.02](07.02-riesgo-cita.md)) y reparar las filas viejas de la bitácora.

## Deudas que toca

- **Cierra:** [DT-47](../Deudas/DT-47.md) (con la prueba de su escenario en verde) y [DT-48](../Deudas/DT-48.md) (con la
  corrección desplegada y sus tests).
- **Contrae (prevista):** [DT-64](../Deudas/DT-64.md) (aislamiento solo por clínica).
- **Toca:** [DT-15](../Deudas/DT-15.md) (sigue abierta: se entra a la ficha desde el voucher, no hay lista), [DT-30](../Deudas/DT-30.md)
  (la lista de citas sin cerrar es su punto 3), [DT-46](../Deudas/DT-46.md) (las columnas nuevas no hay; `ocurrido_en` ya
  declara `timestamptz`), [DT-63](../Deudas/DT-63.md) (sigue abierta).
