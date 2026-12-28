# Fases del roadmap

Puerta de entrada **por fases de construcción**. Cada fase tiene un documento que junta en un solo
lugar todo lo que la toca —ADRs, features, deudas, decisiones del frontend, planes de US, preguntas
abiertas y commits— y dice en qué orden leerlo. Los documentos de origen no se mueven: esta carpeta
es solo navegación, y cada ADR, feature, deuda, US y FD enlaza de vuelta a su fase.

> **Dos sentidos de "fase". Léelo antes de seguir.**
>
> - **Fases del roadmap** (esta carpeta): etapas de **construcción**. Fundaciones, Fase 0 … Fase 7 y
>   US-09. La fuente del estado es [`ROADMAP.md`](../ROADMAP.md).
> - **Etapas del producto** ([`Descripcion/`](../Descripcion/README.md)): cómo se llegó al alcance
>   —problema, validación, requisitos y MVP—. Sus archivos se llaman `fase-0-problema.md` …
>   `fase-3-mvp.md` por historia, pero **no** son fases del roadmap.
> - **Un tercer uso, local a algunos ADR:** ADR-08 divide su plan en "fase 1" (segmento de ruta) y
>   "fase 2" (subdominio); ADR-09 llama "Fase 1" a pedir hora y "Fase 2" al modelo de disponibilidad, y
>   su §7 habla de la "fase 2" del adaptador de hechos. Esas fases son **del ADR**, no del roadmap.
>
> Equivalencia útil: la **etapa 3 del producto (MVP)** son las **fases 0, 1 y 2 del roadmap**.

