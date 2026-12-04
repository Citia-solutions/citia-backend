import { DataSource, EntityManager } from 'typeorm';

import { EstadoCita } from '../../domain/cita.entity';
import { SqlLectorHistorialPaciente } from './sql-lector-historial-paciente';

/**
 * Adaptador de la ficha del paciente SIN base de datos: `query` es un doble y
 * se comprueban los parámetros, las validaciones y el mapeo. Los conteos con
 * datos reales están en `integration/ficha-paciente.integration.spec.ts`.
 */
describe('SqlLectorHistorialPaciente', () => {
  const PACIENTE = 'aa000000-0000-4000-8000-000000000001';
  const TENANT = '7e000000-0000-4000-8000-000000000001';
  const AHORA = new Date('2026-12-02T15:00:00.000Z');
  const DESDE = new Date('2025-12-02T15:00:00.000Z');

  let manager: { query: jest.Mock<Promise<unknown>, [string, unknown[]?]> };
  let adaptador: SqlLectorHistorialPaciente;

  const normalizar = (texto: string): string =>
    texto.replace(/\s+/g, ' ').trim();
  const sqlDe = (mock: jest.Mock, i = 0): string =>
    normalizar((mock.mock.calls[i] as [string])[0]);
  const parametrosDe = (mock: jest.Mock, i = 0): unknown[] =>
    (mock.mock.calls[i] as [string, unknown[]])[1];

  beforeEach(() => {
    manager = {
      query: jest
        .fn<Promise<unknown>, [string, unknown[]?]>()
        .mockResolvedValue([]),
    };
    adaptador = new SqlLectorHistorialPaciente({
      manager,
    } as unknown as DataSource);
  });

  describe('contadores', () => {
    it('debería contar en UNA consulta, con paciente, tenant, desde y ahora como parámetros', async () => {
      // Arrange
      manager.query.mockResolvedValue([
        { cambiosPedidosPorPaciente: 2, noConfirmoNiLlego: 1 },
      ]);

      // Act
      const contadores = await adaptador.contadores(
        PACIENTE,
        TENANT,
        DESDE,
        AHORA,
      );

      // Assert
      expect(contadores).toEqual({
        cambiosPedidosPorPaciente: 2,
        noConfirmoNiLlego: 1,
      });
      expect(manager.query).toHaveBeenCalledTimes(1);
      expect(parametrosDe(manager.query)).toEqual([
        PACIENTE,
        TENANT,
        DESDE,
        AHORA,
      ]);
    });

    it('debería comparar los enums con literales sin cast al tipo por nombre, y filtrar el tenant en la bitácora', async () => {
      // Act
      await adaptador.contadores(PACIENTE, TENANT, DESDE, AHORA);

      // Assert
      const sql = sqlDe(manager.query);
      expect(sql).toContain(`k."tipo" = 'reagendada'`);
      expect(sql).toContain(`k."pedido_por" = 'paciente'`);
      expect(sql).toContain(`k."ocurrido_en" >= $3`);
      expect(sql).toContain(`k."tenant_id" = $2`);
      expect(sql).toContain(`c."estado" = 'ghosting'`);
      expect(sql).toContain(`c."inicio" >= $3 AND c."inicio" <= $4`);
      expect(sql).not.toMatch(/::"?enum_/);
      // Solo tablas propias de `cita` (F2).
      const tablas = [...sql.matchAll(/(?:FROM|JOIN) "([a-z_]+)"/g)].map(
        (m) => m[1],
      );
      expect(new Set(tablas)).toEqual(new Set(['cambios_cita', 'citas']));
    });

    it('debería devolver ceros si la consulta no trae fila', async () => {
      expect(
        await adaptador.contadores(PACIENTE, TENANT, DESDE, AHORA),
      ).toEqual({ cambiosPedidosPorPaciente: 0, noConfirmoNiLlego: 0 });
    });

    it('debería lanzar RangeError con una fecha inválida, sin consultar', async () => {
      await expect(
        adaptador.contadores(PACIENTE, TENANT, new Date('x'), AHORA),
      ).rejects.toThrow(RangeError);
      await expect(
        adaptador.contadores(PACIENTE, TENANT, DESDE, new Date(Number.NaN)),
      ).rejects.toThrow(RangeError);
      expect(manager.query).not.toHaveBeenCalled();
    });

    it('debería usar el EntityManager del tx cuando lo recibe', async () => {
      // Arrange
      const tx = {
        query: jest.fn().mockResolvedValue([]),
      } as unknown as EntityManager;

      // Act
      await adaptador.contadores(PACIENTE, TENANT, DESDE, AHORA, tx);

      // Assert
      expect((tx as unknown as { query: jest.Mock }).query).toHaveBeenCalled();
      expect(manager.query).not.toHaveBeenCalled();
    });
  });

  describe('citas', () => {
    const filaCita = {
      id: 'c1000000-0000-4000-8000-000000000001',
      inicio: new Date('2026-11-30T13:00:00.000Z'),
      duracionMin: 45,
      tipoConsulta: 'Control',
      estado: EstadoCita.ASISTIO,
    };

    it('debería contar el total y pedir la página con LIMIT y OFFSET, inicio DESC e id DESC', async () => {
      // Arrange
      manager.query
        .mockResolvedValueOnce([{ total: 25 }])
        .mockResolvedValueOnce([filaCita]);

      // Act
      const pagina = await adaptador.citas(PACIENTE, TENANT, {
        offset: 20,
        limite: 20,
      });

      // Assert
      expect(pagina).toEqual({ items: [filaCita], total: 25 });
      expect(parametrosDe(manager.query, 0)).toEqual([PACIENTE, TENANT]);
      expect(sqlDe(manager.query, 1)).toContain(
        'ORDER BY "inicio" DESC, "id" DESC LIMIT $3 OFFSET $4',
      );
      expect(parametrosDe(manager.query, 1)).toEqual([
        PACIENTE,
        TENANT,
        20,
        20,
      ]);
    });

    it('fuera de rango: no pide la página y devuelve items vacío con el total', async () => {
      // Arrange
      manager.query.mockResolvedValueOnce([{ total: 3 }]);

      // Act
      const pagina = await adaptador.citas(PACIENTE, TENANT, {
        offset: 20,
        limite: 20,
      });

      // Assert
      expect(pagina).toEqual({ items: [], total: 3 });
      expect(manager.query).toHaveBeenCalledTimes(1);
    });

    it('debería lanzar RangeError con offset o límite inválidos, sin consultar', async () => {
      for (const paginacion of [
        { offset: -1, limite: 20 },
        { offset: 1.5, limite: 20 },
        { offset: 0, limite: 0 },
        { offset: 0, limite: Number.NaN },
      ]) {
        await expect(
          adaptador.citas(PACIENTE, TENANT, paginacion),
        ).rejects.toThrow(RangeError);
      }
      expect(manager.query).not.toHaveBeenCalled();
    });
  });
});
