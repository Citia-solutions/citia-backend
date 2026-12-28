import {
  formatearFechaEnZona,
  formatearFechaLargaEnZona,
  formatearHoraEnZona,
} from '../../../shared/domain/timezone';
import { TipoAlerta } from '../domain/alerta';
import { EnvioPush } from '../domain/envio-alerta';

/** Lo que recibe el service worker (contrato con `public/sw.js`). */
export interface ContenidoPush {
  v: 1;
  /** Con él, el service worker acusa recibo. */
  envioId: string;
  alertaId: string;
  titulo: string;
  cuerpo: string;
  /** Ruta interna del frontend. */
  url: string;
  /** ISO 8601. */
  ocurridaEn: string;
}

/** La alerta no es de `TIPOS_CON_AVISO`: nadie debió crearle un envío. */
export class AlertaSinAvisoError extends Error {
  constructor(tipo: TipoAlerta) {
    super(`El tipo ${tipo} no sale de la app`);
    this.name = 'AlertaSinAvisoError';
  }
}

/**
 * El aviso de una alerta (US-05, ADR-19 §4). Se ve con la pantalla bloqueada:
 * **sin nombre ni ids del paciente** (D5). `ahora` solo decide si la fecha
 * lleva el mes; `tz` es `APP_TZ`.
 */
export function armarContenidoPush(
  envioId: string,
  alerta: Pick<
    EnvioPush['alerta'],
    'id' | 'tipo' | 'citaId' | 'inicioCita' | 'ocurridaEn'
  >,
  ahora: Date,
  tz: string,
): ContenidoPush {
  return {
    v: 1,
    envioId,
    alertaId: alerta.id,
    ...textoYDestino(alerta, ahora, tz),
    ocurridaEn: alerta.ocurridaEn.toISOString(),
  };
}

function textoYDestino(
  {
    tipo,
    citaId,
    inicioCita,
  }: Pick<EnvioPush['alerta'], 'tipo' | 'citaId' | 'inicioCita'>,
  ahora: Date,
  tz: string,
): Pick<ContenidoPush, 'titulo' | 'cuerpo' | 'url'> {
  const cuando =
    inicioCita === null ? '' : ` del ${fechaDeCita(inicioCita, ahora, tz)}`;
  switch (tipo) {
    case TipoAlerta.CITA_CANCELADA:
      return {
        titulo: 'Cita cancelada',
        cuerpo: `Un paciente canceló su cita${cuando}`,
        url:
          citaId === null
            ? '/agenda'
            : `/agenda?cita=${encodeURIComponent(citaId)}`,
      };
    case TipoAlerta.OTRA_HORA_SOLICITADA:
      return {
        titulo: 'Piden otra hora',
        cuerpo: `Un paciente pidió otra hora para su cita${cuando}`,
        url: '/solicitudes',
      };
    case TipoAlerta.SOLICITUD_RECIBIDA:
      return {
        titulo: 'Solicitud nueva',
        cuerpo: 'Un paciente pidió una hora desde tu enlace de agenda',
        url: '/solicitudes',
      };
    default:
      throw new AlertaSinAvisoError(tipo);
  }
}

/** "martes 29 a las 15:00"; con el mes si no es el actual de la clínica. */
function fechaDeCita(inicio: Date, ahora: Date, tz: string): string {
  const mesDe = (instante: Date) =>
    formatearFechaEnZona(instante, tz).slice(0, 'AAAA-MM'.length);
  const larga = formatearFechaLargaEnZona(inicio, tz, { conHora: false });
  const fecha = mesDe(inicio) === mesDe(ahora) ? larga.split(' de ')[0] : larga;
  return `${fecha} a las ${formatearHoraEnZona(inicio, tz)}`;
}
