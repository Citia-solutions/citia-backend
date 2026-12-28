# Índice de Features

Cada feature documenta una funcionalidad implementada: qué hace, su arquitectura hexagonal,
endpoints, esquema de BD, decisiones y pendientes. Alineadas con los commits (ver
[`../TRAZABILIDAD.md`](../TRAZABILIDAD.md)). Para leerlas junto con sus ADRs, deudas y commits, entra
por su fase en [`../Fases/`](../Fases/README.md).

*(Estados actualizados el 2026-10-07; la Fase 3, el 2026-10-18, tras su release del 2026-10-17; la Fase 7, el
2026-11-01, tras su release de ese día; US-07.01, el 2026-11-14, al cerrarla; US-11, el 2026-11-14, implementada en
su rama, sin release, y el 2026-11-20, en producción desde el 2026-11-16 y verificada; US-08 y US-07.02, el 2026-12-02,
implementadas en `feature/fase6-ficha-riesgo`, sin release, y el 2026-12-07, en producción desde el 2026-12-04 y
verificadas.)*

## Implementadas

| Feature | US / Tipo | Estado | Fase | ADRs | Commits clave |
|---------|-----------|--------|------|------|---------------|
| [us00a-registro-inicial](us00a-registro-inicial.md) | US-00a (signup) | ✅ Implementado + atomicidad | [Fundaciones](../Fases/fase-base-fundaciones.md) | 00,01,02,03,**06** | `ce7d99e`,`718fe1f`,`2ee856f`,`d4fa476` |
| [us00b-login](us00b-login.md) | US-00b (login JWT) | ✅ Implementado · `tenantSlug` en la respuesta desde 2026-09-28 · `tenantNombre` desde 2026-10-05 (`173d6b6`) | [Fundaciones](../Fases/fase-base-fundaciones.md) | 01,02,03 | `45198c3`,`c911bce`,`7635645` |
| [infra-contenedores](infra-contenedores.md) | Infra (Docker + tooling) | ✅ Implementado + seed demo · Fase 2 (en producción desde 2026-10-06): pino, health, latidos, validación de entorno, CORS por lista, planificador · Fase 3 (en producción desde 2026-10-17): límite de tasa, `trust proxy`, `ENLACE_CITA_CLAVE` (`c757e0e`) | [Fundaciones](../Fases/fase-base-fundaciones.md) | **05** | `b8cac2a`,`df53128`,`0e54f0b`,`f200557`,`a6b0a63` |
| [us06-dashboard-citas](us06-dashboard-citas.md) | US-06 (dashboard) | ✅ Cerrada (2026-09-28): conectada al front y probada contra Postgres · el frontend quitó el mock de métricas (2026-10-05) | [Fase 0](../Fases/fase-0-us06-dashboard.md) | 04,**07**,01,02 | `e592d74`,`9ab2bec`,`08dad63` |
| [us02-gestion-citas](us02-gestion-citas.md) | US-02 (gestión de citas) | ✅ Cerrada (2026-09-28): release 1, vía pública, voucher, agenda, bandeja y solapamiento · US-02.07 ⏸, absorbida por US-04 (ver [us04](us04-respuesta-paciente.md)) | [Fase 1](../Fases/fase-1-us02-gestion-citas.md) | **09**,**11**,04,08,06,02 · 10 (aceptado; lo implementa us04) | `f2a7dff`,`e1253c3`,`2877b13`,`9140bc3`,`e06862a` |
| [us03-recordatorios](us03-recordatorios.md) | US-03 (recordatorios por correo) + outbox, planificador y observabilidad | ✅ **En producción** (release 2026-10-06) · verificada con un correo real (2026-10-07) · [§ En producción](us03-recordatorios.md#en-producción-2026-10-07) | [Fase 2](../Fases/fase-2-us03-recordatorios.md) | **12**,**13**,02 (nota),04,06,07,09 | `f95b637`,`a37f175`,`f2d80aa`,`a13d80a`,`f719c66`,`a938f9d` |
| [us04-respuesta-paciente](us04-respuesta-paciente.md) | US-04 (+ US-02.07) · RF-07: el paciente confirma, cancela o pide otra hora desde el enlace del recordatorio + límite de tasa | ✅ **En producción** (release 2026-10-17) · [desviaciones del contrato](us04-respuesta-paciente.md#desviaciones-del-contrato-y-decisiones-tomadas-al-implementar) | [Fase 3](../Fases/fase-3-us04-respuesta-paciente.md) | **10**,13 (nota),12,09,04,06,02 | `c757e0e`,`4d3d88f`,`92b8020`,`143c8fb` (merge `ce0c533`) |
| [us0701-registro-hechos](us0701-registro-hechos.md) | US-07.01 · primera parte de US-07 (RF-08): asistencia sobre citas `pendiente` con la guarda de la hora, quién pidió cada cancelación o reagendamiento, origen de la cita, primera apertura del enlace y job G1 de cierre por `ghosting` | ✅ **Cerrada** (2026-11-14; pruebas manuales completas el 2026-11-01) · en producción desde 2026-10-20 · job G1 prendido desde 2026-10-27 · la calificación (US-07.02) 🚧 bloqueada | [Fase 5](../Fases/fase-5-us07-scoring.md) | **14**,04 (extendido),12,10,09,07,02 | `1545ad7`,`f123617`,`8a7953b` (release `313a506`) |
| [us10-perfil-cuenta](us10-perfil-cuenta.md) | US-10 · RF-04: perfil editable, cambio de contraseña con corte de las demás sesiones, suscripción en lectura (solo el administrador) y mensajes a soporte con su propio envío | ✅ **En producción** (release 2026-11-01) · cierre pendiente de las pruebas manuales y de Q18/Q19 · sin `SOPORTE_CORREO_DESTINO` en production: los mensajes esperan en `pendiente` · [desviaciones del contrato](us10-perfil-cuenta.md#desviaciones-del-contrato) | [Fase 7](../Fases/fase-7-us10-perfil.md) | **15**,01 (extendido),12,13,03,06,02 | `a2058aa`,`35aec28`,`fcfeac3`,`c090105` (release `cd659c1`) |
| [us11-terminos-paciente](us11-terminos-paciente.md) | US-11 · RNF-02, cumplimiento P1: texto 1.0 en `/terminos`, prueba de la aceptación en `aceptaciones_terminos` (formulario, enlace de la cita y profesional), el backend rechaza `consentimiento: false` y tarjeta no bloqueante en `/cita` | ✅ **En producción desde el 2026-11-16** ([release](us11-terminos-paciente.md#release-2026-11-16): frontend primero) · [verificada en production](us11-terminos-paciente.md#verificación-en-production-2026-11-17--2026-11-20) (2026-11-17 → 2026-11-20) · unitarios, integración y e2e en verde · *antes: 🔶 implementada en la rama, sin release (2026-11-14)* | — (transversal: [Cumplimiento](../Cumplimiento/README.md)) | **16**,09 (matiz §3),10,06,02 | `92a1f36`,`bdeb1aa`,`894b96c`,`1d00f9e`,`fc3a83f`,`305dea5`,`66e54bc` · `7aaec66` (a `develop`) · `8738b98` (a producción) |
| [us08-ficha-paciente](us08-ficha-paciente.md) | US-08 reducida · RF-01: ficha del paciente desde el voucher (contacto, dos contadores de 12 meses, historial de a 20), corrección de un cierre en 7 días ([DT-48](../Deudas/DT-48.md)), citas pasadas sin cerrar, historial de la cita sin ids internos y la bitácora con `clock_timestamp()` ([DT-47](../Deudas/DT-47.md)) | ✅ **Cerrada (2026-12-12)**, con US-07.02 · en producción desde el 2026-12-04 ([release](us08-ficha-paciente.md#release-2026-12-04): el frontend salió primero) · [verificada en production](us08-ficha-paciente.md#verificación-en-production-2026-12-04) (2026-12-04) · *antes (2026-12-04 → 2026-12-12): cierre pendiente de las pruebas de etapas; antes: 🔶 implementada en la rama, sin release (2026-12-02)* · [desviaciones del contrato](us08-ficha-paciente.md#desviaciones-del-contrato) | [Fase 6](../Fases/fase-6-us08-ficha.md) | **14** (enmienda E9–E11),04 §2,17,02,07 | `a2bc366`,`6efc28d`,`cba39c0` · merge `1e2b982`, release `dddaba1` · frontend `b6bf759` |
| [us0702-riesgo-cita](us0702-riesgo-cita.md) | US-07.02 · RF-08: riesgo de la cita sin calificar al paciente — módulo `riesgo` con seis reglas, `GET /api/riesgo/citas`, la foto `evaluaciones_riesgo` cada 15 min (tarea `riesgo.evaluacion`), `RIESGO_CITA_ACTIVO` (prendido) y ADR-17 como test (`src/lectores-sql.spec.ts`) | ✅ **Cerrada (2026-12-12)** · en producción desde el 2026-12-04, prendida ([release](us0702-riesgo-cita.md#release-2026-12-04) e [incidente](us0702-riesgo-cita.md#incidente-el-frontend-salió-primero)) · [verificada en production](us0702-riesgo-cita.md#verificación-en-production-2026-12-04) (2026-12-04) · [pruebas de etapas](us0702-riesgo-cita.md#pruebas-de-etapas-de-ausencia-en-production-2026-12-07) completas (2026-12-07 → 2026-12-12) · ADR-17 aceptado (2026-12-12) · *antes (2026-12-04 → 2026-12-12): cierre pendiente de las pruebas de etapas, ADR-17 propuesto; antes: 🔶 implementada en la rama, sin release (2026-12-02)* · [desviaciones del contrato](us0702-riesgo-cita.md#desviaciones-del-contrato) | [Fase 5](../Fases/fase-5-us07-scoring.md) (entrega 2 de la rama de la Fase 6) | **14** (§5.b y enmienda E1, E4–E8, E11),**17**,12,02 | `9daab20`,`d461e2c`,`05669ac`,`aea5103` · merge `1e2b982`, release `dddaba1` · frontend `97f3f97` |
| [us12-horario-atencion](us12-horario-atencion.md) | US-12: horario de atención por día (semana habitual más días distintos en semanas concretas), validado en la vía pública y con aviso al profesional | ✅ en producción desde el 2026-12-23, sin verificar allí · copiar una semana a las siguientes, desde el 2026-12-25 | — (transversal) | [18](../Decisions/ADR-18.md) | `9d827e2`, `7714635`, `de26120`, `9c12e87` |
| [us05-alertas](us05-alertas.md) | US-05 (RF-05): alertas al profesional por lo que hacen sus pacientes. Entrega 1a: campana con contador e historial. Entrega 2: web push y sonido propio | 🔶 entrega 1a en producción desde el 2026-12-27 · 2 construida, sin publicar · faltan 1b, 3a y 3b | [Fase 4](../Fases/fase-4-us05-alertas.md) | [19](../Decisions/ADR-19.md) | — |
| [registrar-usuario](registrar-usuario.md) | ⛔ DESUSO | Superseded por us00a | [Fundaciones](../Fases/fase-base-fundaciones.md) (histórico) | — | (histórico) |

## Diseñadas, sin implementar

No tienen documento de feature todavía: se crea al construirlas. Mientras tanto, su punto de entrada
es la fase.

Ninguna por ahora. *(La única que había, la respuesta del paciente de la Fase 3, pasó a
[us04-respuesta-paciente](us04-respuesta-paciente.md) el 2026-10-15.)*

## Notas

- **`registrar-usuario.md`** se conserva solo como puntero histórico (diseño antiguo en inglés que
  ya no existe en el código). No usar como referencia.
- **`us03-recordatorios.md`** (2026-10-04) pasó de *Diseñadas* a *Implementadas*: describe el código de
  la rama `feature/fase2-recordatorios`, en `develop` desde el 2026-10-04 y en producción desde el
  2026-10-06; su sección *En producción* (2026-10-07) dice cómo está configurada en cada entorno. Cubre también la
  infraestructura transversal que estrenó (outbox, planificador, observabilidad); `infra-contenedores`
  solo resume esa parte y enlaza aquí.
- **`us04-respuesta-paciente.md`** (2026-10-15) describe el código de la rama
  `feature/fase3-respuesta-paciente`, en `develop` desde el 2026-10-15 (PR #6) y **en producción desde el
  2026-10-17** (release `05bae58`). Cubre
  también lo que la fase cambió en features existentes —el actor en los hechos de cita, `confirmadaPor` /
  `canceladaPor` en el voucher, la bandeja con peticiones de otra hora y el límite de tasa del login, el
  registro y la solicitud pública—: `us02`, `us00a` y `us00b` no se reescribieron; esos cambios se leen
  aquí.
- **`us10-perfil-cuenta.md`** (2026-11-01) describe el código de la rama `feature/fase7-perfil-cuenta`, que llegó a
  `develop` por fast-forward, sin PR, y está **en producción desde el 2026-11-01** (release `cd659c1`, PR #15). Se creó
  después del release, con los hashes. Cubre también lo que la fase cambió en `auth` (la estrategia JWT consulta el
  corte de sesiones en cada petición, `FirmaJwtModule`) y en `tenant`: `us00a` y `us00b` no se reescribieron.
- **`us0701-registro-hechos.md`** (2026-11-14) describe el código de la rama `feature/fase5-registro-hechos`, en
  `develop` desde el 2026-10-20 (PR #12) y **en producción desde ese mismo día** (release `313a506`, PR #13), con el job
  G1 prendido desde el 2026-10-27. Se creó al cerrar US-07.01, con las pruebas manuales completas el 2026-11-01. Cubre
  también lo que US-07.01 cambió en `portal-paciente` (la primera apertura) y en `solicitud` (`origen` y `pedidoPor` al
  aceptar): `us02` y `us04` no se reescribieron. *(Antes: "US-07.01 (Fase 5, en producción desde el 2026-10-20)
  todavía no tiene feature: se crea al cerrarla. Mientras tanto, lo construido está en ADR-14 y en su plan
  US-07.01".)*
- **`us11-terminos-paciente.md`** (2026-11-14) describe el código de la rama `feature/terminos-paciente`, **sin merge
  ni release**. Se creó antes del release, a diferencia de las otras, porque la implementación quedó verificada en
  local y su release depende de pasos manuales (frontend primero, la fecha del texto, el correo de soporte). Cubre
  también lo que US-11 cambió en `cita` (el alta manual), `solicitud` (formulario y bandeja) y `portal-paciente`
  (`/cita`): `us02` y `us04` no se reescribieron. Al salir el release, su estado y la sección *Release* se actualizan.
- **`us08-ficha-paciente.md` y `us0702-riesgo-cita.md`** (2026-12-02) describen el código de la rama
  `feature/fase6-ficha-riesgo`, **sin PR ni release**: entrega 1 (US-08, Fase 6) y entrega 2 (US-07.02, Fase 5) de la
  misma rama. Se crearon antes del release, como `us11`, con los resultados de la corrida completa (3016 unitarios, 400
  de integración y 494 e2e). US-08 cubre también lo que cambió en el voucher (`corregibleHasta`, `corregirCierre`) y en
  el historial de la cita: `us02` y `us0701` no se reescribieron. El frontend tiene sus propios documentos
  (`citia-frontend/context/Features/ficha-paciente.md` y `riesgo-cita.md`). Al salir el release, su estado se actualiza.
  *(2026-12-07: actualizadas tras el release del 2026-12-04, con sus secciones *Release* y *Verificación manual*; la de
  `us0702` guarda además el incidente de orden y las pruebas de etapas de ausencia, con todas las reglas probadas al 2026-12-12.)*
  *(2026-12-12: las dos, ✅ **cerradas** por el usuario, con ADR-17 aceptado.)*
- Las features de US futuras (RF-01/02/04/05/08) aún no tienen doc porque no están
  implementadas ni diseñadas. Su estado vive en el [ROADMAP](../ROADMAP.md) y en
  [`../Fases/`](../Fases/README.md).
- **`us02-gestion-citas.md`** cubre las dos vías de entrada (el botón del profesional y el enlace
  público del paciente) porque comparten el mismo agregado y el mismo resolver-o-crear por RUT.
  Separarlas habría duplicado la mitad del documento. Varias secciones conservan el estado del
  2026-09-25 ("sin implementar"); la nota de su cabecera explica cuál es el vigente.
