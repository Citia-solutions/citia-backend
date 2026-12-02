import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { preProcessFile } from 'typescript';

import { TransactionContext } from '../../../shared/application/transaction-runner';
import {
  DIA_MS,
  HORA_MS,
  PARAMETROS_RIESGO,
} from '../domain/parametros-riesgo';
import { NivelRiesgo } from '../domain/regla-riesgo';
import { SenalesCita } from '../domain/senales-cita';
import { ObservadorCambioRiesgo } from './observador-cambio-riesgo';
import {
  CLAVE_CANDADO_RIESGO,
  RegistrarEvaluacionesService,
} from './registrar-evaluaciones.service';

const AHORA = new Date('2026-12-02T15:00:30.000Z');
const TX: TransactionContext = { tx: 'del-tick' };
const TENANT_A = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const TENANT_B = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';

const en = (delta: number): Date => new Date(AHORA.getTime() + delta);

function senales(
  citaId: string,
  tenantId: string,
  extra: Partial<SenalesCita> = {},
): SenalesCita {
  const inicio = en(20 * HORA_MS);
  return {
    citaId,
    tenantId,
    usuarioId: 'u1',
    inicio,
    estado: 'pendiente',
    reservadaEn: new Date(inicio.getTime() - 2 * DIA_MS),
    reagendamientosPedidosPorPaciente: 0,
    recordatoriosHoraVigente: [],
    ultimaAperturaEn: null,
    ...extra,
  };
}

