# Contexto del proyecto

Documentación viva de Citia. Regla del proyecto: **toda decisión de diseño vive en un ADR, toda
funcionalidad en una feature, toda limitación conocida en una deuda, y ningún commit sustantivo queda
sin doc.**

---

## Por dónde empezar

| Si quieres saber… | Ve a |
|---|---|
| **acabas de llegar y quieres entender todo el proyecto en lenguaje simple**, en orden | [`Explicado/`](Explicado/index.md) |
| **todo lo de una fase** (qué se hizo, con qué decisiones, deudas y commits, en qué orden leerlo) | [`Fases/`](Fases/README.md) |
| **en qué estado está cada fase** y qué viene después | [`ROADMAP.md`](ROADMAP.md) |
| **por qué existe el proyecto** y qué entra en la v1 | [`Descripcion/`](Descripcion/README.md) |
| **por qué está construido así** y qué se descartó | [`Decisions/`](Decisions/README.md) |
| **qué está construido** y cómo funciona | [`Features/`](Features/README.md) |
| **qué falta o está a medias**, y qué cuesta | [`Deudas/`](Deudas/README.md) |
| **qué exige la ley de datos personales** y qué le falta a Citia, ahora que tiene su primera clínica con pacientes reales (desde el 2026-11-11, sin el P1 hecho; sin abogado: es un pre-análisis con IA, no una opinión legal) | [`Cumplimiento/`](Cumplimiento/README.md) |
| **qué decidió el frontend** que afecta al backend | [`Frontend-Decisions/`](Frontend-Decisions/README.md) |
| **qué falta decidir** y quién puede decidirlo | [`PREGUNTAS-ABIERTAS.md`](PREGUNTAS-ABIERTAS.md) |
| qué commit corresponde a qué documento | [`TRAZABILIDAD.md`](TRAZABILIDAD.md) |

---

## Cómo leer este contexto

### Glosario de tipos de documento

| Tipo | Qué es | Dónde | Ejemplo |
|---|---|---|---|
| **Fase del roadmap** | Etapa de **construcción**: Fundaciones, Fase 0 … Fase 7, US-09. Cada una tiene una guía de lectura | [`Fases/`](Fases/README.md) · estado en el [ROADMAP](ROADMAP.md) | [Fase 2 — recordatorios](Fases/fase-2-us03-recordatorios.md) |
| **Etapa del producto** | Etapa de **descubrimiento**: problema, validación, requisitos, MVP. Los archivos se llaman `fase-*.md` por historia, pero **no** son fases del roadmap | [`Descripcion/`](Descripcion/README.md) | [etapa 3 — MVP](Descripcion/fase-3-mvp.md) |
| **US** | Historia de usuario. Su plan (decisiones y orden de construcción, sin código) va en `US/` antes de implementar. Los archivos `02.NN-*` y `07.NN-*` son **subtareas** de US-02 y de US-07, no historias | `US/` | [US-03](US/03-recordatorios.md) |
| **ADR** | Una decisión de arquitectura: contexto, opciones, decisión, consecuencias | [`Decisions/`](Decisions/README.md) | [ADR-12](Decisions/ADR-12.md) |
| **Feature** | Una funcionalidad **implementada**: qué hace, endpoints, esquema, tests, pendientes | [`Features/`](Features/README.md) | [us02](Features/us02-gestion-citas.md) |
| **DT** | Deuda técnica: lo que el sistema no hace y debería, enlazada al párrafo que la originó | [`Deudas/`](Deudas/README.md) | [DT-30](Deudas/DT-30.md) |
| **FD** | Decisión de producto o diseño tomada del lado del frontend que condiciona al backend | [`Frontend-Decisions/`](Frontend-Decisions/README.md) | [FD-06](Frontend-Decisions/FD-06.md) |
| **Q** | Pregunta abierta, para I+D, desarrollo o el arquitecto (las de seguridad) | [`PREGUNTAS-ABIERTAS.md`](PREGUNTAS-ABIERTAS.md) | Q11, Q16 |

