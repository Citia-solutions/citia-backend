import {
  AlertaRepositoryEnMemoria,
  CanalPushFalso,
  DispositivoRepositoryEnMemoria,
  EnvioAlertaRepositoryEnMemoria,
  LectorAlertasEnMemoria,
} from '../../../../test/support/alertas-en-memoria';
import { TransaccionesSoporteEnMemoria } from '../../../../test/support/soporte-en-memoria';
import { NuevaAlerta, TipoAlerta } from '../domain/alerta';
import { TipoResultadoPush } from '../domain/canal-push';
import { VIGENCIA_PUSH_MS } from '../domain/envio-alerta';
import { EnviarPushService } from './enviar-push.service';

const TX = { soy: 'tx' };
const YO = { tenantId: 'tenant-1', usuarioId: 'yo' };
const OCURRIDA = new Date('2026-12-27T15:00:00.000Z');
const VERIFICADO = new Date('2026-12-20T12:00:00.000Z');
const SEG = 1000;
const mas = (fecha: Date, ms: number) => new Date(fecha.getTime() + ms);
/** Diez segundos después del hecho. */
const AHORA = mas(OCURRIDA, 10 * SEG);

const VENCIDO = {
  tipo: TipoResultadoPush.DISPOSITIVO_VENCIDO,
  codigo: 'http_410',
};
const TRANSITORIO = { tipo: TipoResultadoPush.TRANSITORIO, codigo: 'http_503' };
const RECHAZADO = { tipo: TipoResultadoPush.RECHAZADO, codigo: 'http_403' };

const SIN_NADA = {
  procesados: 0,
  enviados: 0,
  omitidos: 0,
  reintentos: 0,
  vencidos: 0,
  agotados: [],
  rechazados: [],
  erroresInternos: [],
  interrumpido: false,
};

