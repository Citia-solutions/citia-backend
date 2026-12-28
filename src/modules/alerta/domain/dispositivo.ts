import { ECDH } from 'node:crypto';

/** Dispositivos por usuario (ADR-19, A5): al activar uno más, sale el más antiguo. */
export const MAXIMO_DISPOSITIVOS_POR_USUARIO = 10;

/** Lo que entrega el navegador al suscribirse (Push API). */
export interface SuscripcionPush {
  /**
   * Dirección del servicio push para ESTE dispositivo. Junto a las claves
   * permite escribirle: nunca va a un log ni a una respuesta.
   */
  endpoint: string;
  claveP256dh: string;
  claveAuth: string;
}

/** Alta o verificación de un dispositivo. */
export interface DispositivoAVerificar extends SuscripcionPush {
  tenantId: string;
  usuarioId: string;
  /** Legible, para la lista de Mi perfil: "Chrome en Windows". */
  nombre: string;
}

/** Lo que se muestra al usuario. Sin `endpoint` ni claves. */
export interface Dispositivo {
  id: string;
  nombre: string;
  verificadoEn: Date;
}

/**
 * Servicios push conocidos (ADR-19 §4, A4). El destino lo entrega el
 * navegador: sin esta lista, una cuenta podría hacer que el servidor llame a
 * cualquier dirección. Un sufijo que empieza con punto admite subdominios.
 */
export const SERVICIOS_PUSH: readonly string[] = [
  'fcm.googleapis.com', // Chrome, Edge en Android, Opera, Samsung
  '.push.services.mozilla.com', // Firefox
  '.push.apple.com', // Safari, iOS y iPadOS
  '.notify.windows.com', // Edge en Windows
];

/** Largo máximo que se acepta y se guarda. */
export const LARGO_MAXIMO_ENDPOINT = 2048;

/** `true` si es una URL https, sin usuario ni puerto propio, de un servicio conocido. */
export function esDestinoPushPermitido(endpoint: string): boolean {
  if (endpoint.length > LARGO_MAXIMO_ENDPOINT) return false;
  // Un navegador manda ASCII; otra cosa podría no caber en el índice único.
  if (!/^[\x21-\x7e]+$/.test(endpoint)) return false;
  let url: URL;
  try {
    url = new URL(endpoint);
  } catch {
    return false;
  }
  if (url.protocol !== 'https:' || url.port !== '') return false;
  if (url.username !== '' || url.password !== '') return false;
  return SERVICIOS_PUSH.some((servicio) =>
    servicio.startsWith('.')
      ? url.hostname.endsWith(servicio)
      : url.hostname === servicio,
  );
}

/**
 * `true` si con ellas se puede cifrar un aviso: un punto P-256 sin comprimir y
 * un secreto de 16 bytes o más. Se revisa al activar, para que una suscripción
 * mal hecha no falle en cada envío.
 */
export function sonClavesPushValidas({
  claveP256dh,
  claveAuth,
}: Pick<SuscripcionPush, 'claveP256dh' | 'claveAuth'>): boolean {
  const punto = Buffer.from(claveP256dh, 'base64url');
  if (punto.length !== 65) return false;
  if (Buffer.from(claveAuth, 'base64url').length < 16) return false;
  try {
    ECDH.convertKey(punto, 'prime256v1');
    return true;
  } catch {
    return false; // 65 bytes que no son un punto de la curva
  }
}