> **Tres sentidos de "fase".** (1) **Fase del roadmap** = construcción, lo que significa "fase" en
> casi todo el repo. (2) **Etapa del producto** = los `fase-*.md` de `Descripcion/`; la etapa 3 (MVP)
> equivale a las fases 0, 1 y 2 del roadmap. (3) **Fases internas de un ADR**: ADR-08 (segmento de
> ruta → subdominio) y ADR-09 (pedir hora → modelo de disponibilidad) numeran sus propios pasos; no
> son fases del roadmap.

### Cada documento dice dónde está

Todo ADR, feature, deuda, US y FD lleva bajo el título una línea de navegación:

> **Fase:** … · **Feature:** … · **Plan:** … · **Relacionado:** …

Desde cualquier documento se llega a su fase, y desde la fase a todo lo demás.

### Camino según lo que buscas

| Buscas… | Camino |
|---|---|
| ponerte al día con el proyecto | este README → [ROADMAP § Resumen](ROADMAP.md#resumen) → [Fases/](Fases/README.md) → la guía de la fase en curso |
| entender el perfil, la suscripción y el soporte (en producción desde el 2026-11-01) | [Fase 7](Fases/fase-7-us10-perfil.md) —estado, [release a producción](Fases/fase-7-us10-perfil.md#release-a-producción-2026-11-01) y lo que falta para cerrarla— y la feature [us10-perfil-cuenta](Features/us10-perfil-cuenta.md) |
| entender la respuesta del paciente (en producción desde el 2026-10-17) | [Fase 3](Fases/fase-3-us04-respuesta-paciente.md) —estado, guía de lectura de la implementación y [checklist de salida a producción](Fases/fase-3-us04-respuesta-paciente.md#checklist-de-salida-a-producción)— y la feature [us04-respuesta-paciente](Features/us04-respuesta-paciente.md) |
| entender los recordatorios (lo último en producción) | [Fase 2](Fases/fase-2-us03-recordatorios.md) —guía de lectura del diseño y de la implementación, checklist de salida a producción y [cierre](Fases/fase-2-us03-recordatorios.md#cierre-de-la-fase-2026-10-07)— y la feature [us03-recordatorios](Features/us03-recordatorios.md) |
| qué está desplegado y dónde (staging y production) | [stack § Mapa de entornos](stack-tecnologico.md#mapa-de-entornos) e [Infraestructura en producción](stack-tecnologico.md#infraestructura-en-producción-2026-10-07) |
| qué quedó al cerrar la gestión de citas | [Fase 1 § Cierre](Fases/fase-1-us02-gestion-citas.md#cierre-de-la-fase-resumen) |
| por qué una pieza es como es | la feature → su ADR → las alternativas descartadas del ADR |
| qué riesgo se está aceptando | [Deudas/README § Lo que hay que mirar primero](Deudas/README.md#lo-que-hay-que-mirar-primero) → la deuda |
| qué falta, en lo legal, antes de la primera clínica con pacientes reales | [Cumplimiento § Lo que falta](Cumplimiento/README.md#lo-que-falta-por-prioridad) → la deuda |
| entender los términos del paciente y la prueba de su aceptación (lo último en producción, desde el 2026-11-16) | [ADR-16](Decisions/ADR-16.md) → el plan [US-11](US/11-terminos-paciente.md) → la feature [us11-terminos-paciente](Features/us11-terminos-paciente.md) |
| entender la ficha del paciente y el riesgo de la cita (lo último en producción, desde el 2026-12-04; *antes: «lo que viene», en la rama, sin release*) | las features [us08-ficha-paciente](Features/us08-ficha-paciente.md) y [us0702-riesgo-cita](Features/us0702-riesgo-cita.md) · [Fase 6](Fases/fase-6-us08-ficha.md) → el plan [US-08](US/08-ficha-paciente.md); la [enmienda de ADR-14](Decisions/ADR-14.md#enmienda-2026-12-02-riesgo-de-la-cita-sin-calificar-al-paciente) → el plan [US-07.02](US/07.02-riesgo-cita.md) → [ADR-17](Decisions/ADR-17.md) |
| qué hay que decidir antes de avanzar | [PREGUNTAS-ABIERTAS § Por fase](PREGUNTAS-ABIERTAS.md#por-fase-del-roadmap) |
| de dónde salió un cambio | [TRAZABILIDAD](TRAZABILIDAD.md) (commit → documento, con su fase) |
| qué hizo el frontend | la sección *Contraparte en el frontend* de cada fase |

---

## Contenido

### Carpetas

- **[`Explicado/`](Explicado/index.md)** — el proyecto entero contado en lenguaje simple, para quien
  llega nuevo: producto, arquitectura, ADRs, fases, US, features, deudas, preguntas abiertas, frontend
  y glosario, con un `index.md` que dice en qué orden leerlo. Traduce a los documentos oficiales; si
  no coinciden, manda el oficial.
- **[`Fases/`](Fases/README.md)** — una guía por fase del roadmap: objetivo, estado, orden de lectura,
  cronología commit → documento, decisiones, features, deudas, preguntas, contraparte del frontend y
  dependencias. Es navegación: no reemplaza a ningún documento.
- **[`Descripcion/`](Descripcion/README.md)** — el producto por **etapas**: problema, validación,
  requisitos y alcance del MVP.
- **[`Decisions/`](Decisions/README.md)** — ADRs. Una decisión por documento, con contexto,
  alternativas evaluadas y consecuencias.
- **[`Features/`](Features/README.md)** — una por funcionalidad implementada: qué hace, arquitectura,
  endpoints, esquema y pendientes.
- **[`Deudas/`](Deudas/README.md)** — deudas técnicas, cada una enlazada al párrafo del ADR o feature
  que la originó.
- **[`Cumplimiento/`](Cumplimiento/README.md)** — *(2026-10-31)* el estado del cumplimiento legal (Ley 21.719,
  Ley 19.628 y Ley 20.584): roles, vigencia, lo que Citia ya tiene, lo que falta por prioridad (P1, P2, P3) con sus
  deudas ([DT-51](Deudas/DT-51.md) a [DT-56](Deudas/DT-56.md)) y las preguntas para el abogado. Transversal: no es
  una fase. Sale de un pre-análisis hecho con una IA el 2026-10-30, que **no es un abogado ni una opinión legal**; el
  usuario no tiene abogado.
- **[`Frontend-Decisions/`](Frontend-Decisions/README.md)** — decisiones del frontend (FD-01 a FD-06)
  que afectan al backend.
- **`US/`** — planes de historias de usuario previos a implementar: decisiones y orden de
  construcción, sin código. [US-00](US/00-auth.md) autenticación · [US-06](US/06-epic.md) dashboard ·
  [US-03](US/03-recordatorios.md) recordatorios al paciente (✅ cerrada en producción, 2026-10-07) ·
  [US-04](US/04-respuesta-paciente.md) respuesta del paciente desde el recordatorio (✅ en producción
  desde el 2026-10-17; [ADR-10](Decisions/ADR-10.md) aceptado).
  **Subtareas de US-07** (archivos `07.NN-*`): [US-07.01](US/07.01-registro-hechos.md) registro de hechos
  (✅ **cerrada**: pruebas manuales completas el 2026-11-01, cierre documentado el 2026-11-14; en producción desde el
  2026-10-20, job G1 prendido desde el 2026-10-27; feature
  [us0701-registro-hechos](Features/us0701-registro-hechos.md); [ADR-14](Decisions/ADR-14.md) aceptado en lo que le
  toca; *antes: "pruebas manuales en curso"*). US-07.02 (calificación y riesgo) y US-07.03
  (acciones) aún sin plan y 🚧 **bloqueadas desde el 2026-10-30, plan incluido**, hasta que un abogado revise el
  contexto legal de ADR-14; las decisiones de producto de US-07.02, aprobadas ese mismo día, siguen vigentes.
  *Antes (hasta el bloqueo): "su plan es el siguiente paso".* **2026-12-02:** [US-07.02](US/07.02-riesgo-cita.md)
  pasa a ser **riesgo de la cita** (solo señales de la cita, sin calificar al paciente), desbloqueada e
  implementada ese mismo día en la rama `feature/fase6-ficha-riesgo`; en producción desde el 2026-12-04,
  verificada en production y ✅ **cerrada el 2026-12-12**, con las pruebas de etapas completas y
  [ADR-17](Decisions/ADR-17.md) aceptado ([us0702](Features/us0702-riesgo-cita.md); *antes (2026-12-04 → 2026-12-12):
  «cierre pendiente de las pruebas de etapas»*);
  la calificación pasa a **US-07.04** (espera los términos v2.0) y US-07.03 sigue 🚧.
  [US-08](US/08-ficha-paciente.md) ficha del paciente, **reducida** (sin notas ni lista; corrección de un cierre y citas
  sin cerrar; en producción desde el 2026-12-04, verificada en production y ✅ **cerrada el 2026-12-12**, con US-07.02;
  entrega 1 antes de US-07.02;
  [us08](Features/us08-ficha-paciente.md); *antes (2026-12-02 → 2026-12-04): 🔶 implementada en la rama
  `feature/fase6-ficha-riesgo`, sin release; antes ese día: en diseño*). El frontend salió ~5 minutos antes que el
  backend ([incidente](Features/us0702-riesgo-cita.md#incidente-el-frontend-salió-primero)).
  [US-10](US/10-perfil-cuenta.md) perfil, suscripción y soporte (✅ en producción desde el 2026-11-01, cierre pendiente
  de las pruebas manuales; Q18 y Q19 respondidas el 2026-11-14 y `SOPORTE_CORREO_DESTINO` en production desde el
  2026-11-17; [ADR-15](Decisions/ADR-15.md) aceptado; feature
  [us10-perfil-cuenta](Features/us10-perfil-cuenta.md); *antes: implementada, en `develop` con el release a `main`
  abierto (2026-11-01); en diseño desde el 2026-10-31*).
  [US-11](US/11-terminos-paciente.md) términos de uso y aviso de privacidad del paciente, transversal de
  [Cumplimiento](Cumplimiento/README.md) (✅ en producción desde el 2026-11-16 y verificada en production el
  2026-11-20; [ADR-16](Decisions/ADR-16.md) aceptado; feature
  [us11-terminos-paciente](Features/us11-terminos-paciente.md); *antes: 🔶 implementada en la rama, sin release,
  el 2026-11-14*).
  **Subtareas de US-02** (archivos `02.NN-*`, no son historias propias):
  [US-02.07](US/02.07-paciente-reagenda-cancela.md) el paciente cancela o pide reagendar (⏸ aplazada
  fuera de la v1; 🔀 **absorbida por US-04** el 2026-10-14, en la
  [Fase 3](Fases/fase-3-us04-respuesta-paciente.md)) · [US-02.08](US/02.08-voucher-cita.md) voucher de la
  cita para el profesional (✅ implementada). US-02.09 (el dashboard refleja los cambios, ✅
  implementada) es solo de frontend y vive en `citia-frontend/context/us/`.

### Archivos sueltos

- **[`ROADMAP.md`](ROADMAP.md)** — orden, dependencias y estado real de cada fase. Fuente única del
  estado.
- **[`rf.md`](rf.md)** — requisitos funcionales. Fuente única.
- **[`rnf.md`](rnf.md)** — requisitos no funcionales. Fuente única.
- **[`rules.md`](rules.md)** — reglas transversales de código.
- **[`stack-tecnologico.md`](stack-tecnologico.md)** — stack, despliegue, mapa de entornos (staging y
  production) e infraestructura en producción.
- **[`PREGUNTAS-ABIERTAS.md`](PREGUNTAS-ABIERTAS.md)** — diecinueve preguntas repartidas por rol (I+D,
  desarrollo, arquitecto) con el entregable esperado de cada una: las once que bloqueaban el MVP (Q1, Q4,
  Q6 en su mecanismo y Q11 ya respondidas), cuatro que dejó la implementación de la Fase 2 (Q12–Q15, no
  bloquean), dos de seguridad para el arquitecto (Q16 y Q17) y dos del diseño de la Fase 7 (Q18 y Q19,
  2026-10-31).
- **[`TRAZABILIDAD.md`](TRAZABILIDAD.md)** — matriz commit ↔ documentación, con la fase de cada commit.

---

## Estado, de un vistazo

*(Actualizado el 2026-10-07; la Fase 3, el 2026-10-18, tras su release del 2026-10-17; la fila de la Fase 5, el
2026-10-30 y el 2026-11-14 (US-07.01 cerrada); la de la Fase 7, el 2026-10-31 y el 2026-11-01, también después de su release, y el 2026-11-20 (Q18 y Q19); la de US-11, el 2026-11-20. Fuente:
[ROADMAP § Resumen](ROADMAP.md#resumen).)*

**El MVP está en producción.** Alcance: dashboard de citas (Fase 0) · gestión de citas (Fase 1) ·
**recordatorios al paciente** (Fase 2). Release a `main` el 2026-10-06 en los dos repos; la Fase 2 se cerró
el 2026-10-07, cuando tres recordatorios reales llegaron a la bandeja de entrada y el voucher los mostró
*Entregado*. La calificación de asistencia (scoring, Fase 5) pasó a la v2 el 2026-09-30
([etapa 3 del producto](Descripcion/fase-3-mvp.md)). Fuera del MVP, la **Fase 3** (respuesta del paciente)
está en producción desde el 2026-10-17.

| Fase | Estado |
|---|---|
| [Fundaciones](Fases/fase-base-fundaciones.md) — registro, login, infraestructura | ✅ cerrada · en producción |
| [Fase 0](Fases/fase-0-us06-dashboard.md) — US-06 dashboard | ✅ cerrada (2026-09-28) · sin mock desde el 2026-10-05 · en producción |
| [Fase 1](Fases/fase-1-us02-gestion-citas.md) — US-02 gestión de citas | ✅ cerrada (2026-09-28) · en producción · US-02.07 absorbida por US-04 (Fase 3) |
| [Fase 2](Fases/fase-2-us03-recordatorios.md) — US-03 recordatorios | ✅ **cerrada en producción (2026-10-07)** · [pendientes posteriores](Fases/fase-2-us03-recordatorios.md#pendientes-posteriores) |
| [Fase 3](Fases/fase-3-us04-respuesta-paciente.md) — US-04 respuesta del paciente | ✅ **en producción (2026-10-17)** · cierre pendiente de las pruebas manuales · [us04](Features/us04-respuesta-paciente.md) · fuera del MVP |
| [Fase 4](Fases/fase-4-us05-alertas.md) — US-05 alertas | 🔶 en curso (2026-12-27): entrega 1a en producción, 2 construida sin publicar · [us05](Features/us05-alertas.md) · [plan](US/05-alertas-profesional.md) · [ADR-19](Decisions/ADR-19.md) · fuera del MVP |
| [Fase 5](Fases/fase-5-us07-scoring.md) — US-07 scoring | **(2026-12-12)** 🔶 US-07.01 ✅ cerrada · **US-07.02 · riesgo de la cita: ✅ cerrada (2026-12-12)**: en producción desde el 2026-12-04, verificada en production, pruebas de etapas completas ([feature](Features/us0702-riesgo-cita.md); *antes (2026-12-04 → 2026-12-12): en producción, cierre pendiente de las pruebas de etapas; antes (2026-12-02): implementada en la rama `feature/fase6-ficha-riesgo`, sin release; antes ese día: desbloqueada y en diseño*) ([plan](US/07.02-riesgo-cita.md), [enmienda de ADR-14](Decisions/ADR-14.md#enmienda-2026-12-02-riesgo-de-la-cita-sin-calificar-al-paciente), [ADR-17](Decisions/ADR-17.md) aceptado el 2026-12-12; *antes: propuesto*), entrega 2, después de US-08 · US-07.04 · calificación del paciente ⬜, espera los términos v2.0 · US-07.03 🚧 · *antes (2026-11-14 → 2026-12-02):* 🔶 US-07.01 (registro de hechos) ✅ **cerrada** (pruebas manuales completas el 2026-11-01, cierre documentado el 2026-11-14; [us0701](Features/us0701-registro-hechos.md)); en producción desde el 2026-10-20, antes que la Fase 4; job G1 prendido el 2026-10-27 · US-07.02 y US-07.03 🚧 bloqueadas desde el 2026-10-30, plan incluido (siguen en la v2), con las decisiones de producto de US-07.02 aprobadas ese día y vigentes · nada más que construir mientras dure el bloqueo · *antes (2026-10-30 → 2026-11-14): pruebas manuales en curso; siguiente: cerrar US-07.01 · antes: ⏸ v2 (siguiente: el plan de US-07.02)* |
| [Fase 6](Fases/fase-6-us08-ficha.md) — US-08 ficha del paciente (reducida) | ✅ **cerrada (2026-12-12)** · en producción desde el 2026-12-04, verificada en production · *antes (2026-12-04 → 2026-12-12): cierre pendiente de las pruebas de etapas; antes: 🔶 implementada en la rama `feature/fase6-ficha-riesgo`, sin release (2026-12-02); antes ese día: en diseño* · ficha sin notas ni lista, corrección de un cierre en 7 días, citas sin cerrar ([DT-47](Deudas/DT-47.md), [DT-48](Deudas/DT-48.md), cerradas con el release del 2026-12-04; *antes: «resueltas en código; se cierran con el release»*) · [feature](Features/us08-ficha-paciente.md) · [plan](US/08-ficha-paciente.md) · entrega 1 de `feature/fase6-ficha-riesgo` · contrae [DT-64](Deudas/DT-64.md) (abierta desde el release; *antes: prevista*) · *antes: "Fase 6 y US-09 · ⬜ sin diseño", en `Fases/fases-6-us09-sin-diseno.md`* |
| [US-09](Fases/us09-sin-definir.md) | ⬜ sin definir |
| [Fase 7](Fases/fase-7-us10-perfil.md) — US-10 perfil, suscripción y soporte | ✅ **en producción (2026-11-01)** · cierre pendiente de las pruebas manuales · Q18 y Q19 respondidas (2026-11-14); `SOPORTE_CORREO_DESTINO` en production desde el 2026-11-17 · [us10](Features/us10-perfil-cuenta.md) · [ADR-15](Decisions/ADR-15.md) aceptado · [plan](US/10-perfil-cuenta.md) · *antes: cierre pendiente también de Q18/Q19; 🔶 implementada, en `develop` con el release a `main` abierto (2026-11-01); 🔶 en diseño (2026-10-31); ⬜ sin diseño* |
| — US-11 términos del paciente (transversal: [Cumplimiento](Cumplimiento/README.md)) | ✅ **en producción (2026-11-16)** · verificada en production (2026-11-20) · [us11](Features/us11-terminos-paciente.md) · [ADR-16](Decisions/ADR-16.md) aceptado · [plan](US/11-terminos-paciente.md) |
| — US-12 horario de atención (transversal) | ✅ en producción desde el 2026-12-23, sin verificar allí · [us12](Features/us12-horario-atencion.md) · [ADR-18](Decisions/ADR-18.md) aceptado |

**Entornos** ([mapa](stack-tecnologico.md#mapa-de-entornos)): `develop` → **staging** (Railway +
`citia-staging.netlify.app`, correo simulado con `registro`) · `main` → **production** (Railway +
`app.citiahealth.cl`, correo real por Resend desde `notificaciones.citiahealth.cl`, Better Stack).

**En producción** (`main`): alta de organización y administrador · login (con `tenantSlug` y
`tenantNombre`) · dashboard con datos reales · **gestión de citas completa** (agendar, editar, reagendar,
cancelar, confirmar, asistencia e inasistencia desde el voucher, bitácora) · agenda semanal · aviso de
solapamiento ([ADR-11](Decisions/ADR-11.md)) · solicitudes públicas de hora y su bandeja · **recordatorios
por correo** con Resend sobre un **outbox** transaccional y un **planificador** en Postgres, con estado por
cita en el voucher y configuración por profesional · correo del paciente obligatorio y
`PATCH /api/pacientes/:id` · logs JSON, `GET /api/health`, latidos y validación estricta del entorno. Ver
[us03-recordatorios](Features/us03-recordatorios.md#en-producción-2026-10-07). **Desde el 2026-10-17:** el
paciente **confirma, cancela o pide otra hora** desde el enlace de su recordatorio (página `/cita`), el
profesional ve quién confirmó o canceló e invalida el enlace desde el voucher, la bandeja recibe las peticiones
de otra hora, y hay **límite de tasa** en el login, el registro, la solicitud pública y el portal. Ver
[us04-respuesta-paciente](Features/us04-respuesta-paciente.md). **Desde el 2026-11-01:** el profesional ve y corrige
su perfil, cambia su contraseña (lo que **corta sus demás sesiones**), el administrador ve la suscripción en lectura y
cualquier usuario con sesión escribe a soporte; desde el 2026-11-17 esos mensajes llegan a `soporte@citiahealth.cl`
(*antes: sin `SOPORTE_CORREO_DESTINO`, se guardaban y esperaban en `pendiente`*). Ver
[us10-perfil-cuenta](Features/us10-perfil-cuenta.md). **Desde el 2026-11-16:** los **términos del paciente** en
`/terminos` (versión 1.0); el formulario público y el modal *Nueva cita* exigen la casilla, la tarjeta de `/cita` pide
aceptar a quien no lo ha hecho, y cada aceptación queda registrada con su versión, su hora y su vía. Ver
[us11-terminos-paciente](Features/us11-terminos-paciente.md).

**Lo siguiente:**

1. **Cerrar la Fase 3 — US-04, respuesta del paciente** (✅ en producción desde el 2026-10-17: backend
   PR #7, frontend PR #8): el paciente confirma, cancela o pide otra hora desde el enlace del recordatorio, y
   la fase trajo además el límite de tasa ([DT-18](Deudas/DT-18.md)). Lo que existe está en
   [us04-respuesta-paciente](Features/us04-respuesta-paciente.md). Para cerrarla faltan, del correo real, el
   escáner de Outlook (el botón, la página, cancelar desde el enlace y el escáner de Gmail ya se comprobaron el
   2026-10-28 y el 2026-11-01, y confirmar desde el enlace, el 2026-11-19), la prueba de `trust proxy` en production (la IP real
   detrás del proxy de Railway) y, en el frontend, `ENLACE_PUBLICO_LISTO = true`
   ([checklist](Fases/fase-3-us04-respuesta-paciente.md#checklist-de-salida-a-producción)). El release tuvo
   un corte de ~9 minutos ([incidente](Fases/fase-3-us04-respuesta-paciente.md#incidente-production-caído-9-minutos)).
2. **Cerrar [DT-40](Deudas/DT-40.md)**: con `MENSAJERIA_ADAPTADOR=registro`, los recordatorios quedan
   "Enviado" sin enviarse. Pasó en producción con variables copiadas de staging y se repite con solo
   volver a copiarlas.
3. **La fuente de logs de Better Stack** ([DT-19](Deudas/DT-19.md)): sin ella, la alerta de tasa de fallo
   (RNF-03) y las de cuota quedan en los logs de Railway y no le llegan a nadie.
4. **Pendientes operativos menores:** registro DMARC ([DT-41](Deudas/DT-41.md)), Resend en staging,
   redirigir el dominio raíz y `www` a `app.citiahealth.cl`, confirmar "App Sleeping" y el `FRONTEND_URL`
   de staging ([lista](ROADMAP.md#pendientes-posteriores-al-cierre)).
5. **Consentimiento sin revisar, con fecha** ([DT-16](Deudas/DT-16.md)): riesgo aceptado hasta que entre en
   vigor la Ley 21.719 (prevista para el 2026-12-01). La política ya existe y está apagada. *(2026-11-20:
   [US-11](US/11-terminos-paciente.md) —el texto para el paciente y la prueba de su aceptación— está en producción desde
   el 2026-11-16 y cierra la parte (2) de DT-16. La política sigue apagada. Antes (2026-11-14): «implementada en la
   rama, espera su release».)*
6. **Cuatro decisiones del usuario**, ninguna bloqueante:
   [Q12–Q15](PREGUNTAS-ABIERTAS.md#fase-2--decisiones-pendientes-tras-implementar-2026-10-04).

> *Antes (2026-10-04):* lo más urgente eran los prerrequisitos operativos y el merge conjunto de los dos PR
> de la Fase 2; los dos quedaron hechos. La pérdida de la asistencia real ([DT-30](Deudas/DT-30.md)) quedó
> **mitigada** el 2026-10-05: el voucher ya la registra; lo anterior a esa fecha no se recupera.
