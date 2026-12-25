import {
  HorarioAtencion,
  JORNADA,
  Tramo,
  TramosDia,
} from '../domain/horario-atencion';
import { HorarioInvalidoError } from '../domain/horario-invalido.error';
import { VentanaCita } from '../domain/lector-citas-vigentes';
import { HorarioAtencionService } from './horario-atencion.service';
import { RangoHorarioInvalidoError } from './rango-horario-invalido.error';

const TZ = 'America/Santiago';
const PROFESIONAL = { tenantId: 'tenant-1', usuarioId: 'usuario-1' };
const TX = 'tx';
// Miércoles 16-sep-2026, 12:00 en Santiago (UTC-3).
const AHORA = new Date('2026-09-16T15:00:00Z');
const LUNES = '2026-09-14';
const DOMINGO = '2026-09-20';

const t = (desde: string, hasta: string): Tramo => ({ desde, hasta });
const MANANA = [t('09:00', '13:00')];
const semanaDe = (tramos: Tramo[]): Tramo[][] =>
  Array.from({ length: 7 }, () => tramos);

describe('HorarioAtencionService', () => {
  let ahora: Date;
  let transacciones: { run: jest.Mock };
  let horarios: {
    obtener: jest.Mock;
    obtenerDeOrganizacion: jest.Mock;
    guardarHabitual: jest.Mock;
    reemplazarFechas: jest.Mock;
  };
  let citas: { entre: jest.Mock };
  let servicio: HorarioAtencionService;

  const guardado = (
    habitual: Tramo[][] | null,
    fechas: [string, TramosDia][] = [],
  ): void => {
    horarios.obtener.mockResolvedValue(
      new HorarioAtencion(habitual, new Map(fechas)),
    );
  };
  const cita = (inicio: string, duracionMin = 60): VentanaCita => ({
    inicio: new Date(inicio),
    duracionMin,
  });

  beforeEach(() => {
    ahora = AHORA;
    transacciones = {
      run: jest.fn((trabajo: (tx: unknown) => Promise<unknown>) => trabajo(TX)),
    };
    horarios = {
      obtener: jest.fn(),
      obtenerDeOrganizacion: jest.fn(),
      guardarHabitual: jest.fn().mockResolvedValue(undefined),
      reemplazarFechas: jest.fn().mockResolvedValue(undefined),
    };
    citas = { entre: jest.fn().mockResolvedValue([]) };
    guardado(null);
    servicio = new HorarioAtencionService(
      transacciones,
      horarios,
      citas,
      TZ,
      () => ahora,
    );
  });

  describe('obtenerHabitual', () => {
    it('sin configurar: la jornada predeterminada los 7 días', async () => {
      expect(await servicio.obtenerHabitual(PROFESIONAL)).toEqual({
        configurado: false,
        semana: semanaDe([JORNADA]),
      });
    });

    it('configurado: la semana guardada del profesional del token', async () => {
      guardado(semanaDe(MANANA));

      expect(await servicio.obtenerHabitual(PROFESIONAL)).toEqual({
        configurado: true,
        semana: semanaDe(MANANA),
      });
      expect(horarios.obtener).toHaveBeenCalledWith(
        'tenant-1',
        'usuario-1',
        expect.anything(),
      );
    });
  });

  describe('guardarHabitual', () => {
    it('guarda la semana normalizada y cuenta las citas fuera en la misma transacción', async () => {
      // Arrange — lo guardado: mañanas, y el viernes 18 cerrado
      guardado(semanaDe(MANANA), [['2026-09-18', []]]);
      citas.entre.mockResolvedValue([
        cita('2026-09-17T12:00:00Z'), // jueves 09:00: dentro
        cita('2026-09-17T18:00:00Z'), // jueves 15:00: fuera
        cita('2026-09-18T12:00:00Z'), // viernes 09:00: fuera (fecha cerrada)
      ]);

      // Act
      const resultado = await servicio.guardarHabitual(
        PROFESIONAL,
        semanaDe([t('11:00', '13:00'), t('09:00', '11:00')]),
      );

      // Assert
      expect(resultado).toEqual({
        configurado: true,
        semana: semanaDe(MANANA),
        citasFuera: 2,
      });
      expect(transacciones.run).toHaveBeenCalledTimes(1);
      expect(horarios.guardarHabitual).toHaveBeenCalledWith(
        'tenant-1',
        'usuario-1',
        semanaDe(MANANA),
        TX,
      );
      // Relee DESPUÉS de guardar, con todas las fechas desde hoy.
      expect(horarios.obtener).toHaveBeenCalledWith(
        'tenant-1',
        'usuario-1',
        { desde: '2026-09-16', hasta: null },
        TX,
      );
      expect(horarios.guardarHabitual.mock.invocationCallOrder[0]).toBeLessThan(
        horarios.obtener.mock.invocationCallOrder[0],
      );
      expect(citas.entre).toHaveBeenCalledWith(
        'tenant-1',
        'usuario-1',
        AHORA,
        null,
        TX,
      );
    });

    it('una semana inválida no abre la transacción', async () => {
      await expect(
        servicio.guardarHabitual(PROFESIONAL, [MANANA]),
      ).rejects.toBeInstanceOf(HorarioInvalidoError);
      expect(transacciones.run).not.toHaveBeenCalled();
    });
  });

  describe('obtenerSemana', () => {
    it('resuelve los 7 días con su origen', async () => {
      guardado(semanaDe(MANANA), [['2026-09-18', []]]);

      const dias = await servicio.obtenerSemana(PROFESIONAL, LUNES);

      expect(dias.map((d) => d.fecha)).toEqual([
        '2026-09-14',
        '2026-09-15',
        '2026-09-16',
        '2026-09-17',
        '2026-09-18',
        '2026-09-19',
        '2026-09-20',
      ]);
      expect(dias[0]).toEqual({
        fecha: LUNES,
        tramos: MANANA,
        origen: 'habitual',
      });
      expect(dias[4]).toEqual({
        fecha: '2026-09-18',
        tramos: [],
        origen: 'fecha',
      });
      expect(horarios.obtener).toHaveBeenCalledWith('tenant-1', 'usuario-1', {
        desde: LUNES,
        hasta: DOMINGO,
      });
    });

    it.each([
      ['no es lunes', '2026-09-15', 'lunes'],
      ['ya terminó', '2026-09-07', 'terminó'],
      // 370 días después del 16-sep-2026 es el 21-sep-2027 (martes).
      ['empieza después del tope', '2027-09-27', '370 días'],
    ])('rechaza una semana que %s', async (_caso, lunes, mensaje) => {
      const respuesta = servicio.obtenerSemana(PROFESIONAL, lunes);
      await expect(respuesta).rejects.toBeInstanceOf(HorarioInvalidoError);
      await expect(respuesta).rejects.toThrow(mensaje);
      expect(horarios.obtener).not.toHaveBeenCalled();
    });

    it('acepta el último lunes dentro del tope', async () => {
      await expect(
        servicio.obtenerSemana(PROFESIONAL, '2027-09-20'),
      ).resolves.toHaveLength(7);
    });

    it('la semana en curso sirve hasta el domingo a la noche, hora de la clínica', async () => {
      // Domingo 23:30 en Santiago; en UTC ya es lunes.
      ahora = new Date('2026-09-21T02:30:00Z');
      await expect(
        servicio.obtenerSemana(PROFESIONAL, LUNES),
      ).resolves.toHaveLength(7);

      ahora = new Date('2026-09-21T03:00:00Z');
      await expect(servicio.obtenerSemana(PROFESIONAL, LUNES)).rejects.toThrow(
        'terminó',
      );
    });
  });

  describe('guardarSemana', () => {
    it('reemplaza solo esa semana, normaliza y cuenta desde ahora hasta el fin de la semana', async () => {
      // Arrange
      guardado(null, [['2026-09-17', MANANA]]);
      citas.entre.mockResolvedValue([
        cita('2026-09-17T18:00:00Z'), // jueves 15:00: fuera
        cita('2026-09-18T18:00:00Z'), // viernes sin configurar: no cuenta
      ]);

      // Act
      const resultado = await servicio.guardarSemana(PROFESIONAL, LUNES, [
        {
          fecha: '2026-09-17',
          tramos: [t('11:00', '13:00'), t('09:00', '11:00')],
        },
      ]);

      // Assert
      expect(horarios.reemplazarFechas).toHaveBeenCalledWith(
        'tenant-1',
        'usuario-1',
        { desde: LUNES, hasta: DOMINGO },
        [{ fecha: '2026-09-17', tramos: MANANA }],
        TX,
      );
      expect(citas.entre).toHaveBeenCalledWith(
        'tenant-1',
        'usuario-1',
        AHORA,
        new Date('2026-09-21T03:00:00Z'),
        TX,
      );
      expect(resultado.citasFuera).toBe(1);
      expect(resultado.dias).toHaveLength(7);
      expect(resultado.dias[3]).toEqual({
        fecha: '2026-09-17',
        tramos: MANANA,
        origen: 'fecha',
      });
    });

    it('una semana futura cuenta desde su lunes', async () => {
      await servicio.guardarSemana(PROFESIONAL, '2026-09-21', []);

      expect(citas.entre).toHaveBeenCalledWith(
        'tenant-1',
        'usuario-1',
        new Date('2026-09-21T03:00:00Z'),
        new Date('2026-09-28T03:00:00Z'),
        TX,
      );
    });

    it('la lista vacía devuelve toda la semana al habitual', async () => {
      guardado(semanaDe(MANANA));

      const { dias } = await servicio.guardarSemana(PROFESIONAL, LUNES, []);

      expect(horarios.reemplazarFechas).toHaveBeenCalledWith(
        'tenant-1',
        'usuario-1',
        { desde: LUNES, hasta: DOMINGO },
        [],
        TX,
      );
      expect(new Set(dias.map((d) => d.origen))).toEqual(new Set(['habitual']));
    });

    it.each([
      ['de otra semana', ['2026-09-21'], 'semana indicada'],
      ['repetidas', ['2026-09-17', '2026-09-17'], 'una sola vez'],
    ])('rechaza fechas %s sin escribir', async (_caso, fechas, mensaje) => {
      await expect(
        servicio.guardarSemana(
          PROFESIONAL,
          LUNES,
          fechas.map((fecha) => ({ fecha, tramos: MANANA })),
        ),
      ).rejects.toThrow(mensaje);
      expect(transacciones.run).not.toHaveBeenCalled();
    });

    it('rechaza tramos inválidos y semanas no editables sin escribir', async () => {
      await expect(
        servicio.guardarSemana(PROFESIONAL, LUNES, [
          { fecha: LUNES, tramos: [t('09:15', '12:00')] },
        ]),
      ).rejects.toBeInstanceOf(HorarioInvalidoError);
      await expect(
        servicio.guardarSemana(PROFESIONAL, '2026-09-07', []),
      ).rejects.toBeInstanceOf(HorarioInvalidoError);
      expect(transacciones.run).not.toHaveBeenCalled();
    });
  });

  describe('copiarSemana', () => {
    const TARDE = [t('15:00', '19:00')];

    it('repite los días propios hasta la fecha, y los demás siguen el habitual', async () => {
      // Lunes con horario propio y miércoles cerrado; el resto, habitual.
      const origen = new HorarioAtencion(
        semanaDe(MANANA),
        new Map([
          [LUNES, TARDE],
          ['2026-09-16', []],
        ]),
      );
      const copiado = new HorarioAtencion(
        semanaDe(MANANA),
        new Map([['2026-09-21', TARDE]]),
      );
      horarios.obtener
        .mockResolvedValueOnce(origen)
        .mockResolvedValueOnce(copiado);
      citas.entre.mockResolvedValue([
        cita('2026-09-21T12:00:00Z'), // lunes 09:00: fuera
        cita('2026-09-21T18:00:00Z'), // lunes 15:00: dentro
      ]);

      // Hasta el martes 29: la última semana queda a medias.
      const resultado = await servicio.copiarSemana(
        PROFESIONAL,
        LUNES,
        '2026-09-29',
      );

      const destino = { desde: '2026-09-21', hasta: '2026-09-29' };
      expect(resultado).toEqual({ ...destino, citasFuera: 1 });
      expect(horarios.reemplazarFechas).toHaveBeenCalledWith(
        'tenant-1',
        'usuario-1',
        destino,
        [
          { fecha: '2026-09-21', tramos: TARDE },
          { fecha: '2026-09-23', tramos: [] },
          { fecha: '2026-09-28', tramos: TARDE },
        ],
        TX,
      );
      expect(horarios.obtener.mock.calls).toEqual([
        ['tenant-1', 'usuario-1', { desde: LUNES, hasta: DOMINGO }, TX],
        ['tenant-1', 'usuario-1', destino, TX],
      ]);
      // Solo cuenta las citas de las fechas que cambió.
      expect(citas.entre).toHaveBeenCalledWith(
        'tenant-1',
        'usuario-1',
        new Date('2026-09-21T03:00:00Z'),
        new Date('2026-09-30T03:00:00Z'),
        TX,
      );
    });

    it('una semana sin días propios devuelve las siguientes al habitual', async () => {
      guardado(semanaDe(MANANA));

      await servicio.copiarSemana(PROFESIONAL, LUNES, '2026-10-31');

      expect(horarios.reemplazarFechas).toHaveBeenCalledWith(
        'tenant-1',
        'usuario-1',
        { desde: '2026-09-21', hasta: '2026-10-31' },
        [],
        TX,
      );
    });

    it('acepta 124 días; 125, no', async () => {
      await expect(
        servicio.copiarSemana(PROFESIONAL, LUNES, '2027-01-22'),
      ).resolves.toMatchObject({ hasta: '2027-01-22' });
      transacciones.run.mockClear();

      await expect(
        servicio.copiarSemana(PROFESIONAL, LUNES, '2027-01-23'),
      ).rejects.toBeInstanceOf(RangoHorarioInvalidoError);
      expect(transacciones.run).not.toHaveBeenCalled();
    });

    it.each([
      ['el domingo de la misma semana', LUNES, DOMINGO, 'posterior'],
      ['una fecha anterior', LUNES, '2026-09-01', 'posterior'],
      ['un origen que no es lunes', '2026-09-15', '2026-09-30', 'lunes'],
      ['un origen que ya terminó', '2026-09-07', '2026-09-30', 'terminó'],
      // El último lunes editable es el 20-sep-2027 (369 días después de hoy).
      ['un destino más allá del tope', '2027-09-20', '2027-09-27', '370 días'],
    ])('rechaza %s sin escribir', async (_caso, lunes, hasta, mensaje) => {
      const intento = servicio.copiarSemana(PROFESIONAL, lunes, hasta);

      await expect(intento).rejects.toBeInstanceOf(HorarioInvalidoError);
      await expect(intento).rejects.toThrow(mensaje);
      expect(transacciones.run).not.toHaveBeenCalled();
    });
  });

  describe('dias', () => {
    it('devuelve cada día con sus horas', async () => {
      guardado(null, [['2026-09-17', MANANA]]);

      const dias = await servicio.dias(PROFESIONAL, '2026-09-17', '2026-09-18');

      expect(dias[0]).toEqual({
        fecha: '2026-09-17',
        tramos: MANANA,
        origen: 'fecha',
        horas: ['09:00', '10:00', '11:00', '12:00'],
      });
      expect(dias[1].origen).toBe('predeterminado');
      expect(dias[1].horas).toHaveLength(15);
    });

    it('acepta 124 días; 125 o un rango al revés, no', async () => {
      await expect(
        servicio.dias(PROFESIONAL, '2026-01-01', '2026-05-04'),
      ).resolves.toHaveLength(124);
      horarios.obtener.mockClear();

      for (const hasta of ['2026-05-05', '2025-12-31']) {
        await expect(
          servicio.dias(PROFESIONAL, '2026-01-01', hasta),
        ).rejects.toBeInstanceOf(RangoHorarioInvalidoError);
      }
      expect(horarios.obtener).not.toHaveBeenCalled();
    });
  });
});
