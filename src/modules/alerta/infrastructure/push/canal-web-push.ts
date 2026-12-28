import { RequestOptions, sendNotification } from 'web-push';

import {
  CanalPush,
  MensajePush,
  ResultadoPush,
  TipoResultadoPush,
} from '../../domain/canal-push';
import {
  esDestinoPushPermitido,
  sonClavesPushValidas,
} from '../../domain/dispositivo';

/** Sin respuesta del servicio en este tiempo, se corta. */
export const TIEMPO_MAXIMO_WEB_PUSH_MS = 10_000;

/** Las tres variables `VAPID_*`, ya validadas al arrancar. */
export interface ClavesVapid {
  publica: string;
  privada: string;
  contacto: string;
}

/** `sendNotification` de `web-push`; se reemplaza para probar sin red. */
export type EnviarWebPush = (
  suscripcion: { endpoint: string; keys: { p256dh: string; auth: string } },
  contenido: string,
  opciones: RequestOptions,
) => Promise<{ statusCode: number }>;

/**
 * Web push con VAPID (US-05, ADR-19 §4). `claves = null` si no están cargadas:
 * el push está apagado (A7).
 *
 * Vuelve a validar el destino aunque el alta ya lo hizo: es lo último antes de
 * que el servidor llame a una dirección que entregó un navegador (A4).
 *
 * De un error solo sale un código corto. El de `web-push` trae el `endpoint`:
 * nunca se registra ni se propaga.
 */
export class CanalWebPush extends CanalPush {
  readonly clavePublica: string | null;

  constructor(
    private readonly claves: ClavesVapid | null,
    private readonly enviarWebPush: EnviarWebPush = sendNotification,
  ) {
    super();
    this.clavePublica = claves?.publica ?? null;
  }

  async enviar({
    destino,
    contenido,
    vigenciaSeg,
  }: MensajePush): Promise<ResultadoPush> {
    if (this.claves === null) return rechazado('sin_claves_vapid');
    if (!esDestinoPushPermitido(destino.endpoint)) {
      return rechazado('destino_no_permitido');
    }
    if (!sonClavesPushValidas(destino)) return rechazado('claves_dispositivo');

    try {
      const { statusCode } = await this.enviarWebPush(
        {
          endpoint: destino.endpoint,
          keys: { p256dh: destino.claveP256dh, auth: destino.claveAuth },
        },
        contenido,
        {
          // Por llamada: `setVapidDetails` es global a la librería.
          vapidDetails: {
            subject: this.claves.contacto,
            publicKey: this.claves.publica,
            privateKey: this.claves.privada,
          },
          TTL: vigenciaSeg,
          urgency: 'high',
          contentEncoding: 'aes128gcm',
          timeout: TIEMPO_MAXIMO_WEB_PUSH_MS,
        },
      );
      return { tipo: TipoResultadoPush.ACEPTADO, codigo: `http_${statusCode}` };
    } catch (error: unknown) {
      return clasificar(error);
    }
  }
}

function rechazado(codigo: string): ResultadoPush {
  return { tipo: TipoResultadoPush.RECHAZADO, codigo };
}

function clasificar(error: unknown): ResultadoPush {
  const { statusCode, code, message } = (error ?? {}) as {
    statusCode?: unknown;
    code?: unknown;
    message?: unknown;
  };
  if (typeof statusCode === 'number') {
    return { tipo: tipoDeHttp(statusCode), codigo: `http_${statusCode}` };
  }
  // El texto que pone `web-push` al cortar por `timeout`; no trae código.
  if (message === 'Socket timeout' || code === 'ETIMEDOUT') {
    return { tipo: TipoResultadoPush.TRANSITORIO, codigo: 'tiempo_agotado' };
  }
  // Los errores de red de Node traen código (ECONNRESET, ENOTFOUND…). Los
  // `ERR_*` que no son de TLS, y los que no traen, son de armar la petición.
  if (typeof code === 'string' && !/^ERR_(?!TLS_|SSL_)/.test(code)) {
    return { tipo: TipoResultadoPush.TRANSITORIO, codigo: 'red' };
  }
  return rechazado('armado');
}

function tipoDeHttp(estado: number): TipoResultadoPush {
  if (estado === 404 || estado === 410) {
    return TipoResultadoPush.DISPOSITIVO_VENCIDO;
  }
  return estado === 429 || estado >= 500
    ? TipoResultadoPush.TRANSITORIO
    : TipoResultadoPush.RECHAZADO;
}
