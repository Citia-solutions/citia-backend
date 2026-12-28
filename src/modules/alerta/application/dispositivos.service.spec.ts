import { createECDH, randomBytes } from 'node:crypto';

import {
  AlertaRepositoryEnMemoria,
  CanalPushFalso,
  DispositivoRepositoryEnMemoria,
  EnvioAlertaRepositoryEnMemoria,
  LectorAlertasEnMemoria,
} from '../../../../test/support/alertas-en-memoria';
import { TransaccionesSoporteEnMemoria } from '../../../../test/support/soporte-en-memoria';
import { TipoAlerta } from '../domain/alerta';
import { AcusePushService } from './acuse-push.service';
import { ClavesPushInvalidasError } from './claves-push-invalidas.error';
import { DestinoPushNoPermitidoError } from './destino-push-no-permitido.error';
import { DispositivosService } from './dispositivos.service';
import { PushApagadoError } from './push-apagado.error';

const YO = { tenantId: 'tenant-1', usuarioId: 'yo' };
const COLEGA = { tenantId: 'tenant-1', usuarioId: 'colega' };
const AHORA = new Date('2026-12-28T12:00:00.000Z');
const SUSCRIPCION = {
  endpoint: 'https://fcm.googleapis.com/fcm/send/abc',
  claveP256dh: createECDH('prime256v1').generateKeys('base64url'),
  claveAuth: randomBytes(16).toString('base64url'),
  nombre: 'Chrome en Windows',
};

describe('DispositivosService (US-05)', () => {
  let repo: DispositivoRepositoryEnMemoria;
  let lector: LectorAlertasEnMemoria;
  let canal: CanalPushFalso;
  let ahora: Date;
  let service: DispositivosService;

  beforeEach(() => {
    repo = new DispositivoRepositoryEnMemoria();
    lector = new LectorAlertasEnMemoria();
    canal = new CanalPushFalso('la-publica');
    ahora = AHORA;
    service = new DispositivosService(
      new TransaccionesSoporteEnMemoria(),
      repo,
      lector,
      canal,
      () => ahora,
    );
  });

  it('clave: con claves VAPID y sin ellas', () => {
    expect(service.clave()).toEqual({
      activo: true,
      clavePublica: 'la-publica',
    });
    canal.clavePublica = null;
    expect(service.clave()).toEqual({ activo: false, clavePublica: null });
  });

  it('alta y verificación: el mismo id, con la fecha nueva', async () => {
    const alta = await service.verificar(YO, SUSCRIPCION);
    ahora = new Date(AHORA.getTime() + 1000);
    const otra = await service.verificar(YO, SUSCRIPCION);
    expect(otra).toEqual({
      id: alta.id,
      nombre: 'Chrome en Windows',
      verificadoEn: ahora,
    });
    expect(repo.filas).toHaveLength(1);
  });

  it('un navegador que cambia de usuario pasa al nuevo, con otro id', async () => {
    const mio = await service.verificar(YO, SUSCRIPCION);
    const suyo = await service.verificar(COLEGA, SUSCRIPCION);
    expect(suyo.id).not.toBe(mio.id);
    expect(await service.listar(YO)).toEqual([]);
    expect(await service.listar(COLEGA)).toEqual([suyo]);
  });

  it('apagado: no se activa nada, y la lista sigue funcionando', async () => {
    canal.clavePublica = null;
    await expect(service.verificar(YO, SUSCRIPCION)).rejects.toThrow(
      PushApagadoError,
    );
    expect(await service.listar(YO)).toEqual([]);
  });

  it.each([
    'https://evil.cl/fcm/send/abc',
    'https://fcm.googleapis.com.evil.cl/x',
    'https://push.apple.com.evil.cl/x',
    'http://fcm.googleapis.com/fcm/send/abc',
    'https://fcm.googleapis.com:8443/x',
    'https://usuario:clave@fcm.googleapis.com/x',
    'https://127.0.0.1/x',
    `https://fcm.googleapis.com/${'a'.repeat(2048)}`,
    'no es una url',
    '',
  ])('destino no permitido (%.60s): error sin el valor', async (endpoint) => {
    const error: unknown = await service
      .verificar(YO, { ...SUSCRIPCION, endpoint })
      .catch((e: unknown) => e);
    expect(error).toBeInstanceOf(DestinoPushNoPermitidoError);
    if (endpoint) expect((error as Error).message).not.toContain(endpoint);
    expect(repo.filas).toEqual([]);
  });

  it.each([
    ['corta', { claveP256dh: 'abc' }],
    [
      'fuera de la curva',
      { claveP256dh: Buffer.alloc(65, 4).toString('base64url') },
    ],
    ['auth corta', { claveAuth: 'abc' }],
  ])('claves que no sirven para cifrar (%s): no se guarda', async (_, mal) => {
    await expect(
      service.verificar(YO, { ...SUSCRIPCION, ...mal }),
    ).rejects.toBeInstanceOf(ClavesPushInvalidasError);
    expect(repo.filas).toEqual([]);
  });

  it.each([
    'https://fcm.googleapis.com/fcm/send/abc',
    'https://updates.push.services.mozilla.com/wpush/v2/abc',
    'https://web.push.apple.com/abc',
    'https://wns2-by3p.notify.windows.com/w/?token=abc',
  ])('destino permitido: %s', async (endpoint) => {
    await service.verificar(YO, { ...SUSCRIPCION, endpoint });
    expect(repo.filas).toHaveLength(1);
  });

  it('la lista no muestra los verificados antes del corte de sesiones', async () => {
    await service.verificar(YO, SUSCRIPCION);
    ahora = new Date(AHORA.getTime() + 5000);
    const nuevo = await service.verificar(YO, {
      ...SUSCRIPCION,
      endpoint: `${SUSCRIPCION.endpoint}-2`,
    });
    lector.cortes.set('tenant-1/yo', ahora);
    expect(await service.listar(YO)).toEqual([nuevo]);
  });

  it('borrar: el propio; uno ajeno se ignora', async () => {
    const { id } = await service.verificar(YO, SUSCRIPCION);
    await service.borrar(COLEGA, id);
    expect(repo.filas).toHaveLength(1);
    await service.borrar(YO, id);
    expect(repo.filas).toEqual([]);
  });
});

describe('AcusePushService', () => {
  it('conserva el primer acuse e ignora un id que no existe', async () => {
    // Arrange
    const alertas = new AlertaRepositoryEnMemoria();
    const dispositivos = new DispositivoRepositoryEnMemoria();
    const envios = new EnvioAlertaRepositoryEnMemoria(alertas, dispositivos);
    await dispositivos.verificar({ ...YO, ...SUSCRIPCION }, AHORA, {});
    const ids = await alertas.crear(
      [
        {
          ...YO,
          tipo: TipoAlerta.CITA_CANCELADA,
          eventoId: 'e1',
          citaId: 'c1',
          solicitudId: null,
          inicioCita: null,
          ocurridaEn: AHORA,
          leidaEn: null,
        },
      ],
      {},
    );
    await envios.crearPush(ids, AHORA, {});
    const [envio] = envios.filas;
    let ahora = AHORA;
    const service = new AcusePushService(envios, () => ahora);

    // Act
    await service.acusar('no-existe');
    expect(envio.recibidoEn).toBeNull();
    await service.acusar(envio.id);
    ahora = new Date(AHORA.getTime() + 1000);
    await service.acusar(envio.id);

    // Assert
    expect(envio.recibidoEn).toEqual(AHORA);
  });
});
