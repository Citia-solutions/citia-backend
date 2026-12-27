# Feature: US-05 — Alertas al profesional

> **Fase:** [Fase 4 — US-05](../Fases/fase-4-us05-alertas.md) · **Feature:** este documento · **Plan:** [US-05](../US/05-alertas-profesional.md) · **Relacionado:** [ADR-19](../Decisions/ADR-19.md), [ADR-12](../Decisions/ADR-12.md), [ADR-17](../Decisions/ADR-17.md), [DT-32](../Deudas/DT-32.md), [DT-43](../Deudas/DT-43.md)

**Historia:** US-05 (RF-05)
**Estado:** 🔶 **entrega 1a (campana) construida y verificada en local el 2026-12-27**, en la rama `feature/us05-campana`
de los dos repos, con PR a `develop` abiertos ([PR #33](https://github.com/Citia-solutions/citia-backend/pull/33),
citia-frontend#29), **sin merge ni release**. Faltan las entregas 1b, 2, 3a y 3b
**Pruebas (2026-12-27, Postgres local):** 3302 unitarias (178 suites), 458 de integración (26 suites) y 520 e2e (23
suites), con lint y tipos limpios. Los e2e se corrieron con autorización del usuario. Uno falló en la corrida completa y
pasó tras corregir la prueba: `riesgo-citas` exigía que su migración fuera la última, y ya no lo era desde US-12
**Commits:** `ef3dbe3` (hechos de `solicitud`), `a686cc1` (persistencia), `a49fe85` (campana), `0c89bc2` y `da513ae`
(tests); en citia-frontend, `2c1e8b6` y `17b43f6` · filas 190 a 196 de la [TRAZABILIDAD](../TRAZABILIDAD.md)

---

## Qué hace (entrega 1a)

- Cuando un paciente **confirma, cancela o pide otra hora** desde su enlace, o **envía una solicitud** por el formulario
  público, el profesional ve una alerta en la app, con contador en el menú.
- Lo que hace el propio profesional, o el sistema, no genera alerta.
- El historial guarda 90 días, se filtra por no leídas y se marca una o todas. Tocar una alerta abre la cita o la bandeja.
- Responder una solicitud marca leída su alerta. También si la petición de otra hora se cierra sola: el paciente cancela,
  la cita se cierra o el profesional la mueve desde el voucher.
- **Todavía exige tener Citia abierta.** El aviso con la app cerrada llega con la entrega 2 (web push).

## Endpoints

| Método y ruta | Acceso | Qué hace |
|---|---|---|
| `GET /api/alertas?estado&cursor&limite` | JWT | historial del usuario, de la más reciente a la más antigua; 30 por página, máximo 100 |
| `GET /api/alertas/resumen` | JWT | `{noLeidas, ultimaEn}`; el frontend lo pide cada 30 s con la pestaña visible |
| `POST /api/alertas/leidas` | JWT | `{ids}` (1 a 100) **o** `{hasta}` → `{noLeidas}` |

`POST /api/publico/:tenantSlug/solicitudes` responde igual que antes. Por dentro, ahora guarda la solicitud y publica
`SolicitudCitaRecibida` en una transacción.

## Cómo funciona

1. El hecho se guarda en el outbox junto con el cambio ([ADR-12](../Decisions/ADR-12.md)).
2. `SuscriptorAlertas` crea una fila por destinatario: el dueño de la cita o, en una solicitud nueva, cada usuario de la
   organización. Un hecho repetido no duplica.
3. La pantalla se entera en la consulta siguiente. En total, hasta unos 35 segundos.
4. Si hay algo nuevo, se refrescan solos el contador de Solicitudes y la pantalla abierta (Resumen, Agenda, bandeja o
   Alertas). Con un formulario abierto, el refresco espera a que se cierre.

**Hechos nuevos, solo con ids:** `SolicitudCitaRecibida` (`{solicitudId}`) y `SolicitudCitaDescartada`
(`{solicitudId, citaId}`). `ReagendamientoSolicitado` ganó `inicio`, y `SolicitudCitaAceptada` se publica también cuando
el profesional mueve la cita desde el voucher.

## Esquema de BD

Migración `1750000026000-CreateAlertas`: una tabla nueva, `alertas`, sin tocar las existentes. No guarda nombres ni
textos: el nombre del paciente se lee al mostrarla. Un job diario (`alertas.purga`, 04:20) borra las de más de 90 días.

## Verificación en local (2026-12-27)

Con el backend y el frontend de la rama, una base aparte y una cuenta de prueba:

- [x] Cuatro acciones de pacientes con Resumen abierto → contador en 4 y Solicitudes en 2, **sin recargar**.
- [x] Tocar "Camila Soto canceló su cita…" → abre esa cita en la agenda, y el contador baja a 3. Al cerrarla, la URL
      vuelve a `/agenda`.
- [x] Rechazar una solicitud → su alerta queda leída.
- [x] El profesional cancela una cita → ninguna alerta.
- [x] *Marcar todas* → contador en cero. A 375 px, sin desborde.
- [ ] Un celular real, y el recorrido solo con teclado.

## Release

- **Primero el backend, después el frontend.** Al revés, `/alertas` muestra error hasta que llegue el backend.
- Sin variables de entorno nuevas. Las alertas cuentan desde el despliegue.
- Volver atrás el backend con la tabla creada es seguro; revertir la **migración** borra todas las alertas.
