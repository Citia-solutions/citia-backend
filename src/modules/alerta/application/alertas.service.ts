import { Alerta, TipoAlerta } from '../domain/alerta';
import {
  AlertaRepository,
  Destinatario,
  ResumenAlertas,
} from '../domain/alerta.repository';
import { LectorAlertas } from '../domain/lector-alertas';
import { aCursor, deCursor } from './cursor-alertas';

/** Alertas por página si la petición no dice cuántas, y el máximo. */
export const LIMITE_ALERTAS_DEFECTO = 30;
export const LIMITE_ALERTAS_MAXIMO = 100;

export interface ConsultaAlertas {
  soloNoLeidas: boolean;
  /** El `siguienteCursor` de la página anterior. */
  cursor?: string;
  limite: number;
}

/** Una alerta con el nombre leído al mostrarla (la tabla no lo guarda). */
export interface AlertaConNombre {
  alerta: Alerta;
  /** `null` si ya no existe, y SIEMPRE en `cita_riesgo_alto` (ADR-19 §7). */
  pacienteNombre: string | null;
}

export interface PaginaAlertas {
  alertas: AlertaConNombre[];
  /** `null` en la última página. */
  siguienteCursor: string | null;
}

/**
 * La campana (US-05, entrega 1a): historial, contador y marcas de leída de UN
 * usuario. El `Destinatario` sale del token.
 */
export class AlertasService {
  constructor(
    private readonly alertas: AlertaRepository,
    private readonly lector: LectorAlertas,
    private readonly reloj: () => Date = () => new Date(),
  ) {}

  /** @throws CursorAlertasInvalidoError (→ 400). */
  async listar(
    de: Destinatario,
    { soloNoLeidas, cursor, limite }: ConsultaAlertas,
  ): Promise<PaginaAlertas> {
    // Una de más: solo dice si queda otra página.
    const filas = await this.alertas.listar(de, {
      soloNoLeidas,
      despuesDe: cursor === undefined ? null : deCursor(cursor),
      limite: limite + 1,
    });
    const pagina = filas.slice(0, limite);
    return {
      alertas: await this.conNombres(de.tenantId, pagina),
      siguienteCursor:
        filas.length > limite ? aCursor(pagina[pagina.length - 1]) : null,
    };
  }

  resumen(de: Destinatario): Promise<ResumenAlertas> {
    return this.alertas.resumen(de);
  }

  /** Un id ajeno o inexistente se ignora sin decirlo. */
  async marcarLeidas(
    de: Destinatario,
    ids: readonly string[],
  ): Promise<{ noLeidas: number }> {
    await this.alertas.marcarLeidas(de, [...new Set(ids)], this.reloj());
    return this.pendientes(de);
  }

  /** Las ocurridas hasta `hasta` inclusive: una que llegó recién no se marca. */
  async marcarHasta(
    de: Destinatario,
    hasta: Date,
  ): Promise<{ noLeidas: number }> {
    await this.alertas.marcarLeidasHasta(de, hasta, this.reloj());
    return this.pendientes(de);
  }

  private async pendientes(de: Destinatario): Promise<{ noLeidas: number }> {
    const { noLeidas } = await this.alertas.resumen(de);
    return { noLeidas };
  }

  /** Una lectura por lote de citas y otra de solicitudes (sin N+1). */
  private async conNombres(
    tenantId: string,
    alertas: readonly Alerta[],
  ): Promise<AlertaConNombre[]> {
    // El riesgo habla de la cita, nunca del paciente: su nombre ni se pide.
    const nombrables = alertas.filter(
      (a) => a.tipo !== TipoAlerta.CITA_RIESGO_ALTO,
    );
    const citaIds = unicos(nombrables.map((a) => a.citaId));
    const solicitudIds = unicos(
      nombrables.filter((a) => a.citaId === null).map((a) => a.solicitudId),
    );
    const vacio = new Map<string, string>();
    const [porCita, porSolicitud] = await Promise.all([
      citaIds.length > 0
        ? this.lector.nombresPorCita(tenantId, citaIds)
        : vacio,
      solicitudIds.length > 0
        ? this.lector.nombresPorSolicitud(tenantId, solicitudIds)
        : vacio,
    ]);

    return alertas.map((alerta) => {
      const { tipo, citaId, solicitudId } = alerta;
      let nombre: string | undefined;
      if (tipo !== TipoAlerta.CITA_RIESGO_ALTO) {
        if (citaId !== null) nombre = porCita.get(citaId);
        else if (solicitudId !== null) nombre = porSolicitud.get(solicitudId);
      }
      return { alerta, pacienteNombre: nombre ?? null };
    });
  }
}

function unicos(ids: readonly (string | null)[]): string[] {
  return [...new Set(ids.filter((id): id is string => id !== null))];
}
