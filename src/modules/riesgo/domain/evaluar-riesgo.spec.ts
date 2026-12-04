import { EstadoCita } from '../../cita/domain/cita.entity';
import { evaluarRiesgo, nivelDePuntos, REGLAS_RIESGO } from './evaluar-riesgo';
import { DIA_MS, HORA_MS, PARAMETROS_RIESGO } from './parametros-riesgo';
import {
  AporteRegla,
  MOTIVOS_RIESGO,
  MotivoRiesgo,
  NivelRiesgo,
  ReglaRiesgo,
} from './regla-riesgo';
import { sugerir, SugerenciaRiesgo } from './sugerencia';
import {
  EstadoRecordatorioLeido,
  RecordatorioLeido,
  SenalesCita,
} from './senales-cita';

/**
 * Motor del riesgo de la cita (plan US-07.02, Definición de Terminado,
 * "Dominio"): casos dorados, bordes de tiempo ±1 ms con reloj fijo (también
 * a través del cambio de hora de Chile), estados que no aplican, umbrales y
 * la Estrategia (una regla inyectada). Calificación del paciente = 0.
 *
 * Los plazos y pesos se leen de `PARAMETROS_RIESGO`: calibrar un peso solo
 * debería romper el nivel de los casos afectados y el test que fija los
 * valores de ADR-14 §5.b (`parametros-riesgo.spec.ts`).
 */

const P = PARAMETROS_RIESGO;
const AHORA = new Date('2026-12-02T15:00:00.000Z');
const ms = (fecha: Date, delta: number): Date =>
  new Date(fecha.getTime() + delta);

interface Escenario {
  /** `inicio − AHORA`. */
  faltan?: number;
  /** `inicio − reservadaEn`. */
  anticipacion?: number;
  estado?: string;
  reagendamientos?: number;
  recordatorios?: RecordatorioLeido[];
  /** Apertura relativa a AHORA (negativa = en el pasado), o `null`. */
  aperturaHace?: number | null;
}

function cita({
  faltan = 20 * HORA_MS,
  anticipacion = 2 * DIA_MS,
  estado = EstadoCita.PENDIENTE,
  reagendamientos = 0,
  recordatorios = [],
  aperturaHace = null,
}: Escenario = {}): SenalesCita {
  const inicio = ms(AHORA, faltan);
  return {
    citaId: 'c1',
    tenantId: 't1',
    usuarioId: 'u1',
    inicio,
    estado,
    reservadaEn: ms(inicio, -anticipacion),
    reagendamientosPedidosPorPaciente: reagendamientos,
    recordatoriosHoraVigente: recordatorios,
    ultimaAperturaEn: aperturaHace === null ? null : ms(AHORA, -aperturaHace),
  };
}

const rec = (
  estado: EstadoRecordatorioLeido,
  motivo: string | null = null,
  entregadoHace: number | null = null,
): RecordatorioLeido => ({
  estado,
  motivo,
  entregadoEn: entregadoHace === null ? null : ms(AHORA, -entregadoHace),
});

const entregadoHace = (hace: number): RecordatorioLeido =>
  rec('entregado', null, hace);
const rebote = rec('fallido', 'rebote');

const puntosDe = (motivos: readonly MotivoRiesgo[]): number =>
  motivos.reduce((suma, m) => suma + P.pesos[m], 0);