describe('EnviarPushService (job alertas.push)', () => {
  let transacciones: TransaccionesSoporteEnMemoria;
  let alertas: AlertaRepositoryEnMemoria;
  let dispositivos: DispositivoRepositoryEnMemoria;
  let envios: EnvioAlertaRepositoryEnMemoria;
  let lector: LectorAlertasEnMemoria;
  let canal: CanalPushFalso;
  let ahora: Date;
  let n: number;

  const crear = (tiempoMaximoEnvioMs?: number) =>
    new EnviarPushService(
      transacciones,
      envios,
      dispositivos,
      lector,
      canal,
      { tz: 'America/Santiago', aleatorio: () => 0, tiempoMaximoEnvioMs },
      () => ahora,
    );
  const tick = (lote = 50, continuar?: () => boolean) =>
    crear().ejecutar({ lote, continuar });

  const activar = (nombre: string) =>
    dispositivos.verificar(
      {
        ...YO,
        endpoint: `https://fcm.googleapis.com/fcm/send/${nombre}`,
        claveP256dh: `p256dh-${nombre}`,
        claveAuth: `auth-${nombre}`,
        nombre,
      },
      VERIFICADO,
      TX,
    );

  /** Una alerta con sus envíos; devuelve la primera fila de envío. */
  const avisar = async (extra: Partial<NuevaAlerta> = {}) => {
    n++;
    const ids = await alertas.crear(
      [
        {
          ...YO,
          tipo: TipoAlerta.CITA_CANCELADA,
          eventoId: `evento-${n}`,
          citaId: 'cita-1',
          solicitudId: null,
          inicioCita: null,
          ocurridaEn: OCURRIDA,
          leidaEn: null,
          ...extra,
        },
      ],
      TX,
    );
    const desde = envios.filas.length;
    // Un milisegundo entre alertas: el orden de reclamo queda fijo.
    await envios.crearPush(ids, mas(OCURRIDA, n), TX);
    return envios.filas[desde];
  };

  beforeEach(async () => {
    n = 0;
    ahora = AHORA;
    transacciones = new TransaccionesSoporteEnMemoria();
    alertas = new AlertaRepositoryEnMemoria();
    dispositivos = new DispositivoRepositoryEnMemoria();
    envios = new EnvioAlertaRepositoryEnMemoria(alertas, dispositivos);
    lector = new LectorAlertasEnMemoria();
    canal = new CanalPushFalso();
    await activar('pc');
  });

  it('sin nada pendiente termina en la primera vuelta', async () => {
    expect(await tick()).toEqual(SIN_NADA);
    expect(transacciones.abiertas).toBe(1);
  });

  it('sin claves VAPID no reclama nada', async () => {
    const envio = await avisar();
    canal.clavePublica = null;
    expect(await tick()).toEqual(SIN_NADA);
    expect(transacciones.abiertas).toBe(0);
    expect(envio.estado).toBe('pendiente');
  });

  it.each([0, -1, 1.5, NaN])('lote %p: RangeError', async (lote) => {
    await expect(tick(lote)).rejects.toThrow(RangeError);
  });

  describe('la tabla de respuestas', () => {
    it('aceptado → enviado; el mensaje va al dispositivo, con lo que queda de las 4 horas', async () => {
      // Arrange
      const envio = await avisar();

      // Act
      const resultado = await tick();

      // Assert
      expect(resultado).toEqual({ ...SIN_NADA, procesados: 1, enviados: 1 });
      expect(envio).toMatchObject({
        estado: 'enviado',
        intentos: 1,
        proximoIntentoEn: null,
        ultimoError: null,
        // Aceptado no es recibido: eso lo dice el acuse.
        recibidoEn: null,
      });
      const [{ destino, contenido, vigenciaSeg }] = canal.enviados;
      expect(destino).toEqual({
        endpoint: 'https://fcm.googleapis.com/fcm/send/pc',
        claveP256dh: 'p256dh-pc',
        claveAuth: 'auth-pc',
      });
      expect(vigenciaSeg).toBe(4 * 60 * 60 - 10);
      expect(JSON.parse(contenido)).toMatchObject({
        v: 1,
        envioId: envio.id,
        alertaId: envio.alertaId,
        titulo: 'Cita cancelada',
      });
    });

    it('dispositivo vencido → se borra y el envío queda fallido', async () => {
      const envio = await avisar();
      canal.respuestas.push(VENCIDO);
      expect(await tick()).toEqual({ ...SIN_NADA, procesados: 1, vencidos: 1 });
      expect(envio).toMatchObject({
        estado: 'fallido',
        ultimoError: 'http_410',
        proximoIntentoEn: null,
      });
      expect(dispositivos.filas).toEqual([]);
    });

    it('transitorio → 40, 80, 160 y 320 s de espera, y fallido al quinto', async () => {
      // Arrange
      const envio = await avisar();
      canal.respuestas.push(...Array.from({ length: 5 }, () => TRANSITORIO));

      // Act & Assert
      for (const [i, espera] of [40, 80, 160, 320].entries()) {
        expect(await tick()).toEqual({
          ...SIN_NADA,
          procesados: 1,
          reintentos: 1,
        });
        expect(envio).toMatchObject({
          estado: 'pendiente',
          intentos: i + 1,
          proximoIntentoEn: mas(ahora, espera * SEG),
          ultimoError: 'http_503',
        });
        // Antes de tiempo no se reclama.
        ahora = mas(ahora, espera * SEG - 1);
        expect((await tick()).procesados).toBe(0);
        ahora = mas(ahora, 1);
      }
      expect(await tick()).toEqual({
        ...SIN_NADA,
        procesados: 1,
        agotados: [
          {
            envioId: envio.id,
            alertaId: envio.alertaId,
            tenantId: 'tenant-1',
            codigo: 'http_503',
          },
        ],
      });
      expect(envio).toMatchObject({
        estado: 'fallido',
        intentos: 5,
        proximoIntentoEn: null,
      });
      expect(dispositivos.filas).toHaveLength(1);
    });

    it('rechazado → fallido sin reintento, y se reporta', async () => {
      const envio = await avisar();
      canal.respuestas.push(RECHAZADO);
      const resultado = await tick();
      expect(resultado).toMatchObject({
        procesados: 1,
        rechazados: [{ envioId: envio.id, codigo: 'http_403' }],
        agotados: [],
      });
      expect(envio).toMatchObject({
        estado: 'fallido',
        intentos: 1,
        ultimoError: 'http_403',
      });
      expect(dispositivos.filas).toHaveLength(1);
    });
  });

  it('ningún fallo corta el lote', async () => {
    // Arrange
    for (let i = 0; i < 5; i++) await avisar();
    canal.respuestas.push(TRANSITORIO, RECHAZADO, new Error('x'));

    // Act & Assert
    expect(await tick()).toMatchObject({
      procesados: 5,
      reintentos: 2,
      enviados: 2,
      rechazados: [{ codigo: 'http_403' }],
      erroresInternos: [{ codigo: 'Error' }],
    });
  });

  describe('omite sin llamar al canal', () => {
    const espera = (envio: object, motivo: string) => {
      expect(canal.enviados).toEqual([]);
      expect(envio).toMatchObject({
        estado: 'omitido',
        ultimoError: motivo,
        intentos: 0,
        proximoIntentoEn: null,
      });
    };

    it('la alerta ya leída', async () => {
      const envio = await avisar();
      await alertas.marcarLeidas(YO, [envio.alertaId], AHORA);
      expect(await tick()).toEqual({ ...SIN_NADA, procesados: 1, omitidos: 1 });
      espera(envio, 'leida');
    });

    it('el dispositivo dado de baja', async () => {
      const envio = await avisar();
      await dispositivos.borrar(YO, envio.dispositivoId);
      await tick();
      espera(envio, 'sin_dispositivo');
    });

    it('el navegador ahora es de otro usuario', async () => {
      const envio = await avisar();
      const [{ endpoint }] = dispositivos.filas;
      await dispositivos.verificar(
        {
          tenantId: 'tenant-1',
          usuarioId: 'colega',
          endpoint,
          claveP256dh: 'p',
          claveAuth: 'a',
          nombre: 'pc',
        },
        AHORA,
        TX,
      );
      await tick();
      espera(envio, 'sin_dispositivo');
    });

    it('verificado antes del último cambio de contraseña', async () => {
      const envio = await avisar();
      lector.cortes.set('tenant-1/yo', mas(VERIFICADO, 1));
      await tick();
      espera(envio, 'sesion_cortada');
    });

    it('el hecho pasó hace más de 4 horas', async () => {
      const envio = await avisar();
      ahora = mas(OCURRIDA, VIGENCIA_PUSH_MS + 1);
      await tick();
      espera(envio, 'vencido');
    });
  });

  it('bordes: verificado justo en el corte y a las 4 horas exactas, sí se envía', async () => {
    await avisar();
    lector.cortes.set('tenant-1/yo', VERIFICADO);
    ahora = mas(OCURRIDA, VIGENCIA_PUSH_MS);
    expect((await tick()).enviados).toBe(1);
    expect(canal.enviados[0].vigenciaSeg).toBe(0);
  });

  it('un hecho con fecha futura no pasa de 4 horas de vigencia', async () => {
    await avisar({ ocurridaEn: mas(AHORA, 60 * SEG) });
    await tick();
    expect(canal.enviados[0].vigenciaSeg).toBe(4 * 60 * 60);
  });

  describe('errores propios', () => {
    it('se registran en otra transacción, con el nombre del error y no su mensaje', async () => {
      // Arrange
      const envio = await avisar();
      canal.respuestas.push(new TypeError('dato secreto'));

      // Act
      const resultado = await tick();

      // Assert
      expect(resultado).toMatchObject({
        procesados: 1,
        reintentos: 1,
        erroresInternos: [{ envioId: envio.id, codigo: 'TypeError' }],
      });
      expect(envio).toMatchObject({
        estado: 'pendiente',
        intentos: 1,
        ultimoError: 'TypeError',
        proximoIntentoEn: mas(AHORA, 40 * SEG),
      });
      expect(transacciones.revertidas).toBe(1);
      expect(JSON.stringify(resultado)).not.toContain('secreto');
    });

    it('un canal colgado se corta en el tope', async () => {
      await avisar();
      jest.spyOn(canal, 'enviar').mockReturnValue(new Promise(() => undefined));
      expect(await crear(5).ejecutar({ lote: 1 })).toMatchObject({
        reintentos: 1,
        erroresInternos: [{ codigo: 'TiempoAgotadoEnvioPushError' }],
      });
    });

    it('una alerta de un tipo que no avisa agota sus intentos sin trabar la cola', async () => {
      const envio = await avisar({ tipo: TipoAlerta.CITA_CONFIRMADA });
      envio.intentos = 4;
      expect(await tick()).toMatchObject({
        agotados: [{ codigo: 'AlertaSinAvisoError' }],
      });
      expect(canal.enviados).toEqual([]);
    });

    it('si el commit falla con el dispositivo vencido, no se borra', async () => {
      const envio = await avisar();
      canal.respuestas.push(VENCIDO);
      transacciones.fallarProximoCommit = new Error('conexión');
      expect(await tick(1)).toMatchObject({ reintentos: 1, vencidos: 0 });
      expect(envio.estado).toBe('pendiente');
      expect(dispositivos.filas).toHaveLength(1);
    });

    it('si entre medio dejó de estar pendiente, no se toca', async () => {
      const envio = await avisar();
      canal.respuestas.push(new Error('x'));
      jest.spyOn(envios, 'bloquearPendiente').mockResolvedValue(null);
      expect(await tick(1)).toMatchObject({ procesados: 1, reintentos: 0 });
      expect(envio.intentos).toBe(0);
    });

    it('si no se puede ni reclamar, el error sube', async () => {
      jest.spyOn(envios, 'reclamarPush').mockRejectedValue(new Error('db'));
      await expect(tick()).rejects.toThrow('db');
    });

    it('si tampoco se puede registrar el fallo, sube el error ORIGINAL', async () => {
      await avisar();
      canal.respuestas.push(new Error('original'));
      jest
        .spyOn(envios, 'bloquearPendiente')
        .mockRejectedValue(new Error('otro'));
      await expect(tick()).rejects.toThrow('original');
    });
  });

  it('respeta el lote y se corta entre envíos al apagar', async () => {
    for (let i = 0; i < 4; i++) await avisar();
    expect(await tick(2)).toMatchObject({ enviados: 2, interrumpido: false });
    let vueltas = 0;
    expect(await tick(50, () => vueltas++ < 1)).toMatchObject({
      enviados: 1,
      interrumpido: true,
    });
  });
});
