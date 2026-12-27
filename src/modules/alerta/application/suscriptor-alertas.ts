import {
  EventoEntregado,
  SuscriptorEventos,
} from '../../../shared/application/suscriptor-eventos';
import { TransactionContext } from '../../../shared/application/transaction-runner';
import { NuevaAlerta, TipoAlerta, TIPOS_CON_AVISO } from '../domain/alerta';
import { AlertaRepository } from '../domain/alerta.repository';
import { CanalPush } from '../domain/canal-push';
import { EnvioAlertaRepository } from '../domain/envio-alerta.repository';
import { LectorAlertas } from '../domain/lector-alertas';
import { EventoAlertaInvalidoError } from './evento-alerta-invalido.error';

// Los nombres van escritos aquí: `alerta` no importa módulos de negocio
// (ADR-19 §8).
export const CITA_CONFIRMADA = 'CitaConfirmada';
export const CITA_CANCELADA = 'CitaCancelada';
export const REAGENDAMIENTO_SOLICITADO = 'ReagendamientoSolicitado';
export const SOLICITUD_CITA_RECIBIDA = 'SolicitudCitaRecibida';
export const SOLICITUD_CITA_ACEPTADA = 'SolicitudCitaAceptada';
export const SOLICITUD_CITA_RECHAZADA = 'SolicitudCitaRechazada';
export const SOLICITUD_CITA_DESCARTADA = 'SolicitudCitaDescartada';

/**
 * Convierte hechos del outbox en alertas (US-05, ADR-19 §1–§3).
 *
 * | Hecho | Efecto |
 * |---|---|
 * | `CitaConfirmada`, `CitaCancelada` del paciente | una alerta al dueño de la cita |
 * | `ReagendamientoSolicitado` | una alerta al dueño de la cita |
 * | `SolicitudCitaRecibida` | una alerta a cada usuario de la organización |
 * | `SolicitudCitaAceptada`, `SolicitudCitaRechazada`, `SolicitudCitaDescartada` | marca leídas las de esa solicitud |
 *
 * **Lo que hace el profesional o el sistema nunca avisa**, y un hecho sin
 * actor (anterior a la Fase 3) tampoco.
 *
 * Sin orden y repetible (ADR-12 §4): la alerta registra algo que OCURRIÓ, así
 * que no compara estados; el único por usuario y evento descarta las
 * repeticiones. Si la solicitud ya no está por responder, su alerta nace
 * leída: da igual que el hecho que la resolvió se haya entregado antes.
 *
 * Las de `TIPOS_CON_AVISO` que no nacen leídas dejan además un envío push por
 * dispositivo, en la misma transacción (ADR-19 §4): aquí no se envía nada, lo
 * hace el job `alertas.push`. Sin claves VAPID no se crean envíos.
 *
 * Solo escribe con el `tx` recibido. Nada en los logs.
 */
export class SuscriptorAlertas extends SuscriptorEventos {
  readonly eventos: readonly string[] = [
    CITA_CONFIRMADA,
    CITA_CANCELADA,
    REAGENDAMIENTO_SOLICITADO,
    SOLICITUD_CITA_RECIBIDA,
    SOLICITUD_CITA_ACEPTADA,
    SOLICITUD_CITA_RECHAZADA,
    SOLICITUD_CITA_DESCARTADA,
  ];

  constructor(
    private readonly alertas: AlertaRepository,
    private readonly lector: LectorAlertas,
    private readonly envios: EnvioAlertaRepository,
    private readonly canal: CanalPush,
    private readonly reloj: () => Date = () => new Date(),
  ) {
    super();
  }

  async manejar(
    evento: EventoEntregado,
    tx: TransactionContext,
  ): Promise<void> {
    switch (evento.nombre) {
      case CITA_CONFIRMADA:
        return this.citaDelPaciente(evento, TipoAlerta.CITA_CONFIRMADA, tx);
      case CITA_CANCELADA:
        return this.citaDelPaciente(evento, TipoAlerta.CITA_CANCELADA, tx);
      case REAGENDAMIENTO_SOLICITADO:
        return this.otraHora(evento, tx);
      case SOLICITUD_CITA_RECIBIDA:
        return this.solicitudRecibida(evento, tx);
      case SOLICITUD_CITA_ACEPTADA:
      case SOLICITUD_CITA_RECHAZADA:
      case SOLICITUD_CITA_DESCARTADA:
        return this.alertas.marcarLeidasPorSolicitud(
          tenantDe(evento),
          campo(evento, 'solicitudId'),
          this.reloj(),
          tx,
        );
      // Cualquier otro nombre no es de este suscriptor: nada que hacer.
    }
  }

