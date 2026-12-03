import { DIA_MS, HORA_MS } from '../domain/parametros-riesgo';
import { SenalesCita } from '../domain/senales-cita';
import {
  ConsultarRiesgoService,
  RANGO_MAXIMO_RIESGO_MS,
} from './consultar-riesgo.service';
import { RangoRiesgoInvalidoError } from './rango-riesgo-invalido.error';

const AHORA = new Date('2026-12-02T15:00:00.000Z');
const DESDE = new Date('2026-12-02T03:00:00.000Z');
const HASTA = new Date('2026-12-04T03:00:00.000Z');
const PROFESIONAL = {
  tenantId: '22222222-2222-4222-8222-222222222222',
  usuarioId: '11111111-1111-4111-8111-111111111111',
};

const en = (delta: number): Date => new Date(AHORA.getTime() + delta);

function senales(
  citaId: string,
  faltan: number,
  extra: Partial<SenalesCita> = {},
): SenalesCita {
  const inicio = en(faltan);
  return {
    citaId,
    tenantId: PROFESIONAL.tenantId,
    usuarioId: PROFESIONAL.usuarioId,
    inicio,
    estado: 'pendiente',
    reservadaEn: new Date(inicio.getTime() - 2 * DIA_MS),
    reagendamientosPedidosPorPaciente: 0,
    recordatoriosHoraVigente: [],
    ultimaAperturaEn: null,
    ...extra,
  };
}

const REBOTE = {
  estado: 'fallido' as const,
  motivo: 'rebote',
  entregadoEn: null,
};

describe('ConsultarRiesgoService (GET /api/riesgo/citas)', () => {
  let lector: { delProfesional: jest.Mock; proximas: jest.Mock };
  const servicio = (activo = true): ConsultarRiesgoService =>
    new ConsultarRiesgoService(lector, activo, {
      reloj: () => AHORA,
    });

  beforeEach(() => {
    lector = {
      delProfesional: jest.fn().mockResolvedValue([]),
      proximas: jest.fn(),
    };
  });

  it('apagado → activo: false, sin citas y sin leer (ni validar el rango)', async () => {
    // Act
    const resultado = await servicio(false).listar(PROFESIONAL, HASTA, DESDE);

    // Assert
    expect(resultado).toEqual({ activo: false, evaluadoEn: AHORA, citas: [] });
    expect(lector.delProfesional).not.toHaveBeenCalled();
  });

  it('lee con el tenant y el profesional del token, el rango y el ahora del reloj', async () => {
    // Act
    const resultado = await servicio().listar(PROFESIONAL, DESDE, HASTA);

    // Assert
    expect(lector.delProfesional).toHaveBeenCalledWith(
      PROFESIONAL.tenantId,
      PROFESIONAL.usuarioId,
      DESDE,
      HASTA,
      AHORA,
    );
    expect(resultado).toEqual({ activo: true, evaluadoEn: AHORA, citas: [] });
  });

  it('ordena alto → medio → bajo y, dentro de cada nivel, por hora; con motivos y sugerencia', async () => {
    // Arrange — el lector las trae por inicio
    lector.delProfesional.mockResolvedValue([
      senales('bajo-1', 1 * HORA_MS, { estado: 'confirmada' }),
      senales('medio-2', 2 * HORA_MS),
      senales('alto-2', 2 * HORA_MS + 1, {
        recordatoriosHoraVigente: [REBOTE],
      }),
      senales('alto-1', 1 * HORA_MS + 1, {
        recordatoriosHoraVigente: [REBOTE],
      }),
      senales('bajo-0', 20 * HORA_MS),
      senales('medio-1', 20 * HORA_MS, { recordatoriosHoraVigente: [REBOTE] }),
    ]);

    // Act
    const { citas } = await servicio().listar(PROFESIONAL, DESDE, HASTA);

    // Assert
    expect(citas.map((c) => [c.citaId, c.nivel, c.sugerencia])).toEqual([
      ['alto-1', 'alto', 'llamar_o_sobrecupo'],
      ['alto-2', 'alto', 'llamar_o_sobrecupo'],
      ['medio-2', 'medio', 'pedir_confirmacion'],
      ['medio-1', 'medio', 'contactar_por_otro_medio'],
      ['bajo-1', 'bajo', null],
      ['bajo-0', 'bajo', null],
    ]);
    expect(citas[0]).toEqual({
      citaId: 'alto-1',
      inicio: en(HORA_MS + 1),
      nivel: 'alto',
      motivos: ['recordatorio_no_entregado', 'sin_confirmar'],
      sugerencia: 'llamar_o_sobrecupo',
    });
  });

  it('sin puntos ni datos de la persona en el resultado', async () => {
    // Arrange
    lector.delProfesional.mockResolvedValue([senales('c1', HORA_MS)]);

    // Act
    const { citas } = await servicio().listar(PROFESIONAL, DESDE, HASTA);

    // Assert
    expect(Object.keys(citas[0]).sort()).toEqual(
      ['citaId', 'inicio', 'motivos', 'nivel', 'sugerencia'].sort(),
    );
  });

  it('descarta las que no aplican (ya empezó o estado no vigente)', async () => {
    // Arrange
    lector.delProfesional.mockResolvedValue([
      senales('empezada', 0),
      senales('cancelada', HORA_MS, { estado: 'cancelada' }),
      senales('vigente', HORA_MS),
    ]);

    // Act
    const { citas } = await servicio().listar(PROFESIONAL, DESDE, HASTA);

    // Assert
    expect(citas.map((c) => c.citaId)).toEqual(['vigente']);
  });

  it('acepta exactamente 8 días', async () => {
    await expect(
      servicio().listar(
        PROFESIONAL,
        DESDE,
        new Date(DESDE.getTime() + RANGO_MAXIMO_RIESGO_MS),
      ),
    ).resolves.toMatchObject({ activo: true });
    expect(RANGO_MAXIMO_RIESGO_MS).toBe(8 * DIA_MS);
  });

  it.each([
    ['más de 8 días', DESDE, new Date(DESDE.getTime() + 8 * DIA_MS + 1)],
    ['hasta = desde', DESDE, DESDE],
    ['hasta < desde', HASTA, DESDE],
    ['desde inválido', new Date(Number.NaN), HASTA],
    ['hasta inválido', DESDE, new Date(Number.NaN)],
  ])('%s → RangoRiesgoInvalidoError, sin leer', async (_caso, desde, hasta) => {
    await expect(
      servicio().listar(PROFESIONAL, desde, hasta),
    ).rejects.toBeInstanceOf(RangoRiesgoInvalidoError);
    expect(lector.delProfesional).not.toHaveBeenCalled();
  });
});
