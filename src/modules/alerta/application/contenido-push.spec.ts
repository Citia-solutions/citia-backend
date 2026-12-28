import { TipoAlerta } from '../domain/alerta';
import { AlertaSinAvisoError, armarContenidoPush } from './contenido-push';

const TZ = 'America/Santiago';
const AHORA = new Date('2026-12-27T15:00:00.000Z');
const OCURRIDA = new Date('2026-12-27T14:59:00.000Z');
/** Martes 29 de diciembre, 15:00 en Santiago (UTC-3). */
const INICIO = new Date('2026-12-29T18:00:00.000Z');

const armar = (
  tipo: TipoAlerta,
  extra: { citaId?: string | null; inicioCita?: Date | null } = {},
  ahora = AHORA,
) =>
  armarContenidoPush(
    'envio-1',
    {
      id: 'alerta-1',
      tipo,
      citaId: 'cita-1',
      inicioCita: INICIO,
      ocurridaEn: OCURRIDA,
      ...extra,
    },
    ahora,
    TZ,
  );

describe('armarContenidoPush (US-05, ADR-19 §4)', () => {
  it('cancelada: la forma completa, y lleva a la cita', () => {
    expect(armar(TipoAlerta.CITA_CANCELADA)).toEqual({
      v: 1,
      envioId: 'envio-1',
      alertaId: 'alerta-1',
      titulo: 'Cita cancelada',
      cuerpo: 'Un paciente canceló su cita del martes 29 a las 15:00',
      url: '/agenda?cita=cita-1',
      ocurridaEn: '2026-12-27T14:59:00.000Z',
    });
  });

  it('otra hora: lleva a la bandeja', () => {
    expect(armar(TipoAlerta.OTRA_HORA_SOLICITADA)).toMatchObject({
      titulo: 'Piden otra hora',
      cuerpo:
        'Un paciente pidió otra hora para su cita del martes 29 a las 15:00',
      url: '/solicitudes',
    });
  });

  it('solicitud nueva', () => {
    expect(
      armar(TipoAlerta.SOLICITUD_RECIBIDA, { citaId: null, inicioCita: null }),
    ).toMatchObject({
      titulo: 'Solicitud nueva',
      cuerpo: 'Un paciente pidió una hora desde tu enlace de agenda',
      url: '/solicitudes',
    });
  });

  it('sin la hora de la cita, el texto la omite', () => {
    const sinHora = { inicioCita: null };
    expect(armar(TipoAlerta.CITA_CANCELADA, sinHora).cuerpo).toBe(
      'Un paciente canceló su cita',
    );
    expect(armar(TipoAlerta.OTRA_HORA_SOLICITADA, sinHora).cuerpo).toBe(
      'Un paciente pidió otra hora para su cita',
    );
  });

  it('agrega el mes si no es el actual', () => {
    const enero = { inicioCita: new Date('2027-01-05T13:30:00.000Z') };
    expect(armar(TipoAlerta.CITA_CANCELADA, enero).cuerpo).toBe(
      'Un paciente canceló su cita del martes 5 de enero a las 10:30',
    );
  });

  it('el mismo mes de otro año también lleva el mes', () => {
    const otroAnio = { inicioCita: new Date('2027-12-28T18:00:00.000Z') };
    expect(armar(TipoAlerta.CITA_CANCELADA, otroAnio).cuerpo).toContain(
      '28 de diciembre',
    );
  });

  it('el mes y el día son los de la clínica, no los de UTC', () => {
    // 31 de diciembre a las 22:00 en Santiago: en UTC ya es 1 de enero.
    const inicioCita = new Date('2027-01-01T01:00:00.000Z');
    expect(armar(TipoAlerta.CITA_CANCELADA, { inicioCita }).cuerpo).toBe(
      'Un paciente canceló su cita del jueves 31 a las 22:00',
    );
    // Y "ahora" también: 23:30 del 31, con una cita del 2 de enero.
    expect(
      armar(
        TipoAlerta.CITA_CANCELADA,
        { inicioCita: new Date('2027-01-02T13:00:00.000Z') },
        new Date('2027-01-01T02:30:00.000Z'),
      ).cuerpo,
    ).toContain('sábado 2 de enero');
  });

  it('no trae el nombre ni ids del paciente, aunque la alerta los tuviera', () => {
    // Arrange — lo que podría colarse si el contenido copiara la alerta
    const alerta = {
      id: 'alerta-1',
      tipo: TipoAlerta.CITA_CANCELADA,
      citaId: 'cita-1',
      inicioCita: INICIO,
      ocurridaEn: OCURRIDA,
      tenantId: 'tenant-secreto',
      usuarioId: 'usuario-secreto',
      pacienteId: 'paciente-secreto',
      pacienteNombre: 'Ana Pérez',
    };

    // Act
    const contenido = armarContenidoPush('envio-1', alerta, AHORA, TZ);

    // Assert
    expect(JSON.stringify(contenido)).not.toMatch(/secreto|Ana|Pérez/);
    expect(Object.keys(contenido).sort()).toEqual([
      'alertaId',
      'cuerpo',
      'envioId',
      'ocurridaEn',
      'titulo',
      'url',
      'v',
    ]);
  });

  it.each([TipoAlerta.CITA_CONFIRMADA, TipoAlerta.CITA_RIESGO_ALTO])(
    '%s no sale de la app: error',
    (tipo) => {
      expect(() => armar(tipo)).toThrow(AlertaSinAvisoError);
    },
  );
});
