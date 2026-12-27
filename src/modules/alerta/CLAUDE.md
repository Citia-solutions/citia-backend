# Módulo: alerta

Alertas al profesional (US-05, RF-05). Diseño en [ADR-19](../../../context/Decisions/ADR-19.md); plan y contrato en
`context/US/05-alertas-profesional.md` (**el plan manda**). Hoy existe la **entrega 1a**: la campana. Sin riesgo alto
(1b), web push (2) ni correo de respaldo (3).

**Qué hace:** convierte hechos del outbox en alertas del usuario, y las lista, cuenta y marca como leídas.

## Estructura

```
src/modules/alerta/
├── domain/                              ← Alerta, TipoAlerta, RETENCION_ALERTAS_DIAS y los dos puertos
├── application/
│   ├── suscriptor-alertas.ts            ← hechos → alertas (tabla de abajo)
│   ├── evento-alerta-invalido.error.ts  ← hecho mal formado (reintento → carta muerta)
│   ├── alertas.service.ts               ← listar, resumen, marcarLeidas, marcarHasta
│   ├── cursor-alertas.ts                ← cursor opaco (`ocurridaEn|id`); inválido → 400
│   └── purga-alertas.service.ts         ← más de 90 días
├── infrastructure/
│   ├── persistence/                     ← entidad ORM, adaptador y SqlLectorAlertas (ADR-17)
│   └── planificacion/                   ← job `alertas.purga`, 04:20 en APP_TZ
├── integration/                         ← contra Postgres (npm run test:integration)
├── presentation/                        ← AlertasController y dto/
├── alerta.module.ts                     ← registra el suscriptor (onModuleInit)
└── alerta-planificacion.module.ts       ← el job; lo importa solo AppModule
```

## Endpoints (prefijo global `/api`, todos con JWT)

| Método | Ruta | Respuesta |
|---|---|---|
| GET | `/alertas?estado=todas\|no_leidas&cursor&limite` | `{ alertas: [{ id, tipo, ocurridaEn, leidaEn, citaId, solicitudId, inicioCita, pacienteNombre }], siguienteCursor }` |
| GET | `/alertas/resumen` | `{ noLeidas, ultimaEn }`; el frontend lo consulta cada 30 s |
| POST | `/alertas/leidas` | cuerpo `{ ids }` (1 a 100) **o** `{ hasta }` (instante con zona, inclusive) → 200 `{ noLeidas }` |

- `limite`: 30 por defecto, 100 como máximo. `siguienteCursor` es `null` en la última página.
- Un id ajeno o inexistente se ignora: la respuesta no revela nada.

## Qué hace cada hecho

| Hecho | Efecto |
|---|---|
| `CitaConfirmada`, `CitaCancelada`, `ReagendamientoSolicitado`, con `actor.tipo = 'paciente'` | una alerta al dueño de la cita |
| `SolicitudCitaRecibida` | una alerta a cada usuario de la organización |
| `SolicitudCitaAceptada`, `SolicitudCitaRechazada`, `SolicitudCitaDescartada` | marca leídas las alertas de esa solicitud, de todos |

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
