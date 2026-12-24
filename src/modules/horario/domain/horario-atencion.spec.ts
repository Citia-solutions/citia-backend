import {
  HorarioAtencion,
  horasOfrecidas,
  JORNADA,
  normalizarSemana,
  normalizarTramos,
  posicionEnSemana,
  Tramo,
} from './horario-atencion';
import { HorarioInvalidoError } from './horario-invalido.error';

const TZ = 'America/Santiago';

const t = (desde: string, hasta: string): Tramo => ({ desde, hasta });
/** Solo el lunes tiene los tramos dados; el resto de la semana, cerrado. */
const soloLunes = (...tramos: Tramo[]): Tramo[][] => [
  tramos,
  [],
  [],
  [],
  [],
  [],
  [],
];

describe('normalizarTramos', () => {
  it('ordena los tramos y admite el día sin atención', () => {
    expect(
      normalizarTramos([t('15:00', '19:00'), t('09:00', '13:00')]),
    ).toEqual([t('09:00', '13:00'), t('15:00', '19:00')]);
    expect(normalizarTramos([])).toEqual([]);
  });

  it('une dos tramos pegados', () => {
    expect(
      normalizarTramos([t('13:00', '17:00'), t('09:00', '13:00')]),
    ).toEqual([t('09:00', '17:00')]);
  });

  it('acepta los bordes de la jornada, las medias horas y el tramo de una hora', () => {
    expect(normalizarTramos([JORNADA])).toEqual([JORNADA]);
    expect(normalizarTramos([t('09:30', '10:30')])).toEqual([
      t('09:30', '10:30'),
    ]);
  });

  it.each([
    ['cruce', [t('09:00', '13:00'), t('12:30', '15:00')], 'cruzar'],
    ['uno dentro de otro', [t('09:00', '18:00'), t('10:00', '12:00')], 'cruz'],
    ['repetido', [t('09:00', '13:00'), t('09:00', '13:00')], 'cruzar'],
    ['antes de la jornada', [t('06:30', '10:00')], 'entre las 07:00'],
    ['después de la jornada', [t('20:00', '22:30')], 'las 22:00'],
    ['menos de una hora', [t('09:00', '09:30')], 'al menos una hora'],
    ['al revés', [t('13:00', '09:00')], 'al menos una hora'],
    ['ni en punto ni a la media', [t('09:15', '11:00')], 'a la media'],
    ['hora mal escrita', [t('9:00', '11:00')], 'HH:mm'],
    [
      'cuatro tramos',
      [
        t('07:00', '08:00'),
        t('09:00', '10:00'),
        t('11:00', '12:00'),
        t('13:00', '14:00'),
      ],
      'máximo 3',
    ],
  ])('rechaza %s', (_caso, tramos, mensaje) => {
    expect(() => normalizarTramos(tramos)).toThrow(HorarioInvalidoError);
    expect(() => normalizarTramos(tramos)).toThrow(mensaje);
  });
});

describe('normalizarSemana', () => {
  it('normaliza cada día', () => {
    expect(
      normalizarSemana(soloLunes(t('15:00', '16:00'), t('09:00', '10:00')))[0],
    ).toEqual([t('09:00', '10:00'), t('15:00', '16:00')]);
  });

  it('exige los 7 días', () => {
    expect(() => normalizarSemana([[], []])).toThrow('los 7 días');
  });
});

describe('horasOfrecidas', () => {
  it('sin configurar, las 15 horas de siempre: 07:00 a 21:00', () => {
    const horas = horasOfrecidas([JORNADA]);
    expect(horas).toHaveLength(15);
    expect(horas[0]).toBe('07:00');
    expect(horas.at(-1)).toBe('21:00');
  });

  it('solo bloques completos, contados desde el inicio de cada tramo', () => {
    expect(horasOfrecidas([t('09:30', '12:00'), t('15:00', '17:00')])).toEqual([
      '09:30',
      '10:30',
      '15:00',
      '16:00',
    ]);
    expect(horasOfrecidas([])).toEqual([]);
  });
});

describe('posicionEnSemana', () => {
  it('lunes = 0 y domingo = 6', () => {
    expect(posicionEnSemana('2026-09-14')).toBe(0);
    expect(posicionEnSemana('2026-09-20')).toBe(6);
  });
});