describe('RegistrarEvaluacionesService (tarea riesgo.evaluacion)', () => {
  let transacciones: { run: jest.Mock };
  let candado: { tomar: jest.Mock };
  let lector: { proximas: jest.Mock; delProfesional: jest.Mock };
  let evaluaciones: { ultimosNiveles: jest.Mock; insertar: jest.Mock };
  let observador: { alCambiarNivel: jest.Mock };

  const servicio = (
    observadores: ObservadorCambioRiesgo[] = [],
  ): RegistrarEvaluacionesService =>
    new RegistrarEvaluacionesService(
      transacciones,
      candado,
      lector,
      evaluaciones,
      { reloj: () => AHORA, observadores },
    );

  const anteriores = (niveles: Record<string, NivelRiesgo>): void => {
    evaluaciones.ultimosNiveles.mockResolvedValue(
      new Map(Object.entries(niveles)),
    );
  };

  beforeEach(() => {
    transacciones = {
      run: jest.fn((trabajo: (tx: TransactionContext) => Promise<unknown>) =>
        trabajo(TX),
      ),
    };
    candado = { tomar: jest.fn().mockResolvedValue(true) };
    lector = {
      proximas: jest.fn().mockResolvedValue([]),
      delProfesional: jest.fn(),
    };
    evaluaciones = {
      ultimosNiveles: jest.fn().mockResolvedValue(new Map()),
      insertar: jest.fn().mockResolvedValue(undefined),
    };
    observador = { alCambiarNivel: jest.fn().mockResolvedValue(undefined) };
  });

  it('sin candado (otra réplica) → no lee ni escribe', async () => {
    // Arrange
    candado.tomar.mockResolvedValue(false);

    // Act
    const resultado = await servicio([observador]).ejecutar({ limite: 2000 });

    // Assert
    expect(resultado).toEqual({ ejecutada: false });
    expect(candado.tomar).toHaveBeenCalledWith(CLAVE_CANDADO_RIESGO, TX);
    expect(lector.proximas).not.toHaveBeenCalled();
    expect(evaluaciones.ultimosNiveles).not.toHaveBeenCalled();
    expect(evaluaciones.insertar).not.toHaveBeenCalled();
    expect(observador.alCambiarNivel).not.toHaveBeenCalled();
  });

  it('todo en UNA transacción: candado, lectura de 7 días con el límite, niveles y fotos', async () => {
    // Arrange
    lector.proximas.mockResolvedValue([senales('c1', TENANT_A)]);

    // Act
    await servicio().ejecutar({ limite: 2000 });

    // Assert
    expect(transacciones.run).toHaveBeenCalledTimes(1);
    expect(lector.proximas).toHaveBeenCalledWith(
      AHORA,
      en(PARAMETROS_RIESGO.ventanaBarridoMs),
      2000,
      TX,
    );
    expect(evaluaciones.ultimosNiveles).toHaveBeenCalledWith(['c1'], TX);
    expect(evaluaciones.insertar).toHaveBeenCalledWith(expect.any(Array), TX);
  });

  it('primera evaluación → foto con versión, puntos, motivos y evaluadaEn = ahora', async () => {
    // Arrange
    lector.proximas.mockResolvedValue([
      senales('c1', TENANT_A, {
        recordatoriosHoraVigente: [
          { estado: 'fallido', motivo: 'rebote', entregadoEn: null },
        ],
      }),
      senales('c2', TENANT_B, { estado: 'confirmada' }),
    ]);

    // Act
    const resultado = await servicio().ejecutar({ limite: 2000 });

    // Assert
    expect(evaluaciones.insertar).toHaveBeenCalledWith(
      [
        {
          tenantId: TENANT_A,
          citaId: 'c1',
          nivel: 'medio',
          puntos: 3,
          motivos: ['recordatorio_no_entregado'],
          versionParametros: PARAMETROS_RIESGO.version,
          evaluadaEn: AHORA,
        },
        {
          tenantId: TENANT_B,
          citaId: 'c2',
          nivel: 'bajo',
          puntos: -4,
          motivos: ['confirmada'],
          versionParametros: PARAMETROS_RIESGO.version,
          evaluadaEn: AHORA,
        },
      ],
      TX,
    );
    expect(resultado).toEqual({
      ejecutada: true,
      evaluadas: 2,
      fotos: 2,
      truncado: false,
    });
  });

  it('mismo nivel → sin foto; nivel distinto → foto', async () => {
    // Arrange — c1 sigue bajo; c2 pasa de bajo a medio
    lector.proximas.mockResolvedValue([
      senales('c1', TENANT_A),
      senales('c2', TENANT_A, { inicio: en(2 * HORA_MS) }),
    ]);
    anteriores({ c1: 'bajo', c2: 'bajo' });

    // Act
    const resultado = await servicio([observador]).ejecutar({ limite: 2000 });

    // Assert
    expect(evaluaciones.insertar).toHaveBeenCalledWith(
      [expect.objectContaining({ citaId: 'c2', nivel: 'medio' })],
      TX,
    );
    expect(resultado).toMatchObject({ evaluadas: 2, fotos: 1 });
    expect(observador.alCambiarNivel).toHaveBeenCalledWith(
      [
        {
          foto: expect.objectContaining({
            citaId: 'c2',
            nivel: 'medio',
          }) as unknown,
          nivelAnterior: 'bajo',
        },
      ],
      TX,
    );
  });

  it('sin cambios → no inserta ni avisa a los observadores', async () => {
    // Arrange
    lector.proximas.mockResolvedValue([senales('c1', TENANT_A)]);
    anteriores({ c1: 'bajo' });

    // Act
    const resultado = await servicio([observador]).ejecutar({ limite: 2000 });

    // Assert
    expect(evaluaciones.insertar).not.toHaveBeenCalled();
    expect(observador.alCambiarNivel).not.toHaveBeenCalled();
    expect(resultado).toEqual({
      ejecutada: true,
      evaluadas: 1,
      fotos: 0,
      truncado: false,
    });
  });

  it('descarta las que no aplican antes de buscar su última foto', async () => {
    // Arrange
    lector.proximas.mockResolvedValue([
      senales('empezada', TENANT_A, { inicio: AHORA }),
      senales('cancelada', TENANT_A, { estado: 'cancelada' }),
      senales('c1', TENANT_A),
    ]);

    // Act
    const resultado = await servicio().ejecutar({ limite: 2000 });

    // Assert
    expect(evaluaciones.ultimosNiveles).toHaveBeenCalledWith(['c1'], TX);
    expect(resultado).toMatchObject({ evaluadas: 1, fotos: 1 });
  });

  it('truncado cuando el lector llega al límite', async () => {
    // Arrange
    lector.proximas.mockResolvedValue([
      senales('c1', TENANT_A),
      senales('c2', TENANT_A),
    ]);

    // Act & Assert
    await expect(servicio().ejecutar({ limite: 2 })).resolves.toMatchObject({
      truncado: true,
    });
    await expect(servicio().ejecutar({ limite: 3 })).resolves.toMatchObject({
      truncado: false,
    });
  });

  it.each([0, -1, 1.5, Number.NaN])(
    'limite %p → RangeError sin abrir transacción',
    async (limite) => {
      await expect(servicio().ejecutar({ limite })).rejects.toThrow(RangeError);
      expect(transacciones.run).not.toHaveBeenCalled();
    },
  );

  it('un error de la base sube (la transacción se revierte entera)', async () => {
    // Arrange
    lector.proximas.mockResolvedValue([senales('c1', TENANT_A)]);
    evaluaciones.insertar.mockRejectedValue(new Error('db'));

    // Act & Assert
    await expect(servicio().ejecutar({ limite: 2000 })).rejects.toThrow('db');
  });

  it('no publica nada en el outbox (plan R4): no importa PublicadorEventos', () => {
    // Arrange
    const fuente = readFileSync(
      join(__dirname, 'registrar-evaluaciones.service.ts'),
      'utf8',
    );
    const importados = preProcessFile(fuente, true, true).importedFiles.map(
      (f) => f.fileName,
    );

    // Assert — y sus dependencias obligatorias son tx, candado, lector y fotos
    expect(
      importados.some((m) => /publicador-eventos|eventos-salida/.test(m)),
    ).toBe(false);
    expect(RegistrarEvaluacionesService.length).toBe(4);
  });
});