describe('evaluarRiesgo (US-07.02, ADR-14 E4)', () => {
  describe('casos dorados (plan, Definición de Terminado; calificación = 0)', () => {
    it.each<
      [
        string,
        Escenario,
        number,
        NivelRiesgo,
        MotivoRiesgo[],
        SugerenciaRiesgo | null,
      ]
    >([
      [
        'pendiente, reserva de 2 días, entregado hace 2 h, faltan 20 h',
        { recordatorios: [entregadoHace(2 * HORA_MS)] },
        0,
        'bajo',
        [],
        null,
      ],
      [
        'confirmada, sin nada más',
        { estado: EstadoCita.CONFIRMADA },
        -4,
        'bajo',
        ['confirmada'],
        null,
      ],
      [
        'entregado hace 12 h sin apertura, faltan 10 h',
        {
          faltan: 10 * HORA_MS,
          recordatorios: [entregadoHace(P.sinAbrirTrasEntregaMs)],
        },
        1,
        'medio',
        ['enlace_sin_abrir'],
        'pedir_confirmacion',
      ],
      [
        'entregado hace 12 h sin apertura y faltan 3 h',
        {
          faltan: P.sinConfirmarAntesMs,
          recordatorios: [entregadoHace(P.sinAbrirTrasEntregaMs)],
        },
        2,
        'medio',
        ['enlace_sin_abrir', 'sin_confirmar'],
        'pedir_confirmacion',
      ],
      [
        'un fallido/rebote y ninguno enviado',
        { recordatorios: [rebote] },
        3,
        'medio',
        ['recordatorio_no_entregado'],
        'contactar_por_otro_medio',
      ],
      [
        'rebote y faltan 2 h, pendiente',
        { faltan: 2 * HORA_MS, recordatorios: [rebote] },
        4,
        'alto',
        ['recordatorio_no_entregado', 'sin_confirmar'],
        'llamar_o_sobrecupo',
      ],
      [
        'reserva de 20 días + 2 reagendamientos del paciente + rebote + faltan 1 h (el máximo)',
        {
          faltan: HORA_MS,
          anticipacion: 20 * DIA_MS,
          reagendamientos: P.reagendamientosMinimos,
          recordatorios: [rebote],
        },
        6,
        'alto',
        [
          'reserva_lejana',
          'reagendada_por_paciente',
          'recordatorio_no_entregado',
          'sin_confirmar',
        ],
        'llamar_o_sobrecupo',
      ],
      [
        'confirmada + rebote',
        { estado: EstadoCita.CONFIRMADA, recordatorios: [rebote] },
        -1,
        'bajo',
        ['recordatorio_no_entregado', 'confirmada'],
        null,
      ],
      [
        'omitido/creada_tarde',
        { recordatorios: [rec('omitido', 'creada_tarde')] },
        0,
        'bajo',
        [],
        null,
      ],
      [
        'cancelado/desactivado (recordatorios apagados)',
        { recordatorios: [rec('cancelado', 'desactivado')] },
        0,
        'bajo',
        [],
        null,
      ],
      [
        'omitido/sin_consentimiento',
        { recordatorios: [rec('omitido', 'sin_consentimiento')] },
        0,
        'bajo',
        [],
        null,
      ],
      ...(
        [
          ['omitido', 'limite_tenant'],
          ['fallido', 'cuota_agotada'],
          ['fallido', 'vencido'],
          ['fallido', 'rechazado'],
        ] as const
      ).map(
        ([estado, motivo]): [
          string,
          Escenario,
          number,
          NivelRiesgo,
          MotivoRiesgo[],
          SugerenciaRiesgo | null,
        ] => [
          `${estado}/${motivo}`,
          { recordatorios: [rec(estado, motivo)] },
          3,
          'medio',
          ['recordatorio_no_entregado'],
          'contactar_por_otro_medio',
        ],
      ),
      [
        'omitido/fusionado + otro entregado',
        {
          recordatorios: [
            rec('omitido', 'fusionado'),
            entregadoHace(2 * HORA_MS),
          ],
        },
        0,
        'bajo',
        [],
        null,
      ],
      [
        'un fallido y otro enviado',
        { recordatorios: [rebote, rec('enviado')] },
        0,
        'bajo',
        [],
        null,
      ],
      [
        // El lector solo trae los de `inicio_cita = citas.inicio`: el fallido
        // de la hora anterior no llega al dominio.
        'un fallido de la hora anterior (no viene en la hora vigente)',
        { recordatorios: [] },
        0,
        'bajo',
        [],
        null,
      ],
      [
        // 2 del profesional y "1 del paciente + 1 vacío" cuentan 0 y 1.
        '2 reagendamientos del profesional · 1 del paciente y 1 vacío',
        { reagendamientos: P.reagendamientosMinimos - 1 },
        0,
        'bajo',
        [],
        null,
      ],
      [
        '2 reagendamientos del paciente',
        { reagendamientos: P.reagendamientosMinimos },
        1,
        'medio',
        ['reagendada_por_paciente'],
        'pedir_confirmacion',
      ],
    ])(
      '%s → %d, %s',
      (_situacion, escenario, puntosAdr, nivel, motivos, sugerencia) => {
        // Act
        const evaluacion = evaluarRiesgo(cita(escenario), AHORA);

        // Assert
        expect(evaluacion).toEqual({
          nivel,
          puntos: puntosDe(motivos),
          motivos,
        });
        // Los puntos de la tabla de ADR-14 (con los pesos de hoy)
        expect(evaluacion?.puntos).toBe(puntosAdr);
        expect(sugerir(evaluacion!.nivel, evaluacion!.motivos)).toBe(
          sugerencia,
        );
      },
    );

    it.each([
      ...P.motivosFalla.fallido.map((m) => ['fallido', m] as const),
      ...P.motivosFalla.omitido.map((m) => ['omitido', m] as const),
    ])('toda falla de los parámetros suma: %s/%s', (estado, motivo) => {
      expect(
        evaluarRiesgo(cita({ recordatorios: [rec(estado, motivo)] }), AHORA)
          ?.motivos,
      ).toEqual(['recordatorio_no_entregado']);
    });

    it.each<[EstadoRecordatorioLeido, string | null]>([
      ['programado', null],
      ['cancelado', 'cita_terminal'],
      ['cancelado', 'reprogramado'],
      ['cancelado', 'desactivado'],
      ['omitido', 'creada_tarde'],
      ['omitido', 'fusionado'],
      ['omitido', 'sin_consentimiento'],
      ['fallido', null],
      ['omitido', null],
      // Un motivo de `fallido` con estado `omitido` (y al revés) no es falla.
      ['omitido', 'rebote'],
      ['fallido', 'sin_correo'],
    ])('no es falla: %s/%s', (estado, motivo) => {
      expect(
        evaluarRiesgo(cita({ recordatorios: [rec(estado, motivo)] }), AHORA)
          ?.motivos,
      ).toEqual([]);
    });

    it('el +3 y el +1 del enlace nunca suman juntos (rango −4..+6)', () => {
      // Arrange — una falla y una entrega vieja sin abrir
      const s = cita({
        recordatorios: [rebote, entregadoHace(P.sinAbrirTrasEntregaMs)],
      });

      // Act & Assert — la entrega anula el +3; queda solo el enlace
      expect(evaluarRiesgo(s, AHORA)?.motivos).toEqual(['enlace_sin_abrir']);
    });
  });

  describe('bordes de tiempo (±1 ms, reloj fijo)', () => {
    it.each([
      ['14 días exactos no suma', P.reservaLejanaMs, false],
      ['14 días + 1 ms suma', P.reservaLejanaMs + 1, true],
      ['14 días − 1 ms no suma', P.reservaLejanaMs - 1, false],
    ])('reserva lejana: %s', (_caso, anticipacion, suma) => {
      const motivos = evaluarRiesgo(cita({ anticipacion }), AHORA)?.motivos;
      expect(motivos?.includes('reserva_lejana')).toBe(suma);
    });

    it.each([
      [
        '12 h − 1 ms después de la entrega no suma',
        P.sinAbrirTrasEntregaMs - 1,
        false,
      ],
      ['12 h exactas suma', P.sinAbrirTrasEntregaMs, true],
      ['12 h + 1 ms suma', P.sinAbrirTrasEntregaMs + 1, true],
    ])('enlace sin abrir: %s', (_caso, hace, suma) => {
      const motivos = evaluarRiesgo(
        cita({ recordatorios: [entregadoHace(hace)] }),
        AHORA,
      )?.motivos;
      expect(motivos?.includes('enlace_sin_abrir')).toBe(suma);
    });

    it.each([
      ['a 3 h + 1 ms del inicio no suma', P.sinConfirmarAntesMs + 1, false],
      ['a 3 h exactas suma', P.sinConfirmarAntesMs, true],
      ['a 3 h − 1 ms suma', P.sinConfirmarAntesMs - 1, true],
    ])('sin confirmar: %s', (_caso, faltan, suma) => {
      const motivos = evaluarRiesgo(cita({ faltan }), AHORA)?.motivos;
      expect(motivos?.includes('sin_confirmar')).toBe(suma);
    });

    it('ahora = inicio → no aplica; inicio − 1 ms → evalúa', () => {
      expect(evaluarRiesgo(cita({ faltan: 0 }), AHORA)).toBeNull();
      expect(evaluarRiesgo(cita({ faltan: -1 }), AHORA)).toBeNull();
      expect(evaluarRiesgo(cita({ faltan: 1 }), AHORA)).toEqual({
        nivel: 'medio',
        puntos: P.pesos.sin_confirmar,
        motivos: ['sin_confirmar'],
      });
    });

    describe('apertura del enlace respecto de la reserva', () => {
      // Entregado hace 12 h, reservada hace 2 días − 20 h = hace 28 h.
      const base = {
        recordatorios: [entregadoHace(P.sinAbrirTrasEntregaMs)],
      };
      const reservadaHace = 2 * DIA_MS - 20 * HORA_MS;

      it.each([
        ['sin apertura → no abierto', null, true],
        [
          'apertura 1 ms ANTES de la reserva → no abierto',
          reservadaHace + 1,
          true,
        ],
        ['apertura justo en la reserva → abierto', reservadaHace, false],
        ['apertura posterior → abierto', HORA_MS, false],
      ])('%s', (_caso, aperturaHace, suma) => {
        const motivos = evaluarRiesgo(
          cita({ ...base, aperturaHace }),
          AHORA,
        )?.motivos;
        expect(motivos?.includes('enlace_sin_abrir')).toBe(suma);
      });
    });

    it('cuenta desde la PRIMERA entrega de la hora vigente', () => {
      const s = cita({
        recordatorios: [
          entregadoHace(HORA_MS),
          entregadoHace(P.sinAbrirTrasEntregaMs),
        ],
      });
      expect(evaluarRiesgo(s, AHORA)?.motivos).toEqual(['enlace_sin_abrir']);
    });

    it('un "entregado" sin fecha de entrega no cuenta para el enlace', () => {
      const s = cita({ recordatorios: [rec('entregado', null, null)] });
      expect(evaluarRiesgo(s, AHORA)?.motivos).toEqual([]);
    });

    it('un "enviado" no cuenta como entrega para el enlace', () => {
      const s = cita({
        recordatorios: [rec('enviado', null, P.sinAbrirTrasEntregaMs)],
      });
      expect(evaluarRiesgo(s, AHORA)?.motivos).toEqual([]);
    });

    describe('cambio de hora de America/Santiago: se mide en ms, no en días', () => {
      /** La hora de pared en Santiago ("HH:MM"), para fijar el supuesto. */
      const horaSantiago = (fecha: Date): string =>
        new Intl.DateTimeFormat('es-CL', {
          timeZone: 'America/Santiago',
          hour: '2-digit',
          minute: '2-digit',
          hourCycle: 'h23',
        }).format(fecha);

      const reservaDe = (reservadaEn: Date, inicio: Date): SenalesCita => ({
        ...cita(),
        inicio,
        reservadaEn,
        estado: EstadoCita.CONFIRMADA,
      });

      it('abril (fin del horario de verano): 14 días de calendario son 14 d + 1 h → suma', () => {
        // Arrange — las 12:00 de Santiago en los dos días (UTC−3 → UTC−4)
        const reservadaEn = new Date('2026-03-28T12:00:00-03:00');
        const inicio = new Date('2026-04-11T12:00:00-04:00');
        expect(horaSantiago(reservadaEn)).toBe('12:00');
        expect(horaSantiago(inicio)).toBe('12:00');
        expect(inicio.getTime() - reservadaEn.getTime()).toBe(
          P.reservaLejanaMs + HORA_MS,
        );

        // Act
        const motivos = evaluarRiesgo(
          reservaDe(reservadaEn, inicio),
          new Date('2026-03-29T12:00:00Z'),
        )?.motivos;

        // Assert
        expect(motivos).toEqual(['reserva_lejana', 'confirmada']);
      });

      it('septiembre (inicio del horario de verano): 14 días de calendario son 14 d − 1 h → no suma', () => {
        // Arrange — las 12:00 de Santiago en los dos días (UTC−4 → UTC−3)
        const reservadaEn = new Date('2026-08-30T12:00:00-04:00');
        const inicio = new Date('2026-09-13T12:00:00-03:00');
        expect(horaSantiago(reservadaEn)).toBe('12:00');
        expect(horaSantiago(inicio)).toBe('12:00');
        expect(inicio.getTime() - reservadaEn.getTime()).toBe(
          P.reservaLejanaMs - HORA_MS,
        );

        // Act
        const motivos = evaluarRiesgo(
          reservaDe(reservadaEn, inicio),
          new Date('2026-08-31T12:00:00Z'),
        )?.motivos;

        // Assert
        expect(motivos).toEqual(['confirmada']);
      });
    });
  });

  describe('estados que no aplican', () => {
    it.each([
      EstadoCita.CANCELADA,
      EstadoCita.ASISTIO,
      EstadoCita.NO_ASISTIO,
      EstadoCita.GHOSTING,
      'desconocido',
    ])('%s → null', (estado) => {
      expect(
        evaluarRiesgo(cita({ estado, recordatorios: [rebote] }), AHORA),
      ).toBeNull();
    });

    it('un "ahora" inválido → null', () => {
      expect(evaluarRiesgo(cita(), new Date(Number.NaN))).toBeNull();
    });
  });

  describe('umbrales y orden', () => {
    it.each<[number, NivelRiesgo]>([
      [-4, 'bajo'],
      [0, 'bajo'],
      [1, 'medio'],
      [3, 'medio'],
      [4, 'alto'],
      [6, 'alto'],
    ])('%d puntos → %s', (puntos, nivel) => {
      expect(nivelDePuntos(puntos)).toBe(nivel);
    });

    it('las reglas de hoy van en el orden de MOTIVOS_RIESGO', () => {
      expect(REGLAS_RIESGO.map((r) => r.motivo)).toEqual([...MOTIVOS_RIESGO]);
    });

    it('los motivos salen en el orden de la lista de reglas', () => {
      // Arrange
      const s = cita({
        faltan: HORA_MS,
        anticipacion: 20 * DIA_MS,
        recordatorios: [rebote],
      });

      // Act
      const alReves = evaluarRiesgo(s, AHORA, P, [...REGLAS_RIESGO].reverse());

      // Assert
      expect(alReves?.motivos).toEqual([
        'sin_confirmar',
        'recordatorio_no_entregado',
        'reserva_lejana',
      ]);
    });
  });

  describe('Estrategia: el motor acepta reglas nuevas sin cambiar', () => {
    const reglaFalsa = (puntos: number): ReglaRiesgo => ({
      motivo: 'reserva_lejana',
      aporte: (): AporteRegla => ({ motivo: 'reserva_lejana', puntos }),
    });

    it('una regla falsa de +2 sube una cita de bajo a medio', () => {
      // Arrange
      const s = cita();
      expect(evaluarRiesgo(s, AHORA)?.nivel).toBe('bajo');

      // Act
      const conExtra = evaluarRiesgo(s, AHORA, P, [
        ...REGLAS_RIESGO,
        reglaFalsa(2),
      ]);

      // Assert
      expect(conExtra).toEqual({
        nivel: 'medio',
        puntos: 2,
        motivos: ['reserva_lejana'],
      });
    });

    it('la regla recibe las señales, el ahora y los parámetros', () => {
      // Arrange
      const aporte = jest.fn().mockReturnValue(null);
      const s = cita();

      // Act
      evaluarRiesgo(s, AHORA, P, [{ motivo: 'confirmada', aporte }]);

      // Assert
      expect(aporte).toHaveBeenCalledWith(s, AHORA, P);
    });

    it('otros parámetros cambian el resultado sin tocar las reglas (calibración)', () => {
      // Arrange — un umbral de alto más bajo
      const calibrados = { ...P, umbrales: { bajoHasta: 0, altoDesde: 3 } };

      // Act & Assert
      expect(
        evaluarRiesgo(cita({ recordatorios: [rebote] }), AHORA, calibrados)
          ?.nivel,
      ).toBe('alto');
    });
  });
});