  private async citaDelPaciente(
    evento: EventoEntregado,
    tipo: TipoAlerta,
    tx: TransactionContext,
  ): Promise<void> {
    if (!loHizoElPaciente(evento)) return;
    await this.crear(
      [
        {
          tenantId: tenantDe(evento),
          usuarioId: campo(evento, 'usuarioId'),
          tipo,
          eventoId: evento.id,
          citaId: campo(evento, 'citaId'),
          solicitudId: null,
          inicioCita: fecha(evento, 'inicio', evento.payload.inicio),
          ocurridaEn: ocurridaEn(evento),
          leidaEn: null,
        },
      ],
      tx,
    );
  }

  private async otraHora(
    evento: EventoEntregado,
    tx: TransactionContext,
  ): Promise<void> {
    if (!loHizoElPaciente(evento)) return;
    const tenantId = tenantDe(evento);
    const solicitudId = campo(evento, 'solicitudId');
    // Los hechos anteriores a US-05 no traen `inicio`: la alerta va sin hora.
    const inicio = evento.payload.inicio ?? null;
    const alerta: NuevaAlerta = {
      tenantId,
      usuarioId: campo(evento, 'usuarioId'),
      tipo: TipoAlerta.OTRA_HORA_SOLICITADA,
      eventoId: evento.id,
      citaId: campo(evento, 'citaId'),
      solicitudId,
      inicioCita: inicio === null ? null : fecha(evento, 'inicio', inicio),
      ocurridaEn: ocurridaEn(evento),
      leidaEn: await this.leidaAlNacer(tenantId, solicitudId, tx),
    };
    await this.crear([alerta], tx);
  }

  private async solicitudRecibida(
    evento: EventoEntregado,
    tx: TransactionContext,
  ): Promise<void> {
    const tenantId = tenantDe(evento);
    const solicitudId = campo(evento, 'solicitudId');
    const ocurrida = ocurridaEn(evento);
    const leidaEn = await this.leidaAlNacer(tenantId, solicitudId, tx);
    // Una solicitud nueva no tiene dueño: le llega a toda la organización.
    const usuarios = await this.lector.usuariosDe(tenantId, tx);
    if (usuarios.length === 0) return;
    await this.crear(
      usuarios.map((usuarioId) => ({
        tenantId,
        usuarioId,
        tipo: TipoAlerta.SOLICITUD_RECIBIDA,
        eventoId: evento.id,
        citaId: null,
        solicitudId,
        inicioCita: null,
        ocurridaEn: ocurrida,
        leidaEn,
      })),
      tx,
    );
  }

  /** Las alertas de UN hecho: comparten tipo y marca de leída. */
  private async crear(
    alertas: readonly NuevaAlerta[],
    tx: TransactionContext,
  ): Promise<void> {
    const creadas = await this.alertas.crear(alertas, tx);
    const avisan = alertas.every(
      (a) => TIPOS_CON_AVISO.includes(a.tipo) && a.leidaEn === null,
    );
    if (creadas.length > 0 && avisan && this.canal.clavePublica !== null) {
      await this.envios.crearPush(creadas, this.reloj(), tx);
    }
  }

  /** `null` si sigue por responder; si no, ahora: la alerta nace leída. */
  private async leidaAlNacer(
    tenantId: string,
    solicitudId: string,
    tx: TransactionContext,
  ): Promise<Date | null> {
    const porResponder = await this.lector.solicitudPorResponder(
      tenantId,
      solicitudId,
      tx,
    );
    return porResponder ? null : this.reloj();
  }
}

function loHizoElPaciente(evento: EventoEntregado): boolean {
  const actor = evento.payload?.actor;
  return (
    typeof actor === 'object' &&
    actor !== null &&
    (actor as { tipo?: unknown }).tipo === 'paciente'
  );
}

function tenantDe(evento: EventoEntregado): string {
  return texto(evento, 'tenantId', evento.tenantId);
}

function campo(evento: EventoEntregado, nombre: string): string {
  return texto(evento, nombre, evento.payload?.[nombre]);
}

function ocurridaEn(evento: EventoEntregado): Date {
  return fecha(evento, 'ocurridoEn', evento.ocurridoEn);
}

function texto(
  evento: EventoEntregado,
  nombre: string,
  valor: unknown,
): string {
  if (typeof valor !== 'string' || valor.trim() === '') {
    throw new EventoAlertaInvalidoError(evento.nombre, nombre);
  }
  return valor;
}

/** Un `Date` o un texto ISO (así llega un `Date` desde el payload `jsonb`). */
function fecha(evento: EventoEntregado, nombre: string, valor: unknown): Date {
  if (valor instanceof Date || typeof valor === 'string') {
    const instante = new Date(valor);
    if (!Number.isNaN(instante.getTime())) return instante;
  }
  throw new EventoAlertaInvalidoError(evento.nombre, nombre);
}
