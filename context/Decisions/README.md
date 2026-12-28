# Índice de ADRs (Architecture Decision Records)

Registro de decisiones de arquitectura de citia-backend. Cada ADR captura **una** decisión: su
contexto, las opciones evaluadas, la decisión tomada y sus consecuencias.

*(Estados y commits revisados el 2026-10-04: ADR-12 y ADR-13 implementados en la rama `feature/fase2-recordatorios`; nota en ADR-02. 2026-10-07: los dos, **en producción** desde el release `c057ade` del 2026-10-06. 2026-10-15: ADR-10 implementado y mergeado a `develop` (`ce0c533`); 2026-10-17: en producción (`05bae58`). 2026-10-30: ADR-14 en producción en lo que toca a US-07.01 (`313a506`) y con las decisiones de producto de US-07.02 aprobadas; nota en ADR-04; ese mismo día US-07.02 y US-07.03 quedan 🚧 bloqueadas, plan incluido. 2026-10-31: ADR-15 (Fase 7) **propuesto** y aceptado ese mismo día, con notas en DT-01, DT-02 y DT-03; 2026-11-01: implementado, con sus notas de implementación, y **en producción** ese mismo día (`cd659c1`). 2026-11-14: ADR-16 (US-11, términos del paciente) **propuesto**, aceptado ese mismo día e **implementado en la rama `feature/terminos-paciente`**, sin release; 2026-11-16: **en producción** (`8738b98`), verificado en production el 2026-11-20. 2026-12-02: **enmienda de ADR-14** (riesgo de la cita sin calificar al paciente; US-07.02 desbloqueada y en diseño, la calificación pasa a US-07.04) y **ADR-17 propuesto** (lectores SQL de solo lectura sobre tablas de otro módulo), sin implementar, en la rama `feature/fase6-ficha-riesgo`; ese mismo día, más tarde, **implementados en esa rama, sin
release** ([us08](../Features/us08-ficha-paciente.md), [us0702](../Features/us0702-riesgo-cita.md)); ADR-17 sigue propuesto. 2026-12-07: los dos, **en producción desde el 2026-12-04** (release `dddaba1`, PR #28); ADR-17 sigue propuesto. 2026-12-12: **ADR-17 aceptado** por el usuario ([Q20](../PREGUNTAS-ABIERTAS.md#q20--aceptar-adr-17)), al cerrar US-07.02 y US-08; con eso se cierra [DT-50](../Deudas/DT-50.md). La columna **Fase** enlaza a la guía de lectura de cada
fase del roadmap, en [`../Fases/`](../Fases/README.md).)*

| ADR | Título | Estado | Fecha | Fase | Commits |
|-----|--------|--------|-------|------|---------|
| [ADR-00](ADR-00.md) | TypeORM como ORM definitivo (`synchronize:false`, migraciones versionadas) | Aceptado | 2026-06-22 | [Fundaciones](../Fases/fase-base-fundaciones.md) | `389eb81`, `b8cac2a` |
| [ADR-01](ADR-01.md) | Autenticación con Passport.js + JWT (tenantId del token) | Aceptado · Implementado | 2026-06-22 | [Fundaciones](../Fases/fase-base-fundaciones.md) | `45198c3`, `346a034` |
| [ADR-02](ADR-02.md) | Convenciones: español + arquitectura hexagonal | Aceptado · el `grep` del §4 se reemplazó por `src/arquitectura.spec.ts` (2026-10-04) · deuda de imports en [DT-31](../Deudas/DT-31.md) | 2026-06-22 | [Fundaciones](../Fases/fase-base-fundaciones.md) (transversal) | `718fe1f`, `a938f9d` (check como test) |
| [ADR-03](ADR-03.md) | Login multi-tenant por `tenantSlug` | Aceptado | 2026-06-22 | [Fundaciones](../Fases/fase-base-fundaciones.md) | `195431b`, `cfa35f3` |
| [ADR-04](ADR-04.md) | Modelo de Cita: máquina de estados en el dominio + estado materializado | Aceptado · mecanismo del §4 (BullMQ) reemplazado por ADR-12 · §2 extendido por ADR-14 (2026-10-19), con una excepción a "de un terminal no se sale" (2026-10-30) | 2026-06-30 | [Fase 0](../Fases/fase-0-us06-dashboard.md) · toca 1, 2 y 5 | `e592d74`, `77523c9`, `ab30bb7` (nota) |
| [ADR-05](ADR-05.md) | Contenedorización Docker multi-stage + migraciones en el arranque | Aceptado · Implementado | 2026-06-22 | [Fundaciones](../Fases/fase-base-fundaciones.md) | `b8cac2a`, `df53128`, `0e54f0b`, `77a97c9`, `b623b6a` |
| [ADR-06](ADR-06.md) | Atomicidad del registro: puerto `TransactionRunner` con contexto opaco | Aceptado · Implementado | 2026-06-23 | [Fundaciones](../Fases/fase-base-fundaciones.md) · reutilizado en 1 y 2 | `d4fa476`, `f573485` |
| [ADR-07](ADR-07.md) | Día y hora del dashboard en la zona de la clínica (DST-safe con `Intl`) | Aceptado · Implementado | 2026-07-06 | [Fase 0](../Fases/fase-0-us06-dashboard.md) | `08dad63`, `717800e` (rangos) |
| [ADR-08](ADR-08.md) | El tenant sale del body del login y pasa a la URL (puerto `TenantResolver`) | **Propuesto** · sin implementar en el login · su fase 1 la usa la ruta pública | 2026-08-16 | [Fundaciones](../Fases/fase-base-fundaciones.md) · [Fase 1](../Fases/fase-1-us02-gestion-citas.md) | `bfeada0` (doc), `e1253c3` (fase 1 en la ruta pública) |
| [ADR-09](ADR-09.md) | Gestión de citas: `SolicitudCita` como agregado aparte, RUT como identidad del paciente, reagendar con bitácora | Aceptado · **implementado** (release 1, vía pública y bandeja) · límite de tasa: aceptado sin límite (2026-09-29), en producción con la Fase 3 (2026-10-17, DT-18) | 2026-08-23 | [Fase 1](../Fases/fase-1-us02-gestion-citas.md) | `f2a7dff`, `e1253c3`, `e06862a` |
| [ADR-10](ADR-10.md) | Enlace por cita para el paciente (US-04 + US-02.07): token HMAC recalculable, uno por cita, nace con el primer recordatorio; confirmar y cancelar con las transiciones existentes; pedir otra hora como `SolicitudCita` de tipo `reagendamiento` en la bandeja; módulo `portal-paciente`; límite de tasa | ✅ **Aceptado (2026-10-14)** · **implementado y en producción (2026-10-17)** · [notas de implementación](ADR-10.md#notas-de-implementación-2026-10-15) · antes: propuesto (2026-09-23) y aplazado (Q11 → C, 2026-09-25) | 2026-09-23 · aceptado 2026-10-14 | [Fase 3](../Fases/fase-3-us04-respuesta-paciente.md) (origen en la [Fase 1](../Fases/fase-1-us02-gestion-citas.md)) | `2877b13` (doc), `4c543a5` (aplazado), `b93f2c0` (aceptado), `c757e0e` → `3b312f9` (implementación), `ce0c533` (a `develop`), `05bae58` (a producción) |
| [ADR-11](ADR-11.md) | Solapamiento de citas: avisar y permitir, regla en la entidad `Cita` (`chocaCon`), campo opcional `avisos.solapamientos` | Aceptado · **Implementado** (2026-09-28) | 2026-09-25 | [Fase 1](../Fases/fase-1-us02-gestion-citas.md) | `4c543a5` (doc), `538657e`, `9140bc3`, `06858f2` (tests) |
| [ADR-12](ADR-12.md) | Outbox transaccional (`eventos_salida`) y planificador en proceso con `@nestjs/schedule` sobre Postgres (`FOR UPDATE SKIP LOCKED`); cierre de citas aplazado | Aceptado · **implementado y en producción** (2026-10-06) · [notas de implementación](ADR-12.md#notas-de-implementación-2026-10-04) | 2026-09-30 | [Fase 2](../Fases/fase-2-us03-recordatorios.md) · toca 4 y 5 | `ab30bb7` (doc), `daf0617`, `a6c237f`, `d45de20`, `f95b637`, `db46e37` |
| [ADR-13](ADR-13.md) | Recordatorios al paciente por correo (RF-06): entidad `Recordatorio` con estado, planificación pura, Resend detrás de `CanalMensajeria`, webhooks firmados, cuota del modo prueba | Aceptado · **implementado y en producción** (2026-10-06; verificado con un correo real el 2026-10-07) · decisiones confirmadas (2026-09-30) · [notas de implementación](ADR-13.md#notas-de-implementación-2026-10-04) | 2026-09-30 | [Fase 2](../Fases/fase-2-us03-recordatorios.md) · toca 3 | `ab30bb7` (doc), `d45de20`, `a37f175`, `f2d80aa`, `a13d80a`, `f719c66`, `a938f9d` |
| [ADR-14](ADR-14.md) | Calificación de asistencia del paciente y riesgo de cada cita (RF-08): puntos fijos sobre los hechos de los últimos 12 meses, cuatro etiquetas (`nuevo · regular · confiable · riesgo`), riesgo por cita que solo informa y ayuda, regla estricta de datos, dos transiciones nuevas desde `pendiente` y el registro de hechos de US-07.01 | **(2026-12-07)** lo de la [enmienda](ADR-14.md#enmienda-2026-12-02-riesgo-de-la-cita-sin-calificar-al-paciente) que toca a US-07.02 (riesgo de la cita) y a US-08 (corrección de un cierre y citas sin cerrar), **en producción desde el 2026-12-04** (release `dddaba1`, PR #28) · *antes (2026-12-02 → 2026-12-04): en la rama `feature/fase6-ficha-riesgo`, sin release* · **(2026-12-02) [Enmienda](ADR-14.md#enmienda-2026-12-02-riesgo-de-la-cita-sin-calificar-al-paciente), propuesta:** el riesgo se calcula en dos capas y la calificación vale 0; **US-07.02 pasa a ser "riesgo de la cita"**, desbloqueada y 🔶 en diseño ([plan](../US/07.02-riesgo-cita.md)); la calificación pasa a **US-07.04** (términos v2.0); US-07.03 sigue 🚧; la corrección de un cierre y la lista de citas sin cerrar pasan a US-08 ([plan](../US/08-ficha-paciente.md)), con las "a precisar" de la decisión 9 cerradas · *antes (2026-10-30 → 2026-12-02):* **Aceptado en lo que toca a US-07.01** (2026-10-19; **en producción** desde el 2026-10-20, job G1 prendido el 2026-10-27, [plan](../US/07.01-registro-hechos.md)) · US-07.02 y US-07.03 **propuestas** y **🚧 bloqueadas desde el 2026-10-30, plan incluido**, hasta que un abogado revise su [contexto legal](ADR-14.md#contexto-legal-a-validar-por-un-abogado), con sus **decisiones de producto aprobadas el 2026-10-30** y vigentes (peso de `nuevo` = 0, corrección de cierres en 7 días —excepción a ADR-04—, Q6 p2, entre otras) · [abierto](ADR-14.md#preguntas-abiertas-y-lo-que-queda-a-confirmar): la revisión legal (sin abogado al 2026-10-30) y la calibración · *antes (hasta el bloqueo): la revisión legal "bloquea la implementación de US-07.02 y 07.03, no su plan"; antes: abierto también el peso de `nuevo`* | 2026-10-19 · decisiones de US-07.02 y bloqueo de 07.02 y 07.03 2026-10-30 · enmienda 2026-12-02 | [Fase 5](../Fases/fase-5-us07-scoring.md) y [Fase 6](../Fases/fase-6-us08-ficha.md) · toca 1, 2 y 3 | `3e64472` (doc), `1545ad7`, `f123617`, `8a7953b`, `d4aa920`, `bb90815`, `715c3f3` (a `develop`), `313a506` (a producción) · enmienda: `b9c24e3` (doc), `a2bc366`, `6efc28d`, `9daab20`, `d461e2c`, `05669ac`, `1e2b982` (a `develop`), `dddaba1` (a producción, 2026-12-04) |
| [ADR-15](ADR-15.md) | Cuenta del profesional (US-10, RF-04): perfil editable (`nombreCompleto` y `especialidad`; correo, organización y slug en lectura), corte de sesiones al cambiar la contraseña con `usuarios.sesiones_validas_desde` consultada por la estrategia JWT, suscripción en lectura solo para el administrador, y mensajes a soporte en `mensajes_soporte` enviados por un job del planificador con el canal de correo de ADR-13 | **Aceptado** (2026-10-31) · **implementado y en producción (2026-11-01)**; cierre pendiente de las pruebas manuales y de Q18/Q19 · [notas de implementación](ADR-15.md#notas-de-implementación-2026-11-01) · feature [us10](../Features/us10-perfil-cuenta.md) · decisiones de producto P1 a P8 del usuario (2026-10-31) · [plan](../US/10-perfil-cuenta.md) · *antes: implementado, en `develop` con el release a `main` abierto; antes: aceptado · en construcción* | 2026-10-31 · implementado y en producción 2026-11-01 | [Fase 7](../Fases/fase-7-us10-perfil.md) | `6e597be` (doc), `a2058aa`, `35aec28`, `fcfeac3`, `c090105` (implementación), `aeab86d` (verificación) · a `develop` por fast-forward, sin merge · `cd659c1` (a producción) |
| [ADR-16](ADR-16.md) | Términos de uso y aviso de privacidad del paciente (US-11, RNF-02): texto 1.0 en `/terminos`, genérico; catálogo de versiones en el código; prueba de la aceptación en `aceptaciones_terminos` (solo inserción, una fila por paciente, versión y canal: `formulario_publico`, `enlace_cita`, `profesional`) con `pacientes.consentimiento` como bandera; tarjeta no bloqueante y `POST /publico/cita/aceptar-terminos` en `/cita`; el backend rechaza `consentimiento: false` | **Aceptado** (2026-11-14) · **en producción desde el 2026-11-16**, verificado en production (2026-11-20) · feature [us11](../Features/us11-terminos-paciente.md) · [plan](../US/11-terminos-paciente.md) · contrajo [DT-62](../Deudas/DT-62.md) y [DT-63](../Deudas/DT-63.md) · *antes: implementado en la rama, sin release (2026-11-14); aceptado, en implementación* | 2026-11-14 | — (transversal: [Cumplimiento](../Cumplimiento/README.md)) | `da812f3` (doc), `ee0c2b4`, `92a1f36`, `bdeb1aa`, `894b96c` (implementación), `1d00f9e`, `fc3a83f`, `305dea5`, `66e54bc` (tests) · `7aaec66` (a `develop`) · `8738b98` (a producción) |
| [ADR-17](ADR-17.md) | Lectores SQL de solo lectura sobre tablas de otro módulo: regla del proyecto (solo `SELECT` de columnas nombradas, filtro por tenant salvo barrido global declarado, sin escribir ni bloquear, un archivo `sql-*.ts` por lector, declarado en el `CLAUDE.md` del módulo dueño y con prueba de integración), inventario de los lectores que ya existen (`recordatorio`, `cita`, `portal-paciente`) y del nuevo de `riesgo`, y el test `src/lectores-sql.spec.ts` que lo comprueba | **Aceptado** (2026-12-12, [Q20](../PREGUNTAS-ABIERTAS.md#q20--aceptar-adr-17)) · **implementado** (2026-12-02; test en verde, inventario de **cinco** lectores con el de la ficha de US-08) y **en producción desde el 2026-12-04** (`dddaba1`) · *antes: en la rama `feature/fase6-ficha-riesgo`, sin release* · **cierra** [DT-50](../Deudas/DT-50.md) (2026-12-12) · [notas](ADR-17.md#notas-de-implementación-2026-12-02) · *antes: propuesto (2026-12-02 → 2026-12-12), «sigue propuesto hasta que el usuario lo acepte»; resolvía en código DT-50; sin implementar* | 2026-12-02 | [Fase 5](../Fases/fase-5-us07-scoring.md) (transversal) | `b9c24e3` (doc), `9daab20`, `a2bc366`, `05669ac`, `1e2b982` (a `develop`), `dddaba1` (a producción) |
| [ADR-18](ADR-18.md) | Horario de atención del profesional: semana habitual más fechas con horario propio (hasta 3 tramos por día); el paciente solo pide horas ofrecidas y el profesional recibe un aviso; módulo `horario` | **Aceptado** · implementado, **en producción** desde el 2026-12-23 | 2026-12-23 | — (US-12) | `9d827e2`, `7714635`, `de26120` |
| [ADR-19](ADR-19.md) | Alertas al profesional (RF-05): cada alerta es un registro de algo que ocurrió; web push como canal, correo de respaldo a los 2 minutos si no llegó a ningún dispositivo, campana por consulta cada 30 s; módulo `alerta` | **Aceptado** (2026-12-27) · en implementación: entrega 1a en producción | 2026-12-27 | [Fase 4](../Fases/fase-4-us05-alertas.md) | [us05-alertas](../Features/us05-alertas.md) |

## Relaciones entre ADRs

- ADR-01 (auth) **depende de** ADR-03 (resuelve el tenant por slug antes de firmar el JWT) y de
  ADR-02 (validación en `application` vía puerto `ITokenSigner`).
- ADR-03 (slug) **existe por** la unicidad compuesta `(tenant_id, email)` de US-00a.
- ADR-05 (Docker) **reconcilia** una tensión con ADR-00 (migraciones en prod como paso explícito).
- ADR-06 (transaccional) **aplica** ADR-02 (contexto `unknown` opaco para no filtrar TypeORM).
- ADR-07 (zona horaria) **se apoya en** ADR-04 (`inicio` como `timestamptz` único) y ADR-02
  (utilidad pura en `shared/domain/`).
- ADR-08 (tenant en la URL) **supersede parcialmente** a ADR-03: solo su regla 4 (transporte del
  tenant); la unicidad compuesta, el slug autogenerado y el 401 genérico siguen vigentes. **Replica**
  el patrón de puerto opaco de ADR-06 y la selección por config de ADR-07.
- ADR-09 (gestión de citas) **extiende** ADR-04 —añade la transición `reagendar()` y salda su deuda
  de historial de reagendamientos— y **depende de** ADR-08: el enlace público del paciente necesita
  el tenant en la URL, lo que convierte a ADR-08 en prerrequisito de infraestructura, no en una
  mejora de experiencia. **Replica** el puerto opaco de ADR-06 (en `PublicadorEventos`) y matiza la
  regla anti-enumeración de ADR-03 §5 para la superficie pública.
- ADR-10 (enlace por cita) **matiza** la regla 1 de ADR-09 §8 —la vía pública solo escribe en
  `solicitudes_cita`— para una capacidad delegada por el profesional sobre una cita; **se apoya en**
  ADR-04 sin tocar su grafo y **replica** la atomicidad de ADR-06 y la respuesta uniforme de ADR-03
  §5. **No depende** de ADR-08: el enlace no lleva `tenantSlug`. Toma el número 10 que Q6 anticipaba;
  el ADR del proceso de cierre usa el siguiente libre. ~~**Aplazado fuera de la v1** (Q11 → C,
  2026-09-25).~~ **Aceptado el 2026-10-14** (Q11 = B): además **extiende** `SolicitudCita` de ADR-09 con
  un `tipo` (`reagendamiento`), **usa** el outbox de ADR-12 (suscriptor de solicitudes), **matiza** ADR-13
  §1 (`recordatorio` importa `cita` para obtener el enlace) y llena su bloque `accion`, y fija la regla de
  `ghosting` G1 que ADR-04 §4 y ADR-12 §8 dejaban abierta.
- ADR-11 (solapamiento) **resuelve** la decisión que ADR-09 dejó abierta y responde Q4: avisar y
  permitir. **Se apoya en** ADR-04 (vigente vs terminal; la regla vive en la entidad) y en ADR-07
  (hora y fecha del aviso en la zona de la clínica). Toma el número 11, así que el ADR de Q6
  (proceso de cierre) pasa a ser el ADR-12.
- ADR-12 (outbox + planificador) **cierra en diseño** DT-27 y **responde** Q6 en cuanto al mecanismo.
  **Reemplaza** la mención a BullMQ de ADR-04 §4 (la materialización vía proceso programado sigue
  vigente, pero el job de cierre queda aplazado con el scoring). **Implementa** la "fase 2" del
  adaptador de `PublicadorEventos` que ADR-09 §7 dejó prevista, y **reutiliza** el `TransactionRunner`
  de ADR-06: el puerto pasa a exigir el `tx`. Deja anotada para el futuro job de cierre la regla de
  ADR-10 §5 (petición de reagendamiento sin atender ≠ `ghosting`).
- ADR-13 (recordatorios) **es el primer suscriptor** de ADR-12 y usa su planificador. **Se apoya en**
  ADR-04 (vigente/terminal decide si un recordatorio vive), ADR-09 §4 (editar no lo toca, reagendar lo
  reprograma, cancelar lo anula) y ADR-07 (horas sin envío y texto en la zona de la clínica).
  **Matiza** ADR-09 §3: al vincular un paciente por RUT, un correo vacío se completa (ADR-09 lleva una
  nota que apunta aquí). **Prepara**
  ADR-10: el enlace por cita de la Fase 3 viaja en este mismo correo (bloque `accion` de la
  plantilla), y el seguimiento de clics se desactiva para que el token no pase por el proveedor.
  **Contradice a sabiendas** la nota de consentimiento de ADR-10 §6 (con la salida B, DT-16 pasaba a
  bloqueante): el usuario aceptó el riesgo el 2026-09-30 (ver DT-16).
- **Implementación de ADR-12 y ADR-13 (2026-10-04).** Ninguna decisión cambió; los desvíos (vencimiento
  del último recordatorio, reintentos, clasificación real de Resend, `ScheduleModule` en
  `PlanificacionModule`, respaldo sin candado global, `svix` 1.x, `cron` 4.4.0…) están en la sección
  *Notas de implementación* de cada ADR. ADR-02 ganó una nota: su check del §4 era un `grep` que no
  detectaba nada y lo reemplaza `src/arquitectura.spec.ts`; lo que ese test no cubre quedó en DT-31.
- ADR-14 (calificación y riesgo, 2026-10-19; **aceptado en lo que toca a US-07.01**, el resto propuesto)
  **extiende** ADR-04 §2 con dos transiciones desde `pendiente` y la guarda de la hora de inicio (es la salida B
  que DT-30 dejaba para un ADR propio) y **contradice a sabiendas** la línea
  "grafo de ADR-04 intacto" de ADR-10. **Usa** el outbox y el planificador de ADR-12 (el job G1 de DT-11 y dos
  controles del riesgo), **lee** el estado de los recordatorios de ADR-13 y respeta su cuota y sus políticas,
  y **fija** el peso de la confirmación que ADR-10 G2 dejó a la Fase 5. Su test de arquitectura sigue el
  modelo de `src/arquitectura.spec.ts` (ADR-02). **2026-10-30:** además **exceptúa** "de un terminal no se
  sale" de ADR-04 §2 con la corrección de un cierre dentro de 7 días (ADR-04 lleva una nota que apunta aquí) y
  responde la pregunta 2 de Q6.

- ADR-15 (cuenta del profesional, 2026-10-31; **aceptado**, implementado y en producción el 2026-11-01) **extiende** ADR-01: la `JwtStrategy` pasa a consultar
  `usuarios.sesiones_validas_desde` en cada petición autenticada, lo que **cierra** (en diseño el 2026-10-31, en el código el 2026-11-01) la parte de revocación de
  DT-01 que corta las demás sesiones al cambiar la contraseña (la renovación sigue abierta). **Usa** el planificador y
  el patrón "fila de trabajo + job" de ADR-12 (§4, regla 4) para el correo a soporte, **sin** un hecho ni un suscriptor
  del outbox, y **reutiliza** el puerto `CanalMensajeria` de ADR-13 §8 sin importar `RecordatorioModule` (ADR-13 §1
  se respeta; el acoplamiento por archivo es DT-59). **Respeta** el slug inmutable de ADR-03 y deja que el frontend arme
  la URL pública (ADR-08). **Replica** ADR-06 y los puertos de ADR-02 (`EmisorSesion` en `usuario`, con su adaptador
  en `auth`, para que `usuario` no dependa de `AuthModule`).

- ADR-16 (términos del paciente, 2026-11-14; **aceptado** e implementado en la rama ese mismo día; en producción desde
  el 2026-11-16) **matiza** por segunda vez ADR-09 §3 (la primera fue ADR-13
  §14): la aceptación del propio paciente pone `consentimiento = true` en la ficha de un paciente que ya existía por
  RUT. **Respeta** ADR-09 §8 (la ruta anónima sigue con un solo `INSERT` en `solicitudes_cita` y el 202 uniforme) y S2
  y S3 de ADR-10 (aceptar en `/cita` es un `POST`; la vista suma un booleano). **Replica** ADR-06 y los puertos de
  ADR-02, y **no usa** el outbox de ADR-12. Cierra la parte (2) de DT-16 y avanza el punto 1 de DT-53.

- ADR-14, **enmienda del 2026-12-02** (aceptada ese mismo día, según el estado de ADR-14; *antes aquí: «propuesta»*): separa el riesgo de la cita (US-07.02, solo señales de la cita) de
  la calificación del paciente (US-07.04, espera los términos v2.0 de ADR-16). **Usa** el planificador de ADR-12 (la
  tarea `riesgo.evaluacion`, con candado y sin hecho del outbox) y lee los estados de ADR-13; **no** toca ADR-04 más
  allá de la corrección ya aprobada el 2026-10-30, que pasa a US-08. Contrae [DT-64](../Deudas/DT-64.md) (aislamiento
  solo por clínica).

- ADR-17 (lectores SQL, 2026-12-02; **aceptado** el 2026-12-12; *antes: propuesto*) **formaliza** el patrón de ADR-13 §1 (`LectorCitas`) y del job G1, sobre ADR-02: un módulo puede leer tablas de otro
  con SQL de solo lectura si cumple sus reglas y está en el inventario; su test sigue el modelo de
  `src/arquitectura.spec.ts`. Es la salida 2 de [DT-50](../Deudas/DT-50.md), que cierra cuando el test exista (✅ cerrada el 2026-12-12, con el test en producción y el ADR aceptado). Lo estrena el lector de
  señales de `riesgo` (enmienda de ADR-14).

- ADR-18 (horario de atención, 2026-12-23) es la primera mitad del modelo de disponibilidad que ADR-09 §2 aplazó: cuándo
  atiende el profesional, sin descontar horas ocupadas. **Aplica** ADR-11 (avisar y permitir) y ADR-07 (hora de la
  clínica), y **suma** un lector al inventario de ADR-17. Contrae [DT-67](../Deudas/DT-67.md).

- ADR-19 (alertas al profesional, **aceptado** el 2026-12-27) es el suscriptor que ADR-12 §4 anticipó y **publica** el
  `SolicitudCitaRecibida` que ADR-12 dejó pendiente. **Usa** el punto de extensión de ADR-14 E6 y desbloquea solo el
  aviso al profesional de US-07.03. **Mueve** el canal de correo de ADR-13 §8 a `shared/`, respeta el corte de sesiones
  de ADR-15 y **suma** un lector al inventario de ADR-17.

Ver la matriz completa commit ↔ doc en [`../TRAZABILIDAD.md`](../TRAZABILIDAD.md).
