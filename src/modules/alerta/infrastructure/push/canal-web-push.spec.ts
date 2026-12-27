import { createECDH, randomBytes } from 'node:crypto';

import {
  generateRequestDetails,
  generateVAPIDKeys,
  WebPushError,
} from 'web-push';

import { MensajePush } from '../../domain/canal-push';
import { CanalWebPush, EnviarWebPush } from './canal-web-push';

const CLAVES = {
  publica: 'la-publica',
  privada: 'la-privada',
  contacto: 'https://citiahealth.cl',
};
const ENDPOINT = 'https://fcm.googleapis.com/fcm/send/endpoint-secreto';
const DESTINO = {
  endpoint: ENDPOINT,
  claveP256dh: createECDH('prime256v1').generateKeys('base64url'),
  claveAuth: randomBytes(16).toString('base64url'),
};
const MENSAJE: MensajePush = {
  destino: DESTINO,
  contenido: '{"v":1}',
  vigenciaSeg: 600,
};

describe('CanalWebPush (US-05, ADR-19 §4)', () => {
  let enviar: jest.Mock<ReturnType<EnviarWebPush>, Parameters<EnviarWebPush>>;
  let canal: CanalWebPush;

  const http = (estado: number) =>
    new WebPushError(
      'Received unexpected response code',
      estado,
      {},
      'cuerpo secreto',
      ENDPOINT,
    );
  const conCodigo = (code: string, message = `falló ${ENDPOINT}`) =>
    Object.assign(new Error(message), { code });

  beforeEach(() => {
    enviar = jest
      .fn<ReturnType<EnviarWebPush>, Parameters<EnviarWebPush>>()
      .mockResolvedValue({ statusCode: 201 });
    canal = new CanalWebPush(CLAVES, enviar);
  });

  it('arma la llamada: claves VAPID por llamada, TTL, urgencia, cifrado y tope', async () => {
    expect(await canal.enviar(MENSAJE)).toEqual({
      tipo: 'aceptado',
      codigo: 'http_201',
    });
    expect(enviar).toHaveBeenCalledWith(
      {
        endpoint: ENDPOINT,
        keys: { p256dh: DESTINO.claveP256dh, auth: DESTINO.claveAuth },
      },
      '{"v":1}',
      {
        vapidDetails: {
          subject: 'https://citiahealth.cl',
          publicKey: 'la-publica',
          privateKey: 'la-privada',
        },
        TTL: 600,
        urgency: 'high',
        contentEncoding: 'aes128gcm',
        timeout: 10_000,
      },
    );
  });

  it('la librería acepta esas opciones y cifra el contenido (sin red)', async () => {
    // Arrange — todo lo de `sendNotification` salvo la llamada
    const { publicKey, privateKey } = generateVAPIDKeys();
    let peticion: ReturnType<typeof generateRequestDetails> | undefined;
    canal = new CanalWebPush(
      { publica: publicKey, privada: privateKey, contacto: CLAVES.contacto },
      (suscripcion, contenido, opciones) => {
        peticion = generateRequestDetails(suscripcion, contenido, opciones);
        return Promise.resolve({ statusCode: 201 });
      },
    );

    // Act
    const resultado = await canal.enviar(MENSAJE);

    // Assert
    expect(resultado.tipo).toBe('aceptado');
    expect(peticion).toMatchObject({
      endpoint: ENDPOINT,
      headers: { TTL: 600, Urgency: 'high', 'Content-Encoding': 'aes128gcm' },
    });
    expect(peticion?.headers.Authorization).toContain(`k=${publicKey}`);
    expect(peticion?.body?.includes('"v":1')).toBe(false);
  });

  it.each<[string, unknown, string, string]>([
    ['404', http(404), 'dispositivo_vencido', 'http_404'],
    ['410', http(410), 'dispositivo_vencido', 'http_410'],
    ['429', http(429), 'transitorio', 'http_429'],
    ['500', http(500), 'transitorio', 'http_500'],
    ['503', http(503), 'transitorio', 'http_503'],
    ['400', http(400), 'rechazado', 'http_400'],
    ['401', http(401), 'rechazado', 'http_401'],
    ['403', http(403), 'rechazado', 'http_403'],
    ['413', http(413), 'rechazado', 'http_413'],
    ['conexión cortada', conCodigo('ECONNRESET'), 'transitorio', 'red'],
    ['sin DNS', conCodigo('ENOTFOUND'), 'transitorio', 'red'],
    [
      'certificado',
      conCodigo('ERR_TLS_CERT_ALTNAME_INVALID'),
      'transitorio',
      'red',
    ],
    [
      'el corte de web-push',
      new Error('Socket timeout'),
      'transitorio',
      'tiempo_agotado',
    ],
    [
      'el corte del sistema',
      conCodigo('ETIMEDOUT'),
      'transitorio',
      'tiempo_agotado',
    ],
    ['cifrado', conCodigo('ERR_CRYPTO_ECDH'), 'rechazado', 'armado'],
    ['otro error', new Error(ENDPOINT), 'rechazado', 'armado'],
    ['algo que no es un error', undefined, 'rechazado', 'armado'],
  ])('%s: %s', async (_caso, error, tipo, codigo) => {
    enviar.mockRejectedValue(error);
    const resultado = await canal.enviar(MENSAJE);
    // Igualdad exacta: ni el endpoint ni el cuerpo salen del adaptador.
    expect(resultado).toEqual({ tipo, codigo });
  });

  it('vuelve a validar el destino antes de llamar', async () => {
    expect(
      await canal.enviar({
        ...MENSAJE,
        destino: { ...DESTINO, endpoint: 'https://169.254.169.254/x' },
      }),
    ).toEqual({ tipo: 'rechazado', codigo: 'destino_no_permitido' });
    expect(enviar).not.toHaveBeenCalled();
  });

  it.each([
    ['p256dh corta', { claveP256dh: 'abc' }],
    [
      'p256dh fuera de la curva',
      { claveP256dh: Buffer.alloc(65, 4).toString('base64url') },
    ],
    ['auth corta', { claveAuth: 'abc' }],
  ])('claves ilegibles (%s): rechazado sin llamar', async (_caso, claves) => {
    expect(
      await canal.enviar({ ...MENSAJE, destino: { ...DESTINO, ...claves } }),
    ).toEqual({ tipo: 'rechazado', codigo: 'claves_dispositivo' });
    expect(enviar).not.toHaveBeenCalled();
  });

  it('sin claves VAPID: apagado, y no llama', async () => {
    canal = new CanalWebPush(null, enviar);
    expect(canal.clavePublica).toBeNull();
    expect(await canal.enviar(MENSAJE)).toEqual({
      tipo: 'rechazado',
      codigo: 'sin_claves_vapid',
    });
    expect(enviar).not.toHaveBeenCalled();
  });

  it('expone solo la clave pública', () => {
    expect(canal.clavePublica).toBe('la-publica');
  });
});
