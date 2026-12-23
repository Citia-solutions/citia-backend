import {
  HorarioAtencion,
  horasOfrecidas,
  JORNADA,
  Tramo,
  TramosDia,
} from '../domain/horario-atencion';
import { ConsultaHorarioService } from './consulta-horario.service';
import { RangoHorarioInvalidoError } from './rango-horario-invalido.error';

const SLUG = 'clinica-demo';
const JUEVES = '2026-09-17';
const VIERNES = '2026-09-18';
const PREDETERMINADAS = horasOfrecidas([JORNADA]);

const t = (desde: string, hasta: string): Tramo => ({ desde, hasta });
const semanaDe = (...tramos: Tramo[]): Tramo[][] =>
  Array.from({ length: 7 }, () => tramos);
const horario = (
  habitual: Tramo[][] | null,
  fechas: [string, TramosDia][] = [],
): HorarioAtencion => new HorarioAtencion(habitual, new Map(fechas));

describe('ConsultaHorarioService', () => {
  let horarios: {
    obtener: jest.Mock;
    obtenerDeOrganizacion: jest.Mock;
    guardarHabitual: jest.Mock;
    reemplazarFechas: jest.Mock;
  };
  let tenants: {
    guardar: jest.Mock;
    findById: jest.Mock;
    findBySlug: jest.Mock;
  };
  let consulta: ConsultaHorarioService;

  beforeEach(() => {
    horarios = {
      obtener: jest.fn().mockResolvedValue(horario(null)),
      obtenerDeOrganizacion: jest.fn().mockResolvedValue([]),
      guardarHabitual: jest.fn(),
      reemplazarFechas: jest.fn(),
    };
    tenants = {
      guardar: jest.fn(),
      findById: jest.fn(),
      findBySlug: jest.fn().mockResolvedValue({ id: 'tenant-1', slug: SLUG }),
    };
    consulta = new ConsultaHorarioService(
      horarios,
      tenants,
      'America/Santiago',
    );
  });

  describe('fueraDeHorario', () => {
    // Jueves 21:30 en Santiago = viernes 00:30 UTC.
    const inicio = new Date('2026-09-18T00:30:00Z');

    it('sin configurar: siempre false', async () => {
      expect(
        await consulta.fueraDeHorario('tenant-1', 'usuario-1', inicio, 60),
      ).toBe(false);
    });

    it('lee el día de la CLÍNICA, en el tx de quien llama', async () => {
      horarios.obtener.mockResolvedValue(
        horario(semanaDe(t('09:00', '13:00'))),
      );

      expect(
        await consulta.fueraDeHorario(
          'tenant-1',
          'usuario-1',
          inicio,
          60,
          'tx',
        ),
      ).toBe(true);
      expect(horarios.obtener).toHaveBeenCalledWith(
        'tenant-1',
        'usuario-1',
        { desde: JUEVES, hasta: JUEVES },
        'tx',
      );
    });
  });

  describe('habitual', () => {
    it('la semana guardada, o null', async () => {
      expect(await consulta.habitual('tenant-1', 'usuario-1', 'tx')).toBeNull();

      const semana = semanaDe(t('09:00', '13:00'));
      horarios.obtener.mockResolvedValue(horario(semana));
      expect(await consulta.habitual('tenant-1', 'usuario-1', 'tx')).toEqual(
        semana,
      );
      expect(horarios.obtener).toHaveBeenLastCalledWith(
        'tenant-1',
        'usuario-1',
        expect.anything(),
        'tx',
      );
    });
  });

  describe('horasPublicas', () => {
    it('una organización sin configurar y una que no existe responden lo mismo', async () => {
      const sinConfigurar = await consulta.horasPublicas(SLUG, JUEVES, VIERNES);
      tenants.findBySlug.mockResolvedValue(null);
      const inexistente = await consulta.horasPublicas(
        'no-existe',
        JUEVES,
        VIERNES,
      );

      expect(inexistente).toEqual(sinConfigurar);
      expect(sinConfigurar).toEqual([
        { fecha: JUEVES, horas: PREDETERMINADAS },
        { fecha: VIERNES, horas: PREDETERMINADAS },
      ]);
    });

    it('une las horas de los profesionales, ordenadas y sin repetir', async () => {
      horarios.obtenerDeOrganizacion.mockResolvedValue([
        horario(semanaDe(t('15:00', '17:00'), t('18:30', '19:30'))),
        horario(semanaDe(t('09:00', '10:00'), t('16:00', '18:00'))),
      ]);

      const [dia] = await consulta.horasPublicas(SLUG, JUEVES, JUEVES);

      expect(dia.horas).toEqual(['09:00', '15:00', '16:00', '17:00', '18:30']);
      expect(horarios.obtenerDeOrganizacion).toHaveBeenCalledWith('tenant-1', {
        desde: JUEVES,
        hasta: JUEVES,
      });
    });

    it('un día cerrado no ofrece horas', async () => {
      horarios.obtenerDeOrganizacion.mockResolvedValue([
        horario(null, [[JUEVES, []]]),
      ]);

      expect(await consulta.horasPublicas(SLUG, JUEVES, VIERNES)).toEqual([
        { fecha: JUEVES, horas: [] },
        // El viernes nadie lo definió: como siempre.
        { fecha: VIERNES, horas: PREDETERMINADAS },
      ]);
    });

    it('quien solo guardó otra fecha no agrega la jornada predeterminada al resto', async () => {
      // Arrange — A tiene habitual; B, solo el viernes
      const a = horario(semanaDe(t('09:00', '10:00')));
      const b = horario(null, [[VIERNES, [t('20:00', '21:00')]]]);
      horarios.obtenerDeOrganizacion.mockResolvedValue([a, b]);

      // Act
      const dias = await consulta.horasPublicas(SLUG, JUEVES, VIERNES);

      // Assert — igual que consultando cada día por separado (`ofrece`)
      expect(dias).toEqual([
        { fecha: JUEVES, horas: ['09:00'] },
        { fecha: VIERNES, horas: ['09:00', '20:00'] },
      ]);
      horarios.obtenerDeOrganizacion.mockResolvedValue([a]);
      expect(await consulta.ofrece(SLUG, JUEVES, '20:00')).toBe(false);
    });

    it('un rango inválido se rechaza antes de buscar la organización', async () => {
      for (const hasta of ['2026-09-16', '2027-09-17']) {
        await expect(
          consulta.horasPublicas(SLUG, JUEVES, hasta),
        ).rejects.toBeInstanceOf(RangoHorarioInvalidoError);
      }
      expect(tenants.findBySlug).not.toHaveBeenCalled();
    });
  });

  describe('ofrece', () => {
    it.each([null, { id: 'tenant-1' }])(
      'sin configurar o sin organización (%p): la jornada predeterminada',
      async (tenant) => {
        tenants.findBySlug.mockResolvedValue(tenant);

        expect(await consulta.ofrece(SLUG, JUEVES, '07:00')).toBe(true);
        expect(await consulta.ofrece(SLUG, JUEVES, '21:00')).toBe(true);
        expect(await consulta.ofrece(SLUG, JUEVES, '22:00')).toBe(false);
        expect(await consulta.ofrece(SLUG, JUEVES, '10:30')).toBe(false);
      },
    );

    it('con horario: solo sus horas de inicio', async () => {
      horarios.obtenerDeOrganizacion.mockResolvedValue([
        horario(semanaDe(t('09:30', '11:30'))),
      ]);

      expect(await consulta.ofrece(SLUG, JUEVES, '10:30')).toBe(true);
      expect(await consulta.ofrece(SLUG, JUEVES, '10:00')).toBe(false);
    });
  });
});
