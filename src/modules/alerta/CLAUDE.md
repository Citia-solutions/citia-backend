# Módulo: alerta

Alertas al profesional (US-05, RF-05). Diseño en [ADR-19](../../../context/Decisions/ADR-19.md); plan y contrato en
`context/US/05-alertas-profesional.md` (**el plan manda**). Hoy existen la **1a** (campana) y la **2** (web push).
Sin riesgo alto (1b) ni correo de respaldo (3).

**Qué hace:** convierte hechos del outbox en alertas del usuario, las lista, cuenta y marca como leídas, y avisa de
algunas a los dispositivos que el usuario activó.

## Estructura

```
src/modules/alerta/
├── domain/                              ← alerta, dispositivo, envio-alerta, canal-push y los puertos
├── application/
│   ├── suscriptor-alertas.ts            ← hechos → alertas y envíos push (tabla de abajo)
│   ├── evento-alerta-invalido.error.ts  ← hecho mal formado (reintento → carta muerta)
│   ├── alertas.service.ts               ← listar, resumen, marcarLeidas, marcarHasta
│   ├── cursor-alertas.ts                ← cursor opaco (`ocurridaEn|id`); inválido → 400
│   ├── purga-alertas.service.ts         ← más de 90 días
│   ├── dispositivos.service.ts          ← clave, listar, verificar, borrar
│   ├── acuse-push.service.ts            ← el dispositivo avisó que lo recibió
│   ├── enviar-push.service.ts           ← un tick de `alertas.push`
│   └── contenido-push.ts                ← textos y enlace del aviso (contrato con `public/sw.js`)
├── infrastructure/
│   ├── persistence/                     ← entidades ORM, adaptadores y SqlLectorAlertas (ADR-17)
│   ├── push/canal-web-push.ts           ← lo único que conoce `web-push`
│   └── planificacion/                   ← `alertas.purga` (04:20 en APP_TZ) y `alertas.push` (cada 5 s)
├── integration/                         ← contra Postgres (npm run test:integration)
├── presentation/                        ← AlertasController, DispositivosController, AcusePushController y dto/
├── alerta.module.ts                     ← registra el suscriptor (onModuleInit)
└── alerta-planificacion.module.ts       ← los jobs; lo importa solo AppModule
```

## Endpoints (prefijo global `/api`, con JWT salvo el acuse)

| Método | Ruta | Respuesta |
|---|---|---|
| GET | `/alertas?estado=todas\|no_leidas&cursor&limite` | `{ alertas: [{ id, tipo, ocurridaEn, leidaEn, citaId, solicitudId, inicioCita, pacienteNombre }], siguienteCursor }` |
| GET | `/alertas/resumen` | `{ noLeidas, ultimaEn, ultimoAvisoEn }`; el frontend lo consulta cada 30 s |
| POST | `/alertas/leidas` | cuerpo `{ ids }` (1 a 100) **o** `{ hasta }` (instante con zona, inclusive) → 200 `{ noLeidas }` |
| GET | `/alertas/dispositivos/clave` | `{ activo, clavePublica }` |
| GET | `/alertas/dispositivos` | `{ dispositivos: [{ id, nombre, verificadoEn }] }` |
| POST | `/alertas/dispositivos` | alta o verificación, `{ endpoint, claves: { p256dh, auth }, nombre }` → 200 `{ id, nombre, verificadoEn }`; 400 si el servicio no es conocido, 409 con el push apagado |
| DELETE | `/alertas/dispositivos/:id` | 204, también con un id ajeno |
| POST | `/publico/push/acuse` | **sin sesión**, `{ envioId }` en JSON → 204 siempre; 60 por minuto por IP |

- `limite`: 30 por defecto, 100 como máximo. `siguienteCursor` es `null` en la última página.
- Un id ajeno o inexistente se ignora: la respuesta no revela nada.
- `ultimoAvisoEn`: la más reciente **sin leer** de `TIPOS_CON_AVISO`. Es lo que mira el frontend para sonar.

## Qué hace cada hecho

| Hecho | Efecto |
|---|---|
| `CitaConfirmada`, `CitaCancelada`, `ReagendamientoSolicitado`, con `actor.tipo = 'paciente'` | una alerta al dueño de la cita |
| `SolicitudCitaRecibida` | una alerta a cada usuario de la organización |
| `SolicitudCitaAceptada`, `SolicitudCitaRechazada`, `SolicitudCitaDescartada` | marca leídas las alertas de esa solicitud, de todos |

## Web push

- **El suscriptor no envía:** deja un envío por dispositivo en la transacción de la alerta, solo para `TIPOS_CON_AVISO`
  (cancelación, otra hora y solicitud nueva) y si no nace leída. Lo manda `alertas.push`, un envío por transacción.
- **Se omite**, con su motivo, si ya se leyó, no hay dispositivo, se verificó antes de `sesiones_validas_desde` o pasaron
  4 horas del hecho.
- 404 o 410 borra el dispositivo; 429, 5xx y red reintentan hasta 5 veces; otro 4xx queda `fallido` y deja un log
  `error` con `alerta: 'alertas.push_rechazado'`: son las claves o el contenido.
- **Sin claves `VAPID_*`** la app arranca, el job no se registra (`alertas.push_inactivo`), no se crean envíos y la
  campana funciona.
- **El aviso no lleva el nombre ni ids del paciente:** se ve con la pantalla bloqueada.
- **El `endpoint` y las claves del navegador nunca salen** a un log, a una respuesta ni a un error. El destino se valida
  contra `SERVICIOS_PUSH` al activar y otra vez antes de llamar.
- Pruebas: el canal se reemplaza por `CanalPushFalso`. Ninguna llama a un servicio push real.

## Reglas del módulo

- **Lo que hace el profesional o el sistema nunca avisa.** Un hecho sin actor tampoco.
- **Una alerta registra algo que ocurrió, no un estado.** No comparar estados ni depender del orden de llegada: lo
  vigila `suscriptor-alertas.desorden.spec.ts` (720 permutaciones, con repeticiones).
- Si la solicitud ya no está por responder, su alerta **nace leída**.
- Una petición de otra hora que se cierra fuera de la bandeja también publica su hecho (`SuscriptorSolicitudes`), así
  que su alerta queda leída.
- **La tabla no guarda nombres ni textos.** El nombre se lee al listar; el texto lo pone el frontend.
- **`cita_riesgo_alto` nunca lleva nombre**, ni se pide al lector (ADR-19 §7). Nadie crea ese tipo todavía.
- **El usuario y la organización salen del token**, nunca de la petición.
- **Dependencias:** no importa servicios ni módulos de negocio, y nadie lo importa (ADR-19 §8). Los nombres de los
  hechos van escritos en `suscriptor-alertas.ts`.
- **Logs:** solo ids, conteos y códigos.