**Estado al 2026-10-07** (según el [ROADMAP](../ROADMAP.md#resumen)): Fundaciones, Fase 0, Fase 1 y
**Fase 2 cerradas y en producción** —el MVP completo—: release a `main` el 2026-10-06 (backend PR #4,
frontend PR #6) y la Fase 2 cerrada el 2026-10-07 tras la prueba de punta a punta con un correo real
([cierre](fase-2-us03-recordatorios.md#cierre-de-la-fase-2026-10-07)) · **siguiente: Fase 3** (US-04) · el
resto sin empezar.

**2026-10-17:** la **[Fase 3](fase-3-us04-respuesta-paciente.md) está en producción** (backend
[PR #7](https://github.com/Citia-solutions/citia-backend/pull/7), `05bae58`; frontend
[PR #8](https://github.com/Citia-solutions/citia-frontend/pull/8), `1a7f324`), con un corte de ~9 minutos en
el release ([incidente](fase-3-us04-respuesta-paciente.md#incidente-production-caído-9-minutos)). Se cierra
con las pruebas manuales de su [checklist](fase-3-us04-respuesta-paciente.md#checklist-de-salida-a-producción).
Feature: [us04-respuesta-paciente](../Features/us04-respuesta-paciente.md). *(2026-10-15: implementada,
verificada en local y mergeada a `develop` en los dos repos —backend
[PR #6](https://github.com/Citia-solutions/citia-backend/pull/6), frontend
[PR #7](https://github.com/Citia-solutions/citia-frontend/pull/7)—.)*
*(2026-10-14: en construcción; el arquitecto aprobó el diseño —[ADR-10](../Decisions/ADR-10.md) aceptado con
Q11 = B, plan en [US-04](../US/04-respuesta-paciente.md), que absorbe US-02.07—.)*

**2026-10-19:** se reabre la **[Fase 5](fase-5-us07-scoring.md)** por su primera subtarea, **US-07.01 · registro
de hechos** ([plan](../US/07.01-registro-hechos.md)), que entra en construcción **antes que la Fase 4**, de la que
no depende. [ADR-14](../Decisions/ADR-14.md) queda aceptado en lo que toca a US-07.01; US-07.02 (calificación y
riesgo) y US-07.03 (acciones) siguen en la v2, a la espera de la revisión legal.

**2026-10-20:** **US-07.01 está en producción** (backend
[PR #13](https://github.com/Citia-solutions/citia-backend/pull/13), `313a506`; frontend
[PR #14](https://github.com/Citia-solutions/citia-frontend/pull/14), `69668ec`), con el **job G1 apagado**
(`CIERRE_GHOSTING_ACTIVO=false`): cada hora deja en el log cuántas citas cerraría, sin escribir nada.
[DT-11](../Deudas/DT-11.md) se cierra al prenderlo; US-07.01, además, con sus pruebas manuales
([detalle](fase-5-us07-scoring.md#release-a-producción-2026-10-20)).

**2026-10-27:** el **job G1 queda prendido** en production (`CIERRE_GHOSTING_ACTIVO=true`); el primer tick cerró
1 cita de prueba, sin fallos. **[DT-11](../Deudas/DT-11.md) se cierra.** US-07.01 sigue con sus pruebas manuales
en curso (al 2026-10-30, sin cerrar).

**2026-10-30:** el usuario aprobó las **decisiones de producto de US-07.02** (peso de `nuevo` = 0, recordatorio no
entregado → acción al profesional, un solo hecho por hora comprometida, corrección de un cierre dentro de 7 días,
`confirmada` sin cerrar neutras y en una lista, nada compartido entre clínicas;
[detalle](fase-5-us07-scoring.md#decisiones-de-producto-de-us-0702-2026-10-30)). Ese mismo día **bloqueó
US-07.02 y US-07.03, plan incluido** (🚧): no tiene abogado, y un pre-análisis legal hecho con una IA (no es una
opinión legal) recomienda no habilitar el perfilamiento mientras no haya fundamento jurídico. Se desbloquean
cuando un abogado revise el contexto legal de [ADR-14](../Decisions/ADR-14.md#contexto-legal-a-validar-por-un-abogado)
(o el usuario decida otra cosa); las decisiones siguen vigentes
([detalle](fase-5-us07-scoring.md#bloqueo-de-us-0702-y-us-0703-2026-10-30)). **El siguiente paso de la Fase 5 es
cerrar US-07.01** (las pruebas manuales que faltan y su documentación de cierre). Se fichan
[DT-48](../Deudas/DT-48.md), [DT-49](../Deudas/DT-49.md) y [DT-50](../Deudas/DT-50.md). *Antes (hasta el
bloqueo): "El siguiente paso de la Fase 5 es el plan de US-07.02. La revisión legal (sin abogado al 2026-10-30)
sigue bloqueando su implementación, no el plan".*

**2026-10-31:** la **[Fase 7](fase-7-us10-perfil.md)** (US-10, perfil, suscripción y soporte) **entra en diseño**: el
usuario tomó las decisiones de producto P1 a P8, [ADR-15](../Decisions/ADR-15.md) queda **propuesto** y el contrato vive
en el plan [US-10](../US/10-perfil-cuenta.md). Sin implementar. Se fichan [DT-57](../Deudas/DT-57.md),
[DT-58](../Deudas/DT-58.md) y [DT-59](../Deudas/DT-59.md). La guía que compartía con la Fase 6 y US-09 pasa a llamarse
`fases-6-us09-sin-diseno.md` (desde el 2026-12-02, [`us09-sin-definir.md`](us09-sin-definir.md)). Ese mismo día el usuario **aceptó** ADR-15.

**2026-11-01:** la **[Fase 7](fase-7-us10-perfil.md)** está **implementada** (backend), **en `develop`** (staging) con
el **release a `main` abierto**; el cierre queda pendiente de las pruebas manuales y de
[Q18](../PREGUNTAS-ABIERTAS.md#q18--nombre-legible-del-plan-free) y [Q19](../PREGUNTAS-ABIERTAS.md#q19--casilla-de-soporte)
(sin respuesta: el código usa los provisionales, y sin `SOPORTE_CORREO_DESTINO` los mensajes a soporte esperan en
`pendiente`). Unitarios, integración y e2e en verde. Cambia [DT-01](../Deudas/DT-01.md) (la revocación al cambiar la contraseña,
implementada), [DT-59](../Deudas/DT-59.md) pasa a abierta y se fichan [DT-60](../Deudas/DT-60.md) y
[DT-61](../Deudas/DT-61.md) ([notas de ADR-15](../Decisions/ADR-15.md#notas-de-implementación-2026-11-01)). La rama
llega a `develop` por fast-forward y trae los commits de docs de `docs/fase5-decisiones-us0702` (PR #14, mergeado
directo a `main`).

**2026-11-01, después del release:** la **[Fase 7](fase-7-us10-perfil.md) está en producción** (backend
[PR #15](https://github.com/Citia-solutions/citia-backend/pull/15), `cd659c1`, mergeado por el usuario desde GitHub).
Llegó a `develop` por fast-forward, **sin PR ni commit de merge** (Git Flow pide PR). El cierre queda pendiente de las
pruebas manuales y de Q18 y Q19; sin `SOPORTE_CORREO_DESTINO` en production, los mensajes a soporte esperan en
`pendiente`, y nadie revisó todavía los Deploy Logs de staging ni de production
([detalle](fase-7-us10-perfil.md#release-a-producción-2026-11-01)). Feature:
[us10-perfil-cuenta](../Features/us10-perfil-cuenta.md). La [TRAZABILIDAD](../TRAZABILIDAD.md) queda al día hasta la
fila 124, con las filas de US-07.01 (105–115) que estaban atrasadas. El frontend no se registra en este repo.

**2026-11-14:** **US-07.01 queda ✅ cerrada** en la [Fase 5](fase-5-us07-scoring.md#cierre-de-us-0701-2026-11-01): las
pruebas manuales quedaron completas el 2026-11-01 —*No asistió* sobre una `pendiente` y *"¿Quién lo pidió?"* desde el
voucher, comprobados en production con citas de prueba del usuario— y su feature es
[us0701-registro-hechos](../Features/us0701-registro-hechos.md). US-07.02 y US-07.03 siguen 🚧 hasta la revisión
legal: mientras tanto, la Fase 5 no tiene nada más que construir. La misma revisión deja notas en la
[Fase 3](fase-3-us04-respuesta-paciente.md#checklist-de-salida-a-producción), que sigue sin cerrarse: el escáner de
Gmail y el botón del correo real, comprobados; Outlook, confirmar desde el enlace y `trust proxy`, pendientes. La
[TRAZABILIDAD](../TRAZABILIDAD.md) queda al día hasta la fila 127 (`acea253`, el release del 2026-11-02).

**2026-11-20:** **US-11**, los términos del paciente, está **en producción desde el 2026-11-16** y verificada en
production. No es de ninguna fase (es transversal, de [Cumplimiento](../Cumplimiento/README.md)); su feature es
[us11-terminos-paciente](../Features/us11-terminos-paciente.md). Su verificación deja notas en dos fases:
- en la [Fase 3](fase-3-us04-respuesta-paciente.md#checklist-de-salida-a-producción), **confirmar desde el enlace ✅**
  (2026-11-19, desde un recordatorio real); siguen Outlook y `trust proxy`;
- en la [Fase 7](fase-7-us10-perfil.md), Q18 y Q19 respondidas (2026-11-14) y `SOPORTE_CORREO_DESTINO` en production
  desde el 2026-11-17: un mensaje desde la app llegó a `soporte@citiahealth.cl`. Siguen las demás pruebas manuales.

La [TRAZABILIDAD](../TRAZABILIDAD.md) queda al día hasta la fila 157 (`18965f7`, el merge del PR #24).

**2026-12-02:** el usuario decidió retomar el diferenciador **sin perfilar a la persona** (decisiones P1 a P11,
[enmienda de ADR-14](../Decisions/ADR-14.md#enmienda-2026-12-02-riesgo-de-la-cita-sin-calificar-al-paciente)). En la
**[Fase 5](fase-5-us07-scoring.md)**, **US-07.02 pasa a ser "riesgo de la cita"** y se desbloquea (plan
[US-07.02](../US/07.02-riesgo-cita.md)); la calificación del paciente pasa a **US-07.04** y espera los términos v2.0;
US-07.03 sigue 🚧. La **[Fase 6](fase-6-us08-ficha.md)** entra en diseño con **US-08 reducida** (ficha sin notas ni
lista, plan [US-08](../US/08-ficha-paciente.md)), que va primero e incluye la corrección de un cierre, la lista de citas
sin cerrar y [DT-47](../Deudas/DT-47.md). Nuevos: [ADR-17](../Decisions/ADR-17.md) (propuesto) y
[DT-64](../Deudas/DT-64.md). La guía que la Fase 6 compartía con US-09 pasa a llamarse
[`us09-sin-definir.md`](us09-sin-definir.md). Sin implementar.

**2026-12-02, más tarde:** las dos entregas quedan **implementadas en la rama `feature/fase6-ficha-riesgo`, sin
release**: [us08-ficha-paciente](../Features/us08-ficha-paciente.md) ([Fase 6](fase-6-us08-ficha.md)) y
[us0702-riesgo-cita](../Features/us0702-riesgo-cita.md) ([Fase 5](fase-5-us07-scoring.md)), con su frontend. Corrida
completa en verde (3016 unitarios, 400 de integración y 494 e2e). [DT-47](../Deudas/DT-47.md), [DT-48](../Deudas/DT-48.md)
y [DT-50](../Deudas/DT-50.md), resueltas en código; nuevas [DT-65](../Deudas/DT-65.md) y [DT-66](../Deudas/DT-66.md);
ADR-17 sigue propuesto. La [TRAZABILIDAD](../TRAZABILIDAD.md) queda hasta la fila 170 (con los dos commits del
frontend). Falta el PR a `develop`, la verificación manual y el release.

**2026-12-04 (documentado el 2026-12-07):** las dos entregas, ✅ **en producción** (backend PR #28, `dddaba1`; frontend
citia-frontend#25), con un incidente de orden de ~5 minutos: el frontend salió antes que el backend
([us0702 § Incidente](../Features/us0702-riesgo-cita.md#incidente-el-frontend-salió-primero)). Verificadas en production
el 2026-12-04 con la cuenta de prueba; staging no se probó. Cierre pendiente de las pruebas de etapas del 2026-12-07.
[TRAZABILIDAD](../TRAZABILIDAD.md) hasta la fila 173.

**2026-12-12:** las [pruebas de etapas de ausencia](../Features/us0702-riesgo-cita.md#pruebas-de-etapas-de-ausencia-en-production-2026-12-07)
en production (cuenta de prueba, 2026-12-07 → 2026-12-12) cubrieron las seis reglas del riesgo, y el usuario **aceptó
[ADR-17](../Decisions/ADR-17.md)** ([Q20](../PREGUNTAS-ABIERTAS.md#q20--aceptar-adr-17)). Con eso **cierra US-07.02 y
US-08**: la [Fase 6](fase-6-us08-ficha.md) queda ✅ **cerrada**; en la [Fase 5](fase-5-us07-scoring.md), US-07.01 y
US-07.02 están cerradas y siguen US-07.03 (🚧) y US-07.04 (espera los términos v2.0). [DT-50](../Deudas/DT-50.md) se
cierra; DT-64, DT-65 y DT-66 siguen abiertas. Staging nunca se probó. [TRAZABILIDAD](../TRAZABILIDAD.md) hasta la fila
175 (los docs del release, mergeados a `main` el 2026-12-12).

---

## Índice

Los números de commit remiten a las filas de [`TRAZABILIDAD.md`](../TRAZABILIDAD.md). "Afectadas" =
deudas que la fase cambió de estado sin crearlas ni cerrarlas.

| Fase | US | Estado | Fechas | Features | ADRs | Deudas | FDs | Planes de US | Commits | Depende de |
|---|---|---|---|---|---|---|---|---|---|---|
| [Fundaciones](fase-base-fundaciones.md) | US-00a, US-00b, infraestructura | ✅ cerrada | 2026-06-18 → 2026-06-29 · tooling y ADR-08 el 2026-08-16 | [us00a](../Features/us00a-registro-inicial.md), [us00b](../Features/us00b-login.md), [infra](../Features/infra-contenedores.md) | 00, 01, 02, 03, 05, 06 · 08 (propuesto) | **creadas:** DT-01…09, DT-18, DT-19, DT-21 · **cerradas:** — | — | [US-00](../US/00-auth.md) | filas 1–19 y 26–34 (`258542f` → `bfeada0`) | — |
| [Fase 0](fase-0-us06-dashboard.md) | US-06 dashboard | ✅ cerrada (2026-09-28) | backend 2026-06-30 · zona horaria 2026-07-06 · conexión real 2026-09-28 | [us06](../Features/us06-dashboard-citas.md) | 04, 07 | **creadas:** DT-10…17, DT-20, DT-22 · **cerradas:** — (DT-10 y DT-22 se cierran en la Fase 1) | — | [US-06](../US/06-epic.md) | filas 20–25 y 28 (`9ab2bec` → `08dad63`, `f200557`) | Fundaciones · Fase 1 (lista real, voucher) |
| [Fase 1](fase-1-us02-gestion-citas.md) | US-02 gestión de citas (+ US-02.07 ⏸, 02.08, 02.09) | ✅ cerrada (2026-09-28) | release 1 2026-08-24 · vía pública 2026-09-10 · cierre 2026-09-28 · decisiones 2026-09-29 | [us02](../Features/us02-gestion-citas.md) | 09, 11 · 10 (propuesto, aplazado) · 08 (su fase 1, en la ruta pública) | **creadas:** DT-23…29 · **cerradas:** DT-10, DT-22 · **mitigada:** DT-28 · **afectadas:** DT-12, DT-14, DT-15, DT-18, DT-20 | FD-01 (descartada), FD-02…05 | [US-02.07](../US/02.07-paciente-reagenda-cancela.md), [US-02.08](../US/02.08-voucher-cita.md) | filas 35–39 y 41–58 (`f2a7dff` → `c9ac69f`) | Fundaciones (el ROADMAP no le pone dependencias; reutiliza `Cita` y `Paciente` de la Fase 0) |
| [Fase 2](fase-2-us03-recordatorios.md) | US-03 recordatorios | ✅ **cerrada en producción (2026-10-07)** · **en el MVP** | diseño 2026-09-30 · implementación 2026-10-01 → 2026-10-04 · merge a `develop` 2026-10-04 · release 2026-10-06 · cierre 2026-10-07 | [us03](../Features/us03-recordatorios.md) (nueva) · [us02](../Features/us02-gestion-citas.md), [infra](../Features/infra-contenedores.md) (actualizadas) | 12, 13 · nota en 02 | **creadas:** DT-30, DT-31…DT-39 · DT-40, DT-41 (detectadas en producción) · **cerradas:** DT-21, DT-27 · **mitigada:** DT-30 (2026-10-05) · **verificada, abierta:** DT-19 (falta la fuente de logs) · **afectadas:** DT-11, DT-16, DT-17, DT-20, DT-23, DT-26, DT-29, DT-37 | — | [US-03](../US/03-recordatorios.md) | filas 59, 61–74, 76–84 y 93 (`ab30bb7` → `c057ade`, más el cierre `9fc1ddd` y su merge `72d117f`; la 60 y la 75 son transversales) | Fase 1 · subdominio verificado en Resend ✅ |
| [Fase 3](fase-3-us04-respuesta-paciente.md) | US-04 respuesta del paciente (+ US-02.07, absorbida) | ✅ **en producción (2026-10-17)** · cierre pendiente de las pruebas manuales · fuera del MVP | diseño aprobado 2026-10-14 · implementación 2026-10-14 → 2026-10-15 · verificada en local y mergeada a `develop` 2026-10-15 · release 2026-10-17 | [us04](../Features/us04-respuesta-paciente.md) (nueva) | **10 (aceptado 2026-10-14; notas de implementación 2026-10-15)** · 13 (bloque `accion`, nota en §1) · notas en 04 §4 y 12 §8 (regla G1) | **creadas:** DT-42…DT-45 (previstas el 2026-10-14, abiertas desde el despliegue del 2026-10-17; DT-44 con su parte 2 resuelta; DT-45 con su corrección implementada) · **detectada:** DT-46 · **en producción, se cierra con la prueba de `trust proxy`:** DT-18 · **afectadas:** DT-04, DT-06, DT-11 (regla G1), DT-16, DT-23, DT-26, DT-33, DT-30 (ya mitigada) | FD-06 (resuelta en parte: "cambiar la hora" es una petición manual) | [US-04](../US/04-respuesta-paciente.md) · [US-02.07](../US/02.07-paciente-reagenda-cancela.md) (absorbida) | filas 85–92, 94 y 95 (`c757e0e` → `b93f2c0`, merge `ce0c533`, release `05bae58`) | Fase 2 ✅ · ADR-10 aceptado ✅ |
| [Fase 4](fase-4-us05-alertas.md) | US-05 alertas | 🔶 **en curso (2026-12-27)**: entrega 1a en producción, 2 construida sin publicar · *antes: ⬜ nada propio* | decisiones y diseño 2026-12-27 | — | **19** · 12 §4 (suscriptores) · 09 §7 · 14 E6 | **afectadas:** DT-28, DT-32, DT-33, DT-36, DT-43, DT-59 | — | [US-05](../US/05-alertas-profesional.md) | — | Fases 1, 2 y 3 |
| [Fase 5](fase-5-us07-scoring.md) | US-07 scoring: US-07.01 registro de hechos · US-07.02 **riesgo de la cita** · US-07.03 acciones · US-07.04 calificación del paciente (*antes del 2026-12-02: US-07.02 calificación y riesgo*) | 🔶 **(2026-12-12)** US-07.01 ✅ cerrada · **US-07.02 riesgo de la cita ✅ cerrada (2026-12-12)**: en producción desde el 2026-12-04, verificada en production, pruebas de etapas completas y ADR-17 aceptado ([plan](../US/07.02-riesgo-cita.md), [feature](../Features/us0702-riesgo-cita.md); *antes (2026-12-04 → 2026-12-12): en producción, cierre pendiente de las pruebas de etapas; antes (2026-12-02): implementada en `feature/fase6-ficha-riesgo`, sin release; antes ese día: desbloqueada, en diseño*) · US-07.04 espera los términos v2.0 · US-07.03 🚧 · *antes (2026-11-14 → 2026-12-02):* 🔶 **US-07.01 ✅ cerrada** (pruebas manuales completas 2026-11-01, cierre documentado 2026-11-14; en producción desde 2026-10-20, job G1 prendido desde 2026-10-27) · US-07.02 y US-07.03 🚧 **bloqueadas, plan incluido** (2026-10-30), hasta la revisión de un abogado; siguen fuera del MVP, con sus decisiones de producto aprobadas (2026-10-30) y vigentes · nada más que construir mientras dure el bloqueo · *antes (2026-10-30 → 2026-11-14): US-07.01 en producción con las pruebas manuales en curso; siguiente: cerrar US-07.01; antes: ⏸ v2; siguiente: plan de US-07.02* | salida del MVP 2026-09-30 · diseño (ADR-14) y US-07.01 desde 2026-10-19 · merge a `develop` y release 2026-10-20 · G1 prendido 2026-10-27 · decisiones de US-07.02 y bloqueo de 07.02 y 07.03 2026-10-30 · pruebas manuales de US-07.01 completas 2026-11-01 · cierre de US-07.01 documentado 2026-11-14 · US-07.02: release 2026-12-04, pruebas de etapas 2026-12-07 → 2026-12-12, cierre 2026-12-12 | [us0701](../Features/us0701-registro-hechos.md) (nueva, 2026-11-14) · *antes: — (se crea al cerrarla)* · [us0702](../Features/us0702-riesgo-cita.md) (nueva, 2026-12-02; en producción desde el 2026-12-04) | **14 (aceptado en lo que toca a US-07.01, 2026-10-19, y a US-07.02 · riesgo de la cita, enmienda del 2026-12-02; el resto propuesto)** · **17 (propuesto el 2026-12-02, aceptado el 2026-12-12)** · 04 §2 (extendido por 14; excepción a "de un terminal no se sale", 2026-10-30) y §4 · 12 §8 | **cerradas:** DT-11 (2026-10-27, job G1 prendido) · DT-50 (2026-12-12, ADR-17 aceptado) · **creadas:** DT-48, DT-49, DT-50 (contraídas con US-07.01, fichadas el 2026-10-30) · **detectada:** DT-47 (se corrige en US-08, 2026-12-02) · **prevista:** DT-64 (2026-12-02) · **afectadas:** DT-13, DT-23, DT-30, DT-37, DT-40, DT-44 | — | [US-07.01](../US/07.01-registro-hechos.md) · [US-07.02](../US/07.02-riesgo-cita.md) (2026-12-02) | filas 105–115 y 117 (`3e64472` → `bb90815`, merge `715c3f3`, release `313a506`; decisiones y bloqueo `c3e7b42` → `f6d0aa4`; PR de docs `33fc74c` directo a `main`) · *antes: sin filas* · filas 125–127 (`5a0ecc3`, que registró las filas de US-07.01, y sus merges `e8b6102` y `acea253`), compartidas con la Fase 7 · el commit del cierre, `6876a82`, fila 137 · US-07.02: filas 161, 163, 165, 166, 168 y 170, más 171–173 (docs, merge `1e2b982` y release `dddaba1`, compartidas con la Fase 6) y 174–175 (docs del release) | Fases 1 y 3 · proceso de cierre (ADR-12) · DT-30 · *US-07.01 no depende de la Fase 4* |
| [Fase 6](fase-6-us08-ficha.md) | US-08 ficha del paciente (reducida: sin notas ni lista) | ✅ **cerrada (2026-12-12)**: en producción desde el 2026-12-04, verificada en production; entrega 1 · *antes (2026-12-04 → 2026-12-12): en producción, cierre pendiente de las pruebas de etapas; antes: 🔶 implementada en `feature/fase6-ficha-riesgo`, sin release (2026-12-02); antes ese día: 🔶 en diseño; antes: 🔶 solo `POST /pacientes` (+ `PATCH /pacientes/:id` en la Fase 2)* | decisiones, diseño e implementación en la rama 2026-12-02 · a `develop` 2026-12-02 · release 2026-12-04 · cierre 2026-12-12 | [us08](../Features/us08-ficha-paciente.md) (nueva, 2026-12-02; en producción desde el 2026-12-04) | 14 (enmienda E9–E11) · 04 §2 · 17 (aceptado el 2026-12-12; *antes: propuesto*) | **cerradas con el release del 2026-12-04:** DT-47, DT-48 · **abierta desde el release:** DT-64 · *antes: «resueltas en código (se cierran con el release): DT-47, DT-48 · prevista: DT-64»* · **detectada:** DT-66 · **afectadas:** DT-15, DT-30, DT-63 | — | [US-08](../US/08-ficha-paciente.md) | filas 161, 162, 164, 167 y 169, más 171–173 (docs, merge `1e2b982` y release `dddaba1`) y 174–175 (docs del release) · *antes: sin filas* | Fase 1 y US-07.01 · *antes: Fases 1 y 5* |
| [Fase 7](fase-7-us10-perfil.md) | US-10 perfil, suscripción y soporte | ✅ **en producción (2026-11-01)** · cierre pendiente de las pruebas manuales y de Q18/Q19 · *antes: implementada, en `develop` con el release a `main` abierto (2026-11-01); en diseño (2026-10-31)* | decisiones del usuario, diseño y aceptación 2026-10-31 · implementación, a `develop` (fast-forward) y release 2026-11-01 | [us10](../Features/us10-perfil-cuenta.md) (nueva) | **15 (aceptado 2026-10-31; implementado y en producción 2026-11-01, con notas)** · extiende 01 · usa 12 §4–§6 y 13 §8 | **creadas:** DT-57, DT-58 (🔵 aplazadas), DT-59 (prevista → abierta al implementar) · DT-60, DT-61 (detectadas al implementar) · **cierra en parte:** DT-01 (revocación al cambiar la contraseña, en producción desde el 2026-11-01) · **afectadas:** DT-02 (primera comprobación de rol), DT-46 (sigue abierta) · notas: DT-03, DT-26, DT-36, DT-52, DT-53, DT-56 | — | [US-10](../US/10-perfil-cuenta.md) | filas 118–124 (`6e597be` → `aeab86d`, a `develop` por fast-forward sin merge, release `cd659c1`) | — |
| [US-09](us09-sin-definir.md#us-09--sin-definir) | sin definir | ⬜ | — | — | — | — | — | — | — | — |

Las filas 40 (`cea0bd1`, creación del ROADMAP), 60 (`2f33394`, navegación por fases) y 75 (`f1f711f`,
primer release a `main`) de la trazabilidad son **transversales**: no pertenecen a una fase.

---

## Dependencias entre fases

Solo las aristas que declara el [ROADMAP](../ROADMAP.md#resumen) (más Fundaciones como base). En
rectángulo doble, los prerrequisitos que no son fases.

```mermaid
flowchart LR
  B["Fundaciones<br/>US-00a · US-00b · infra"]:::hecho

  subgraph MVP["MVP (etapa 3 del producto)"]
    F1["Fase 1 · US-02<br/>gestión de citas"]:::hecho
    F0["Fase 0 · US-06<br/>dashboard"]:::hecho
    F2["Fase 2 · US-03<br/>recordatorios<br/>(en producción)"]:::hecho
  end

  F3["Fase 3 · US-04 + US-02.07<br/>respuesta del paciente<br/>(en producción,<br/>cierre pendiente)"]:::disenada
  F4["Fase 4 · US-05<br/>alertas<br/>(en curso)"]:::disenada
  F5["Fase 5 · US-07<br/>scoring<br/>(US-07.01 y 07.02 riesgo<br/>de la cita cerradas; 07.03 bloqueada;<br/>07.04 espera términos v2.0)"]:::disenada
  F6["Fase 6 · US-08<br/>ficha del paciente<br/>(cerrada)"]:::hecho
  F7["Fase 7 · US-10<br/>perfil y soporte<br/>(en producción,<br/>cierre pendiente)"]:::disenada
  U9["US-09<br/>sin definir"]:::pendiente

  DOM[["subdominio de envío<br/>verificado en Resend ✅"]]:::hecho
  A10[["ADR-10 aceptado ✅<br/>(Q11 = B y seguridad del enlace)"]]:::hecho
  D30[["asistencia registrada<br/>(DT-30, mitigada)"]]:::hecho

  B --> F1
  F1 --> F0
  F1 --> F2
  DOM --> F2
  F2 --> F3
  A10 --> F3
  F1 --> F4
  F2 --> F4
  F3 --> F4
  F1 --> F5
  F3 --> F5
  D30 --> F5
  F1 --> F6
  F5 --> F6

  classDef hecho fill:#d4edda,stroke:#2e7d32
  classDef disenada fill:#fff3cd,stroke:#b8860b
  classDef pendiente fill:#f1f3f5,stroke:#868e96
  classDef aplazada fill:#e7eaf6,stroke:#5c6bc0
```

**Cómo leer el diagrama.** Verde = cerrada; desde el 2026-10-07 las tres fases del MVP (0, 1 y 2) están
además **en producción**, el subdominio de envío, el prerrequisito de la Fase 2, quedó verificado, y desde el 2026-10-05 la asistencia se registra en el voucher (DT-30 mitigada). Amarillo =
en curso (la Fase 3: en construcción desde el 2026-10-14, con ADR-10 ya aceptado; mergeada a `develop` el
2026-10-15 y **en producción desde el 2026-10-17**, sin cerrar hasta sus pruebas manuales; y, desde el
2026-10-19, la Fase 5 por US-07.01, que se construyó antes que la Fase 4 porque no depende de ella —no hay arista
F4 → F5— y está **en producción desde el 2026-10-20**, con el job G1 prendido desde el 2026-10-27; el nodo sigue en
amarillo porque la fase no está cerrada, aunque **US-07.01 sí lo está desde el 2026-11-14** *(antes del 2026-11-14,
el nodo decía "US-07.01 en producción, job G1 prendido")*); gris = pendiente; lila = aplazada a la v2 (hasta el 2026-10-19 lo era la Fase 5 entera; desde
entonces solo US-07.02 y US-07.03, que comparten su nodo y desde el 2026-10-30 están 🚧 bloqueadas, plan
incluido, hasta la revisión de un abogado; *antes del 2026-10-30, el nodo decía "US-07.02 y 07.03 · v2"*).
Desde el 2026-10-31 también está en amarillo la **Fase 7**: entonces en diseño ([ADR-15](../Decisions/ADR-15.md),
aceptado ese día); desde el 2026-11-01, **en producción**, sin cerrar hasta sus pruebas manuales y Q18/Q19 *(antes
del 2026-11-01, el nodo decía "en diseño"; ese mismo día, antes del release, "implementada, en develop; release a main
abierto")*. La Fase 0 depende de la Fase 1 aunque se construyó primero: su backend
(junio) creó `Cita`, `Paciente` y `POST /citas`, pero el dashboard solo quedó cerrado cuando la
Fase 1 entregó la lista real, el voucher (US-02.08) y el refresco tras cada cambio (US-02.09). La
Fase 7 y US-09 no dependen de nada según el ROADMAP. La Fase 6 depende de US-07 (la Fase 5), no de
la subtarea US-02.07. *(2026-12-02: la Fase 6 reducida depende solo de US-07.01, y US-07.02 · riesgo de la cita
depende a su vez de la Fase 6 —DT-47—: la arista F5 → F6 se lee como "US-07.01 → US-08 → US-07.02". La Fase 6 pasa a
amarillo: en diseño.)*

---

## Qué no pertenece a ninguna fase

| Documento | Por qué es transversal |
|---|---|
| [`rf.md`](../rf.md) · [`rnf.md`](../rnf.md) | requisitos; cada fase cita los suyos |
| [`rules.md`](../rules.md) · [ADR-02](../Decisions/ADR-02.md) | reglas de código que aplican a todas |
| [`stack-tecnologico.md`](../stack-tecnologico.md) | stack y despliegue; la Fase 2 lo actualizó el 2026-09-30, el 2026-10-04 (dependencias instaladas) y el 2026-10-07 (infraestructura en producción y mapa de entornos) |
| [`PREGUNTAS-ABIERTAS.md`](../PREGUNTAS-ABIERTAS.md) | Q2 (prepago), Q3 (agenda de la organización) y Q10 (validación) no son de ninguna fase |
| [`Descripcion/`](../Descripcion/README.md) | etapas del producto (ver arriba) |
| [`Cumplimiento/`](../Cumplimiento/README.md) | *(2026-10-31)* el cumplimiento legal (Ley 21.719) toca a todo el sistema; sus deudas, DT-51 a DT-56, no son de ninguna fase. Su P3 es la condición del 🚧 de US-07.02 y US-07.03 ([Fase 5](fase-5-us07-scoring.md)) |

---

## Convenciones de esta carpeta

- **Un documento por fase** con el nombre `fase-<n>-<us>-<tema>.md`; `fase-base-` para Fundaciones.
  US-09, que no es una fase con diseño, tiene [su documento](us09-sin-definir.md). *(Hasta el 2026-12-02 lo compartía
  con la Fase 6 y se llamaba `fases-6-us09-sin-diseno.md`; ese día la Fase 6 pasó a
  [`fase-6-us08-ficha.md`](fase-6-us08-ficha.md). Hasta el 2026-10-31 lo compartía también la Fase 7, y el archivo se
  llamaba `fases-6-7-us09-sin-diseno.md`; ese día la Fase 7 pasó a [`fase-7-us10-perfil.md`](fase-7-us10-perfil.md).)*
- **El estado vive en el ROADMAP**, no aquí. Si un documento de fase contradice al ROADMAP, manda el
  ROADMAP y hay que corregir la fase.
- **Bloque de navegación.** Cada ADR, feature, deuda, US y FD lleva bajo el título una línea
  `**Fase:** … · **Feature:** … · **Plan:** … · **Relacionado:** …`. Al crear un documento nuevo,
  agrégala y suma el documento a la sección correspondiente de su fase.