describe('HorarioAtencion', () => {
  const LUNES = '2026-09-14';

  describe('dia', () => {
    it('resuelve fecha > habitual > predeterminado', () => {
      const especial = new Map([[LUNES, [t('10:00', '12:00')]]]);

      expect(new HorarioAtencion(null).dia(LUNES)).toEqual({
        tramos: [JORNADA],
        origen: 'predeterminado',
      });
      expect(
        new HorarioAtencion(soloLunes(t('09:00', '13:00'))).dia(LUNES),
      ).toEqual({ tramos: [t('09:00', '13:00')], origen: 'habitual' });
      expect(
        new HorarioAtencion(soloLunes(t('09:00', '13:00')), especial).dia(
          LUNES,
        ),
      ).toEqual({ tramos: [t('10:00', '12:00')], origen: 'fecha' });
      // Sin habitual, las demás fechas siguen en lo predeterminado.
      expect(new HorarioAtencion(null, especial).dia('2026-09-15').origen).toBe(
        'predeterminado',
      );
    });

    it('una fecha cerrada (sin tramos) manda sobre el habitual', () => {
      const horario = new HorarioAtencion(
        soloLunes(t('09:00', '13:00')),
        new Map([[LUNES, []]]),
      );
      expect(horario.dia(LUNES)).toEqual({ tramos: [], origen: 'fecha' });
    });
  });

  describe('dejaFuera', () => {
    // 14-sep-2026: Santiago ya está en UTC-3.
    const lunesA = (hora: string): Date =>
      new Date(`${LUNES}T${hora}:00-03:00`);
    const conPausa = new HorarioAtencion(
      soloLunes(t('09:00', '13:00'), t('15:00', '19:00')),
    );

    it.each([
      ['al abrir', '09:00', 60, false],
      ['termina justo al cerrar', '12:00', 60, false],
      ['termina un minuto después', '12:00', 61, true],
      ['empieza antes de abrir', '08:30', 60, true],
      ['cruza la pausa', '12:30', 180, true],
      ['dentro de la pausa', '13:30', 30, true],
      ['de noche, cruza la medianoche', '23:30', 60, true],
    ])('%s (%s, %i min) → %s', (_caso, hora, duracion, esperado) => {
      expect(conPausa.dejaFuera(lunesA(hora), duracion, TZ)).toBe(esperado);
    });

    it('un día cerrado deja fuera cualquier cita', () => {
      const martes = new Date('2026-09-15T10:00:00-03:00');
      expect(conPausa.dejaFuera(martes, 30, TZ)).toBe(true);
    });

    it('sin configurar nunca avisa, ni de madrugada ni cruzando la medianoche', () => {
      const horario = new HorarioAtencion(null);
      expect(horario.dejaFuera(lunesA('03:00'), 60, TZ)).toBe(false);
      expect(horario.dejaFuera(lunesA('23:30'), 600, TZ)).toBe(false);
    });

    it('usa el día de la clínica, no el de UTC', () => {
      // Lunes 21:30 en Santiago = martes 00:30 UTC.
      const horario = new HorarioAtencion(soloLunes(t('20:00', '22:00')));
      expect(horario.dejaFuera(new Date('2026-09-15T00:30:00Z'), 30, TZ)).toBe(
        false,
      );
    });

    it('sigue la hora de pared a los dos lados del cambio de hora de Chile', () => {
      // 2026: el reloj se adelanta la noche del sábado 5 al domingo 6 de sep.
      const deNueveADiez = new HorarioAtencion(
        Array.from({ length: 7 }, () => [t('09:00', '10:00')]),
      );
      const antes = new Date('2026-09-05T13:00:00Z'); // 09:00 en UTC-4
      const despues = new Date('2026-09-06T12:00:00Z'); // 09:00 en UTC-3

      expect(deNueveADiez.dejaFuera(antes, 60, TZ)).toBe(false);
      expect(deNueveADiez.dejaFuera(despues, 60, TZ)).toBe(false);
      // La misma hora UTC del sábado ya son las 10:00 del domingo.
      expect(
        deNueveADiez.dejaFuera(new Date('2026-09-06T13:00:00Z'), 60, TZ),
      ).toBe(true);
    });
  });
});
