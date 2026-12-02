import { EntityManager } from 'typeorm';

import { FotoRiesgo } from '../../domain/evaluaciones-riesgo.repository';
import {
  FILAS_POR_INSERT,
  TypeOrmEvaluacionesRiesgoRepository,
} from './typeorm-evaluaciones-riesgo.repository';

/**
 * Adaptador SIN base de datos: SQL, parámetros, validación y mapeo. El SQL
 * real lo cubre `evaluaciones-riesgo.integration.spec.ts`.
 */
describe('TypeOrmEvaluacionesRiesgoRepository', () => {
  const TENANT = '7e000000-0000-4000-8000-000000000001';
  const CITA_1 = '0c170000-0000-4000-8000-000000000001';
  const CITA_2 = '0c170000-0000-4000-8000-000000000002';
  const AHORA = new Date('2026-12-02T12:00:30.000Z');

  let tx: { query: jest.Mock<Promise<unknown>, [string, unknown[]?]> };
  let repo: TypeOrmEvaluacionesRiesgoRepository;

  const comoTx = () => tx as unknown as EntityManager;
  const sql = (i = 0): string =>
    tx.query.mock.calls[i][0].replace(/\s+/g, ' ').trim();
  const parametros = (i = 0): unknown[] =>
    tx.query.mock.calls[i][1] as unknown[];

  const foto = (extra: Partial<FotoRiesgo> = {}): FotoRiesgo => ({
    tenantId: TENANT,
    citaId: CITA_1,
    nivel: 'medio',
    puntos: 2,
    motivos: ['enlace_sin_abrir', 'sin_confirmar'],
    versionParametros: '2026-12-02',
    evaluadaEn: AHORA,
    ...extra,
  });

  beforeEach(() => {
    tx = {
      query: jest
        .fn<Promise<unknown>, [string, unknown[]?]>()
        .mockResolvedValue([]),
    };
    repo = new TypeOrmEvaluacionesRiesgoRepository();
  });

  it('no debería exponer métodos de UPDATE ni DELETE (solo inserción)', () => {
    // Arrange
    const metodos = Object.getOwnPropertyNames(
      TypeOrmEvaluacionesRiesgoRepository.prototype,
    ).filter((m) => m !== 'constructor');

    // Assert
    expect(metodos.sort()).toEqual(['insertar', 'ultimosNiveles']);
  });

  describe('sin transacción', () => {
    it.each<[string, () => Promise<unknown>]>([
      ['ultimosNiveles', () => repo.ultimosNiveles([CITA_1], undefined)],
      ['insertar', () => repo.insertar([foto()], undefined)],
    ])('%s debería lanzar sin consultar', async (operacion, llamar) => {
      await expect(llamar()).rejects.toThrow(
        `EvaluacionesRiesgoRepository.${operacion} requiere una transacción`,
      );
      expect(tx.query).not.toHaveBeenCalled();
    });
  });

  describe('ultimosNiveles', () => {
    it('debería devolver un mapa vacío sin consultar con la lista vacía o sin UUID válidos', async () => {
      // Act
      const vacio = await repo.ultimosNiveles([], comoTx());
      const invalidos = await repo.ultimosNiveles(['x', ''], comoTx());

      // Assert
      expect(vacio.size).toBe(0);
      expect(invalidos.size).toBe(0);
      expect(tx.query).not.toHaveBeenCalled();
    });

    it('debería pedir la última foto de cada cita con DISTINCT ON, sin repetir ids', async () => {
      // Arrange
      tx.query.mockResolvedValueOnce([
        { citaId: CITA_1, nivel: 'alto' },
        { citaId: CITA_2, nivel: 'bajo' },
      ]);

      // Act
      const niveles = await repo.ultimosNiveles(
        [CITA_1, CITA_2, CITA_1, 'no-uuid'],
        comoTx(),
      );

      // Assert
      expect(sql()).toContain('SELECT DISTINCT ON (e."cita_id")');
      expect(sql()).toContain('FROM "evaluaciones_riesgo" AS e');
      expect(sql()).toContain('WHERE e."cita_id" = ANY($1::uuid[])');
      expect(sql()).toContain('ORDER BY e."cita_id", e."evaluada_en" DESC');
      expect(parametros()).toEqual([[CITA_1, CITA_2]]);
      expect([...niveles.entries()]).toEqual([
        [CITA_1, 'alto'],
        [CITA_2, 'bajo'],
      ]);
    });

    it('debería ignorar un nivel fuera del vocabulario', async () => {
      // Arrange
      tx.query.mockResolvedValueOnce([{ citaId: CITA_1, nivel: 'critico' }]);

      // Act
      const niveles = await repo.ultimosNiveles([CITA_1], comoTx());

      // Assert
      expect(niveles.size).toBe(0);
    });
  });

  describe('insertar', () => {
    it('no debería escribir nada con la lista vacía', async () => {
      await repo.insertar([], comoTx());
      expect(tx.query).not.toHaveBeenCalled();
    });

    it('debería insertar todas las fotos en UN INSERT con sus columnas', async () => {
      // Arrange
      const fotos = [
        foto(),
        foto({ citaId: CITA_2, nivel: 'bajo', puntos: -4, motivos: [] }),
      ];

      // Act
      await repo.insertar(fotos, comoTx());

      // Assert
      expect(tx.query).toHaveBeenCalledTimes(1);
      expect(sql()).toBe(
        'INSERT INTO "evaluaciones_riesgo" ("tenant_id", "cita_id", "nivel", "puntos", "motivos", "version_parametros", "evaluada_en") ' +
          'VALUES ($1, $2, $3, $4, $5::text[], $6, $7), ($8, $9, $10, $11, $12::text[], $13, $14)',
      );
      expect(parametros()).toEqual([
        TENANT,
        CITA_1,
        'medio',
        2,
        ['enlace_sin_abrir', 'sin_confirmar'],
        '2026-12-02',
        AHORA,
        TENANT,
        CITA_2,
        'bajo',
        -4,
        [],
        '2026-12-02',
        AHORA,
      ]);
    });

    it(`debería partir en lotes de ${FILAS_POR_INSERT} filas`, async () => {
      // Arrange
      const fotos = Array.from({ length: FILAS_POR_INSERT + 1 }, () => foto());

      // Act
      await repo.insertar(fotos, comoTx());

      // Assert
      expect(tx.query).toHaveBeenCalledTimes(2);
      expect(parametros(0)).toHaveLength(FILAS_POR_INSERT * 7);
      expect(parametros(1)).toHaveLength(7);
    });

    it.each<[string, Partial<FotoRiesgo>]>([
      ['tenantId no UUID', { tenantId: 'x' }],
      ['citaId no UUID', { citaId: 'x' }],
      ['nivel desconocido', { nivel: 'critico' as FotoRiesgo['nivel'] }],
      ['puntos no enteros', { puntos: 1.5 }],
      ['puntos sobre 20', { puntos: 21 }],
      ['puntos bajo −20', { puntos: -21 }],
      [
        'motivo desconocido',
        { motivos: ['tarde' as FotoRiesgo['motivos'][number]] },
      ],
      ['versión vacía', { versionParametros: '  ' }],
      ['versión de 21 caracteres', { versionParametros: 'v'.repeat(21) }],
      ['fecha inválida', { evaluadaEn: new Date('x') }],
    ])(
      'debería rechazar el lote entero, sin escribir, con %s',
      async (_caso, extra) => {
        // Act / Assert
        await expect(
          repo.insertar([foto(), foto(extra)], comoTx()),
        ).rejects.toThrow(RangeError);
        expect(tx.query).not.toHaveBeenCalled();
      },
    );

    it('debería aceptar los bordes del CHECK de puntos (−20 y 20)', async () => {
      await repo.insertar(
        [foto({ puntos: -20 }), foto({ puntos: 20 })],
        comoTx(),
      );
      expect(tx.query).toHaveBeenCalledTimes(1);
    });
  });
});
