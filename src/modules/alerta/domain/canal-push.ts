import { SuscripcionPush } from './dispositivo';

export interface MensajePush {
  destino: SuscripcionPush;
  /** El contenido (JSON). Viaja cifrado hasta el navegador. */
  contenido: string;
  /** Segundos que el servicio lo guarda si el dispositivo está apagado. */
  vigenciaSeg: number;
}

export enum TipoResultadoPush {
  /** El servicio lo aceptó; no prueba que llegó. */
  ACEPTADO = 'aceptado',
  /** 404 o 410: la suscripción ya no existe. */
  DISPOSITIVO_VENCIDO = 'dispositivo_vencido',
  /** 429, 5xx, red o tiempo agotado: se reintenta. */
  TRANSITORIO = 'transitorio',
  /** Otro 4xx: es un problema nuestro (claves o contenido). */
  RECHAZADO = 'rechazado',
}

export interface ResultadoPush {
  tipo: TipoResultadoPush;
  /** `http_403`, `red`, `tiempo_agotado`… Nunca el `endpoint` ni el cuerpo. */
  codigo: string;
}

/** Puerto del envío push. No lanza por errores del servicio: los devuelve. */
export abstract class CanalPush {
  /** Clave pública VAPID, o `null` sin claves cargadas: el push está apagado (A7). */
  abstract readonly clavePublica: string | null;

  abstract enviar(mensaje: MensajePush): Promise<ResultadoPush>;
}
