# ADR-17: Lectores SQL de solo lectura sobre tablas de otro módulo — regla del proyecto, inventario y test que la vigila

> **Fase:** [Fase 5 — US-07](../Fases/fase-5-us07-scoring.md) (nace con US-07.02 · riesgo de la cita; es transversal) · **Feature:** [us0702](../Features/us0702-riesgo-cita.md) (y [us08](../Features/us08-ficha-paciente.md), por el quinto lector) · **Plan:** [US-07.02](../US/07.02-riesgo-cita.md) · **Relacionado:** [ADR-02](ADR-02.md), [ADR-12](ADR-12.md) §6, [ADR-13](ADR-13.md) §1, [ADR-14](ADR-14.md) (decisión 7 y [enmienda E8](ADR-14.md#e8-módulo-riesgo-enmienda-la-decisión-12)), [DT-31](../Deudas/DT-31.md), [DT-50](../Deudas/DT-50.md)

**Fecha:** 2026-12-02
**Estado:** ✅ **Aceptado (2026-12-12)** por el usuario ([Q20](../PREGUNTAS-ABIERTAS.md#q20--aceptar-adr-17)),
el día en que cerró US-07.02 y US-08 · **implementado** (2026-12-02, `05669ac`: `src/lectores-sql.spec.ts` en verde) y
**en producción desde el 2026-12-04** (release citia-backend#28, `dddaba1`; *antes: «en la rama
`feature/fase6-ficha-riesgo`, sin release»*) · *antes (2026-12-02 → 2026-12-12): **propuesto** (2026-12-02,
`architecture-agent`), «sigue propuesto hasta que el usuario lo acepte; implementarlo no lo acepta»* · Lo revisó el
usuario junto con el plan de US-07.02, que lo implementa ([notas de implementación](#notas-de-implementación-2026-12-02)). Elige la salida (2) que [DT-50](../Deudas/DT-50.md) dejaba abierta ("aceptar el patrón como regla del
proyecto, con un test que vigile qué columnas ajenas lee cada módulo; escrita en un ADR").
**Relación:** **formaliza** el patrón de [ADR-13 §1](ADR-13.md) (`LectorCitas`) y el del job G1 de US-07.01 ·
**cierra** [DT-50](../Deudas/DT-50.md) cuando el test exista · **apoya** la regla estricta de
[ADR-14](ADR-14.md) (decisión 7): el mismo test vigila que el módulo `riesgo` no lea datos de la persona.

---

## Contexto

Tres módulos leen hoy tablas de otro módulo con SQL propio, sin importar el módulo dueño (verificado en el código,
2026-12-02):

| Archivo | Módulo | Tablas ajenas que lee |
|---|---|---|
| `src/modules/recordatorio/infrastructure/persistence/sql-lector-citas.ts` | `recordatorio` | `citas`, `pacientes`, `usuarios`, `tenants` |
| `src/modules/cita/infrastructure/persistence/sql-candidatas-ghosting.ts` | `cita` (job G1) | `recordatorios`, `solicitudes_cita` |
| `src/modules/portal-paciente/infrastructure/persistence/sql-lector-nombres-cita.ts` | `portal-paciente` | `usuarios`, `tenants` |

US-07.02 suma un cuarto: el lector de señales del módulo `riesgo` (`citas`, `cambios_cita`, `recordatorios`,
`enlaces_cita`). *(2026-12-02, al implementar: el inventario tiene **cinco** archivos; el quinto,
`src/modules/cita/infrastructure/persistence/sql-lector-historial-paciente.ts` (US-08, la ficha del paciente), solo
lee tablas propias de `cita` y se declara con cero tablas ajenas porque todo `sql-*.ts` va en el inventario —regla 5
del test—. Ver las [notas de implementación](#notas-de-implementación-2026-12-02).)* El patrón evita ciclos entre módulos y consultas N+1, pero **el compilador no ve la dependencia**: si
el módulo dueño renombra una columna, el lector falla en ejecución ([DT-50](../Deudas/DT-50.md)). Hoy lo mitigan las
pruebas de integración de cada lector y una nota en los `CLAUDE.md`.

## Opciones evaluadas

| Opción | Veredicto |
|---|---|
| **A. Regla del proyecto + inventario + test estático (ELEGIDA)** | Barata, no cambia ningún lector existente y hace visible cada dependencia de esquema en un solo lugar. El test no reemplaza a la integración: la complementa (la integración ve columnas renombradas; el test ve dependencias nuevas sin declarar). |
| **B. Que el módulo dueño publique una consulta o vista de solo lectura** | **Descartada por ahora.** Obliga a cada módulo dueño a exportar un servicio por cada lector, crea imports entre módulos (y con ellos riesgo de ciclos: `cita` ↔ `recordatorio`) y no evita el acoplamiento, solo lo mueve. Se reconsidera si un lector empieza a **escribir** o si los módulos se separan en servicios. |
| **C. Vistas SQL (`CREATE VIEW`) por lector** | **Descartada.** Más migraciones y otro lugar donde mirar; el renombre de una columna rompe la vista igual. |

## Decisión

### 1. La regla

Un módulo puede leer tablas de **otro** módulo con su propio SQL solo si:

1. **Solo lee.** Nunca `INSERT`, `UPDATE`, `DELETE` ni bloqueos (`FOR UPDATE`, `FOR NO KEY UPDATE`, `FOR SHARE`)
   sobre una tabla ajena.
2. **Vive en un solo archivo por lector**, `src/modules/<m>/infrastructure/persistence/sql-<nombre>.ts`, detrás de un
   puerto de solo lectura en `domain/` (como `LectorCitas`).
3. **Columnas explícitas**: nunca `SELECT *` ni `alias.*`.
4. **Filtra por tenant**, salvo que sea un barrido global declarado ([ADR-12 §6](ADR-12.md)).
5. **Compara enums sin castear al tipo por nombre** (literales o `::text`; ver `src/modules/cita/CLAUDE.md`).
6. **Está declarado** en el inventario del test (§2) y en el `CLAUDE.md` del módulo **dueño** de cada tabla ("quién lee
   mis tablas").
7. **Tiene su prueba de integración** contra el esquema real (las migraciones), condición por condición.

### 2. El test: `src/lectores-sql.spec.ts` (unitario, sin base)

- **Dueños de las tablas**: un mapa `tabla → módulo` (`tenants` → `tenant`; `usuarios` → `usuario`; `pacientes`,
  `aceptaciones_terminos` → `paciente`; `citas`, `cambios_cita`, `enlaces_cita` → `cita`; `solicitudes_cita` →
  `solicitud`; `recordatorios`, `configuraciones_recordatorio`, `supresiones_correo` → `recordatorio`;
  `eventos_salida` → `shared`; `mensajes_soporte` → `soporte`; `evaluaciones_riesgo` → `riesgo`).
- **Inventario**: un mapa `archivo sql-*.ts → tablas ajenas permitidas` con los cuatro lectores de arriba *(cinco al
  implementar: se suma el de la ficha, con `[]`)*.
- Recorre todos los `.ts` (sin `*.spec.ts`) de `src/modules/*/infrastructure/` y extrae las tablas nombradas tras
  `FROM`, `JOIN`, `UPDATE`, `INTO` y `DELETE FROM` (identificadores entre comillas dobles, como escribe el repo). Falla
  si:
  1. una tabla **no está en el mapa de dueños** (tabla nueva: hay que declararla);
  2. un archivo nombra una tabla **ajena** y no es un `sql-*.ts` del inventario, o la tabla no está en su lista;
  3. una tabla ajena aparece tras `UPDATE`, `INTO` o `DELETE FROM`, o el archivo tiene `FOR UPDATE`, `FOR NO KEY
     UPDATE` o `FOR SHARE` sobre un alias de tabla ajena (regla 1);
  4. el archivo contiene `SELECT *` o `<alias>.*` (regla 3);
  5. hay un `sql-*.ts` que no está en el inventario.
- **Regla estricta de [ADR-14](ADR-14.md) (decisión 7) para `riesgo`**: el SQL de `src/modules/riesgo/` no nombra la
  tabla `pacientes` ni las columnas `tipo_consulta`, `nombre`, `rut`, `telefono`, `correo`, `fecha_nacimiento`,
  `sexo`, `genero`, `comuna`, `direccion`, `prevision`, `nacionalidad`. Y ningún archivo de `src/modules/riesgo/`
  importa de `modules/paciente` (esa parte puede vivir en `src/arquitectura.spec.ts`).
- **El detector tiene sus propios casos** (como el de `arquitectura.spec.ts`): marca un `JOIN "pacientes"` en
  `riesgo`, un `UPDATE` sobre tabla ajena, un `SELECT c.*`; no marca comentarios.

### 3. Qué no cambia

- Los tres lectores existentes **no cambian**; solo se declaran. Si el test encuentra algo que hoy viola la regla, se
  anota como desvío en el plan de US-07.02 y se decide ahí (no se rediseña).
- Los imports de enums puros entre `domain/` de módulos ([DT-31](../Deudas/DT-31.md)) siguen permitidos: ayudan a que el
  compilador vea parte de la dependencia.

## Consecuencias

**Positivas.** Una dependencia de esquema nueva ya no entra en silencio: el test obliga a declararla y a nombrar al
dueño. El inventario dice, en un archivo, qué romper al cambiar una tabla. La regla estricta de ADR-14 pasa de
"propuesta" a test.

**Negativas.** El test es estático y por texto: no ve SQL armado dinámicamente ni columnas (solo tablas, salvo las
prohibidas de `riesgo`); los renombres de columnas los siguen cazando las pruebas de integración. Mantener el mapa de
dueños es un paso más al crear una tabla.

## Notas de implementación (2026-12-02)

Implementado en la rama `feature/fase6-ficha-riesgo` (`05669ac`; el lector de `riesgo` en `9daab20` y el de la ficha en
`a2bc366`), **sin release** *(2026-12-07: en producción desde el 2026-12-04, con el release citia-backend#28,
`dddaba1`)*. El ADR **sigue propuesto**: el usuario no lo ha aceptado
([Q20](../PREGUNTAS-ABIERTAS.md#q20--aceptar-adr-17)). *(2026-12-12: **aceptado** por el usuario.)* Nada de lo de
abajo cambia la decisión.

**El inventario, como quedó en `src/lectores-sql.spec.ts`:**

| Archivo | Módulo | Tablas ajenas declaradas |
|---|---|---|
| `src/modules/recordatorio/infrastructure/persistence/sql-lector-citas.ts` | `recordatorio` | `citas`, `pacientes`, `usuarios`, `tenants` |
| `src/modules/cita/infrastructure/persistence/sql-candidatas-ghosting.ts` | `cita` (job G1) | `recordatorios`, `solicitudes_cita` |
| `src/modules/portal-paciente/infrastructure/persistence/sql-lector-nombres-cita.ts` | `portal-paciente` | `usuarios`, `tenants` |
| `src/modules/riesgo/infrastructure/persistence/sql-lector-senales.ts` | `riesgo` (US-07.02) | `citas`, `cambios_cita`, `recordatorios`, `enlaces_cita` |
| `src/modules/cita/infrastructure/persistence/sql-lector-historial-paciente.ts` | `cita` (US-08, la ficha) | **ninguna** (solo `citas` y `cambios_cita`, propias) |

**Lo que el test hace además de §2** (más estricto, no más permisivo):

1. Recorre también `src/shared/infrastructure/` (el outbox escribe `eventos_salida`, que es de `shared`).
2. Lee los **literales** del código con el parser de TypeScript: los comentarios no cuentan y las sustituciones
   `${…}` de una plantilla se ignoran.
3. **Regla 6:** una tabla escrita **sin comillas** tras `FROM`, `JOIN`, `UPDATE` o `INTO` hace fallar el test: el
   detector solo reconoce identificadores entre comillas dobles, y sin esta regla una tabla sin comillas pasaría en
   falso.
4. **Regla 8:** el mapa de dueños tiene que coincidir con los `@Entity('<tabla>')` de cada módulo (una entidad nueva
   sin dueño declarado falla).
5. El detector tiene sus propios casos (un `JOIN "pacientes"` en `riesgo`, un `UPDATE` sobre tabla ajena, un
   `SELECT c.*`, un bloqueo `FOR UPDATE OF` sobre un alias ajeno; no marca comentarios).

**La parte de imports** de la regla estricta (ningún archivo de `src/modules/riesgo/` importa de `modules/paciente`)
vive en `src/arquitectura.spec.ts`, con su caso del detector, como permitía §2.

**§3 se cumplió:** los tres lectores existentes no cambiaron; el test no encontró ninguna violación en ellos. La regla 6
de §1 ("quién lee mis tablas") quedó en los `CLAUDE.md` de `cita` y `recordatorio`; `tenant` y `usuario` no tienen
`CLAUDE.md` propio (sus lectores, `recordatorio` y `portal-paciente`, están en el inventario), y el de `solicitud` ya
nombraba al job G1.

## Deudas técnicas asociadas

- **Cierra** [DT-50](../Deudas/DT-50.md) cuando `src/lectores-sql.spec.ts` esté en la suite y en verde (entrega de
  US-07.02). *(2026-12-02: en la suite y en verde en la rama; DT-50 queda resuelta en código y se cierra con el
  release.)* *(2026-12-12: ✅ DT-50 **cerrada**: el test está en producción desde el 2026-12-04 y el ADR, aceptado.)*
- **Toca** [DT-31](../Deudas/DT-31.md) (imports entre módulos): no la cambia.
