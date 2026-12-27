import {
  AlertaRepositoryEnMemoria,
  CanalPushFalso,
  DispositivoRepositoryEnMemoria,
  EnvioAlertaRepositoryEnMemoria,
  LectorAlertasEnMemoria,
} from '../../../../test/support/alertas-en-memoria';
import { EventoEntregado } from '../../../shared/application/suscriptor-eventos';
import { TipoAlerta } from '../domain/alerta';
import { EventoAlertaInvalidoError } from './evento-alerta-invalido.error';
import { SuscriptorAlertas } from './suscriptor-alertas';

const TX = { soy: 'tx-del-despachador' };
const AHORA = new Date('2026-12-28T12:00:00.000Z');
const OCURRIDO = new Date('2026-12-27T15:00:00.000Z');
const INICIO = '2026-12-29T18:00:00.000Z';
const PACIENTE = { tipo: 'paciente', id: 'enlace-1' };

describe('SuscriptorAlertas (US-05, ADR-19)', () => {
  let alertas: AlertaRepositoryEnMemoria;
  let lector: LectorAlertasEnMemoria;
  let dispositivos: DispositivoRepositoryEnMemoria;
  let envios: EnvioAlertaRepositoryEnMemoria;
  let canal: CanalPushFalso;
  let suscriptor: SuscriptorAlertas;

  const hecho = (
    nombre: string,
    payload: Record<string, unknown>,
    extra: Partial<EventoEntregado> = {},
  ): EventoEntregado => ({
    id: 'evento-1',
    nombre,
    tenantId: 'tenant-1',
    ocurridoEn: OCURRIDO,
    payload,
    ...extra,
  });
  const deCita = (extra: Record<string, unknown> = {}) => ({
    citaId: 'cita-1',
    pacienteId: 'paciente-1',
    usuarioId: 'duenio',
    inicio: INICIO,
    actor: PACIENTE,
    ...extra,
  });
  const deOtraHora = (extra: Record<string, unknown> = {}) => ({
    citaId: 'cita-1',
    usuarioId: 'duenio',
    solicitudId: 'solicitud-1',
    inicio: INICIO,
    actor: PACIENTE,
    ...extra,
  });

  beforeEach(() => {
    alertas = new AlertaRepositoryEnMemoria();
    lector = new LectorAlertasEnMemoria();
    lector.usuarios.set('tenant-1', ['duenio', 'colega']);
    lector.usuarios.set('tenant-2', ['ajeno']);
    lector.porResponder.add('tenant-1/solicitud-1');
    dispositivos = new DispositivoRepositoryEnMemoria();
    envios = new EnvioAlertaRepositoryEnMemoria(alertas, dispositivos);
    canal = new CanalPushFalso();
    suscriptor = new SuscriptorAlertas(
      alertas,
      lector,
      envios,
      canal,
      () => AHORA,
    );
  });

  it('escucha los siete hechos de ADR-19', () => {
    expect([...suscriptor.eventos].sort()).toEqual([
      'CitaCancelada',
      'CitaConfirmada',
      'ReagendamientoSolicitado',
      'SolicitudCitaAceptada',
      'SolicitudCitaDescartada',
      'SolicitudCitaRechazada',
      'SolicitudCitaRecibida',
    ]);
  });

  describe.each([
    ['CitaConfirmada', TipoAlerta.CITA_CONFIRMADA],
    ['CitaCancelada', TipoAlerta.CITA_CANCELADA],
  ])('%s', (nombre, tipo) => {
    it('del paciente: una alerta sin leer al dueño de la cita', async () => {
      // Act
      await suscriptor.manejar(hecho(nombre, deCita()), TX);

      // Assert
      expect(alertas.filas).toHaveLength(1);
      expect(alertas.filas[0]).toMatchObject({
        tenantId: 'tenant-1',
        usuarioId: 'duenio',
        tipo,
        eventoId: 'evento-1',
        citaId: 'cita-1',
        solicitudId: null,
        inicioCita: new Date(INICIO),
        ocurridaEn: OCURRIDO,
        leidaEn: null,
      });
    });

    it.each([
      ['el profesional', { tipo: 'profesional', id: 'duenio' }],
      ['un colega', { tipo: 'profesional', id: 'colega' }],
      ['el sistema', { tipo: 'sistema', id: null }],
      ['nadie (hecho viejo)', undefined],
      ['un actor nulo', null],
    ])('de %s: ninguna alerta', async (_quien, actor) => {
      await suscriptor.manejar(hecho(nombre, deCita({ actor })), TX);
      expect(alertas.filas).toEqual([]);
    });

    it.each(['citaId', 'usuarioId', 'inicio'])(
      'sin %s: error que nombra el campo',
      async (campo) => {
        await expect(
          suscriptor.manejar(hecho(nombre, deCita({ [campo]: undefined })), TX),
        ).rejects.toMatchObject({
          name: 'EventoAlertaInvalidoError',
          nombreEvento: nombre,
          campo,
        });
        expect(alertas.filas).toEqual([]);
      },
    );
  });

  describe('ReagendamientoSolicitado', () => {
    it('una alerta al dueño, con la cita, la solicitud y la hora', async () => {
      // Act
      await suscriptor.manejar(
        hecho('ReagendamientoSolicitado', deOtraHora()),
        TX,
      );

      // Assert
      expect(alertas.filas).toHaveLength(1);
      expect(alertas.filas[0]).toMatchObject({
        usuarioId: 'duenio',
        tipo: TipoAlerta.OTRA_HORA_SOLICITADA,
        citaId: 'cita-1',
        solicitudId: 'solicitud-1',
        inicioCita: new Date(INICIO),
        leidaEn: null,
      });
    });

    it.each([undefined, null])(
      'un hecho viejo sin inicio (%p): la alerta va sin hora',
      async (inicio) => {
        await suscriptor.manejar(
          hecho('ReagendamientoSolicitado', deOtraHora({ inicio })),
          TX,
        );
        expect(alertas.filas.map((a) => a.inicioCita)).toEqual([null]);
      },
    );

    it.each(['mañana', '', 7])('con inicio inválido (%p): error', async (v) => {
      await expect(
        suscriptor.manejar(
          hecho('ReagendamientoSolicitado', deOtraHora({ inicio: v })),
          TX,
        ),
      ).rejects.toMatchObject({ campo: 'inicio' });
    });

    it('si la solicitud ya no está por responder, nace leída', async () => {
      lector.porResponder.clear();
      await suscriptor.manejar(
        hecho('ReagendamientoSolicitado', deOtraHora()),
        TX,
      );
      expect(alertas.filas.map((a) => a.leidaEn)).toEqual([AHORA]);
    });

    it.each(['citaId', 'usuarioId', 'solicitudId'])(
      'sin %s: error que nombra el campo',
      async (campo) => {
        await expect(
          suscriptor.manejar(
            hecho(
              'ReagendamientoSolicitado',
              deOtraHora({ [campo]: undefined }),
            ),
            TX,
          ),
        ).rejects.toMatchObject({ campo });
      },
    );
  });

  describe('SolicitudCitaRecibida', () => {
    const recibida = hecho('SolicitudCitaRecibida', {
      solicitudId: 'solicitud-1',
    });

    it('una alerta por usuario de la organización, y ninguna fuera de ella', async () => {
      // Act
      await suscriptor.manejar(recibida, TX);

      // Assert
      expect(alertas.filas.map((a) => a.usuarioId)).toEqual([
        'duenio',
        'colega',
      ]);
      for (const alerta of alertas.filas) {
        expect(alerta).toMatchObject({
          tenantId: 'tenant-1',
          tipo: TipoAlerta.SOLICITUD_RECIBIDA,
          eventoId: 'evento-1',
          citaId: null,
          solicitudId: 'solicitud-1',
          inicioCita: null,
          leidaEn: null,
        });
      }
    });

    it('ya resuelta: nacen leídas', async () => {
      lector.porResponder.clear();
      await suscriptor.manejar(recibida, TX);
      expect(alertas.filas.map((a) => a.leidaEn)).toEqual([AHORA, AHORA]);
    });

    it('sin solicitudId: error', async () => {
      await expect(
        suscriptor.manejar(hecho('SolicitudCitaRecibida', {}), TX),
      ).rejects.toMatchObject({ campo: 'solicitudId' });
    });
  });

  describe.each([
    'SolicitudCitaAceptada',
    'SolicitudCitaRechazada',
    'SolicitudCitaDescartada',
  ])('%s', (nombre) => {
    it('marca leídas las de esa solicitud, de todos los usuarios, y ninguna otra', async () => {
      // Arrange
      lector.porResponder.add('tenant-1/solicitud-2');
      for (const n of [1, 2]) {
        await suscriptor.manejar(
          hecho(
            'SolicitudCitaRecibida',
            { solicitudId: `solicitud-${n}` },
            { id: `evento-${n}` },
          ),
          TX,
        );
      }

      // Act
      await suscriptor.manejar(
        hecho(
          nombre,
          { solicitudId: 'solicitud-1', usuarioId: 'colega' },
          { id: 'evento-3' },
        ),
        TX,
      );

      // Assert
      expect(alertas.filas.map((a) => [a.solicitudId, a.leidaEn])).toEqual([
        ['solicitud-1', AHORA],
        ['solicitud-1', AHORA],
        ['solicitud-2', null],
        ['solicitud-2', null],
      ]);
    });

    it('sin solicitudId: error', async () => {
      await expect(
        suscriptor.manejar(hecho(nombre, {}), TX),
      ).rejects.toMatchObject({ campo: 'solicitudId' });
    });
  });

  it.each([
    ['tenantId', { tenantId: '' }],
    ['ocurridoEn', { ocurridoEn: new Date('no es fecha') }],
  ])('sin %s válido: error', async (campo, extra) => {
    await expect(
      suscriptor.manejar(hecho('CitaCancelada', deCita(), extra), TX),
    ).rejects.toMatchObject({ campo });
  });

  it('el error nunca lleva el valor', async () => {
    const error: unknown = await suscriptor
      .manejar(hecho('CitaCancelada', deCita({ inicio: 'dato secreto' })), TX)
      .catch((e: unknown) => e);
    expect(error).toBeInstanceOf(EventoAlertaInvalidoError);
    expect((error as Error).message).not.toContain('secreto');
  });

  it('un hecho que no escucha no hace nada', async () => {
    await suscriptor.manejar(hecho('CitaAsistida', deCita()), TX);
    expect(alertas.filas).toEqual([]);
  });

  describe('envíos push (ADR-19 §4)', () => {
    const activar = (usuarioId: string, n: number) =>
      dispositivos.verificar(
        {
          tenantId: 'tenant-1',
          usuarioId,
          endpoint: `https://fcm.googleapis.com/fcm/send/${usuarioId}-${n}`,
          claveP256dh: 'p',
          claveAuth: 'a',
          nombre: 'Chrome en Windows',
        },
        OCURRIDO,
        TX,
      );
    const CANCELADA = hecho('CitaCancelada', deCita());
    const OTRA_HORA = hecho('ReagendamientoSolicitado', deOtraHora());
    const RECIBIDA = hecho('SolicitudCitaRecibida', {
      solicitudId: 'solicitud-1',
    });

    beforeEach(async () => {
      await activar('duenio', 1);
      await activar('duenio', 2);
      await activar('colega', 1);
    });

    it.each<[string, EventoEntregado, string[]]>([
      ['cancelación', CANCELADA, ['duenio', 'duenio']],
      ['otra hora', OTRA_HORA, ['duenio', 'duenio']],
      ['solicitud nueva', RECIBIDA, ['duenio', 'duenio', 'colega']],
    ])(
      '%s: uno pendiente para ya por cada dispositivo del destinatario',
      async (_caso, evento, esperados) => {
        await suscriptor.manejar(evento, TX);
        expect(
          envios.filas.map(
            (e) => alertas.filas.find((a) => a.id === e.alertaId)?.usuarioId,
          ),
        ).toEqual(esperados);
        expect(envios.filas[0]).toMatchObject({
          estado: 'pendiente',
          intentos: 0,
          proximoIntentoEn: AHORA,
        });
        // Aquí no se envía nada: lo hace el job.
        expect(canal.enviados).toEqual([]);
      },
    );

    it('una confirmación crea la alerta y ningún envío', async () => {
      await suscriptor.manejar(hecho('CitaConfirmada', deCita()), TX);
      expect(alertas.filas).toHaveLength(1);
      expect(envios.filas).toEqual([]);
    });

    it('una alerta que nace leída no crea envío', async () => {
      lector.porResponder.clear();
      await suscriptor.manejar(RECIBIDA, TX);
      expect(alertas.filas).toHaveLength(2);
      expect(envios.filas).toEqual([]);
    });

    it('un hecho repetido no vuelve a avisar, ni a un dispositivo activado después', async () => {
      await suscriptor.manejar(CANCELADA, TX);
      await activar('duenio', 3);
      await suscriptor.manejar(CANCELADA, TX);
      expect(envios.filas).toHaveLength(2);
    });

    it('sin claves VAPID: la alerta se crea igual y ningún envío', async () => {
      canal.clavePublica = null;
      await suscriptor.manejar(CANCELADA, TX);
      expect(alertas.filas).toHaveLength(1);
      expect(envios.filas).toEqual([]);
    });

    it('van en la transacción de la alerta', async () => {
      const crearPush = jest.spyOn(envios, 'crearPush');
      await suscriptor.manejar(CANCELADA, TX);
      expect(crearPush).toHaveBeenCalledWith([alertas.filas[0].id], AHORA, TX);
    });
  });

  it('todo va con el tx del despachador', async () => {
    // El doble rechaza cualquier escritura o lectura sin `tx`.
    await expect(
      suscriptor.manejar(hecho('CitaCancelada', deCita()), undefined),
    ).rejects.toThrow('requiere una transacción');
  });
});
