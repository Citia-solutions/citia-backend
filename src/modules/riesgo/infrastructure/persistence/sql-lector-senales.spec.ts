import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { DataSource, EntityManager } from 'typeorm';

import { SqlLectorSenales } from './sql-lector-senales';

/**
 * Lector SQL SIN base de datos: parámetros, validación, mapeo y las reglas de
 * ADR-17 sobre el texto. Cada condición contra el esquema real la cubre
 * `lector-senales.integration.spec.ts`.
 */
describe('SqlLectorSenales', () => {
  const TENANT = '7e000000-0000-4000-8000-000000000001';
  const USUARIO = '05000000-0000-4000-8000-000000000001';
  const CITA = '0c170000-0000-4000-8000-000000000001';
  const AHORA = new Date('2026-12-02T12:00:00.000Z');
  const DESDE = new Date('2026-12-02T03:00:00.000Z');
  const HASTA = new Date('2026-12-04T03:00:00.000Z');
  const INICIO = new Date('2026-12-03T13:00:00.000Z');
  const RESERVA = new Date('2026-11-30T12:00:00.000Z');
  const ENTREGA = new Date('2026-12-02T13:05:00.000Z');

  let tx: { query: jest.Mock<Promise<unknown>, [string, unknown[]?]> };
  let base: { manager: typeof tx };
  let lector: SqlLectorSenales;

  const comoTx = () => tx as unknown as EntityManager;
  const sql = (i = 0): string =>
    tx.query.mock.calls[i][0].replace(/\s+/g, ' ').trim();
  const parametros = (i = 0): unknown[] =>
    tx.query.mock.calls[i][1] as unknown[];

  const fila = (extra: Record<string, unknown> = {}) => ({
    citaId: CITA,
    tenantId: TENANT,
    usuarioId: USUARIO,
    inicio: INICIO,
    estado: 'pendiente',
    reservadaEn: RESERVA,
    reagendamientosPaciente: 2,
    estadosRecordatorio: ['entregado', 'omitido'],
    motivosRecordatorio: [null, 'fusionado'],
    entregasRecordatorio: [ENTREGA, null],
    ultimaAperturaEn: null,
    ...extra,
  });

  beforeEach(() => {
    tx = {
      query: jest
        .fn<Promise<unknown>, [string, unknown[]?]>()
        .mockResolvedValue([]),
    };
    base = { manager: tx };
    lector = new SqlLectorSenales(base as unknown as DataSource);
  });

  describe('delProfesional', () => {
    it('debería filtrar por tenant, profesional, rango, futuro y vigentes, en orden', async () => {
      // Act
      await lector.delProfesional(TENANT, USUARIO, DESDE, HASTA, AHORA);

      // Assert
      expect(sql()).toContain(
        'WHERE c."tenant_id" = $1 AND c."usuario_id" = $2 AND c."inicio" >= $3 AND c."inicio" < $4 AND c."inicio" > $5 AND c."estado"::text = ANY($6::text[]) ORDER BY c."inicio", c."id"',
      );
      expect(parametros()).toEqual([
        TENANT,
        USUARIO,
        DESDE,
        HASTA,
        AHORA,
        ['pendiente', 'confirmada'],
      ]);
    });

    it('debería usar la conexión de siempre sin tx y la transacción si llega', async () => {
      // Arrange
      const otraTx = { query: jest.fn().mockResolvedValue([]) };

      // Act
      await lector.delProfesional(TENANT, USUARIO, DESDE, HASTA, AHORA);
      await lector.delProfesional(TENANT, USUARIO, DESDE, HASTA, AHORA, otraTx);

      // Assert
      expect(tx.query).toHaveBeenCalledTimes(1);
      expect(otraTx.query).toHaveBeenCalledTimes(1);
    });

    it('debería mapear la fila a SenalesCita, con los recordatorios en su orden', async () => {
      // Arrange
      tx.query.mockResolvedValueOnce([fila()]);

      // Act
      const [senales] = await lector.delProfesional(
        TENANT,
        USUARIO,
        DESDE,
        HASTA,
        AHORA,
      );

      // Assert
      expect(senales).toEqual({
        citaId: CITA,
        tenantId: TENANT,
        usuarioId: USUARIO,
        inicio: INICIO,
        estado: 'pendiente',
        reservadaEn: RESERVA,
        reagendamientosPedidosPorPaciente: 2,
        recordatoriosHoraVigente: [
          { estado: 'entregado', motivo: null, entregadoEn: ENTREGA },
          { estado: 'omitido', motivo: 'fusionado', entregadoEn: null },
        ],
        ultimaAperturaEn: null,
      });
    });

    it('debería traer recordatorios vacíos y 0 reagendamientos cuando no hay', async () => {
      // Arrange
      tx.query.mockResolvedValueOnce([
        fila({
          reagendamientosPaciente: null,
          estadosRecordatorio: null,
          motivosRecordatorio: null,
          entregasRecordatorio: null,
        }),
      ]);

      // Act
      const [senales] = await lector.delProfesional(
        TENANT,
        USUARIO,
        DESDE,
        HASTA,
        AHORA,
      );

      // Assert
      expect(senales.recordatoriosHoraVigente).toEqual([]);
      expect(senales.reagendamientosPedidosPorPaciente).toBe(0);
    });

    it.each([
      ['tenant', 'x', USUARIO],
      ['profesional', TENANT, ''],
    ])(
      'debería devolver [] sin consultar con un id de %s que no es UUID',
      async (_caso, tenantId, usuarioId) => {
        await expect(
          lector.delProfesional(tenantId, usuarioId, DESDE, HASTA, AHORA),
        ).resolves.toEqual([]);
        expect(tx.query).not.toHaveBeenCalled();
      },
    );

    it.each<[string, Date, Date, Date]>([
      ['desde inválida', new Date('x'), HASTA, AHORA],
      ['hasta inválida', DESDE, new Date('x'), AHORA],
      ['ahora inválido', DESDE, HASTA, new Date('x')],
      ['periodo vacío', DESDE, DESDE, AHORA],
      ['periodo invertido', HASTA, DESDE, AHORA],
    ])(
      'debería lanzar RangeError con %s',
      async (_caso, desde, hasta, ahora) => {
        await expect(
          lector.delProfesional(TENANT, USUARIO, desde, hasta, ahora),
        ).rejects.toThrow(RangeError);
        expect(tx.query).not.toHaveBeenCalled();
      },
    );
  });

  describe('proximas (barrido global)', () => {
    it('debería barrer todos los tenants: vigentes, ahora < inicio ≤ hasta, con LIMIT', async () => {
      // Act
      await lector.proximas(AHORA, HASTA, 2000, comoTx());

      // Assert
      expect(sql()).toContain(
        'WHERE c."estado"::text = ANY($1::text[]) AND c."inicio" > $2 AND c."inicio" <= $3 ORDER BY c."inicio", c."id" LIMIT $4',
      );
      expect(sql()).not.toMatch(/WHERE c\."tenant_id"/);
      expect(parametros()).toEqual([
        ['pendiente', 'confirmada'],
        AHORA,
        HASTA,
        2000,
      ]);
    });

    it.each([0, -1, 1.5, Number.NaN])(
      'debería rechazar el límite %p',
      async (limite) => {
        await expect(
          lector.proximas(AHORA, HASTA, limite, comoTx()),
        ).rejects.toThrow(RangeError);
        expect(tx.query).not.toHaveBeenCalled();
      },
    );

    it('debería rechazar ahora ≥ hasta', async () => {
      await expect(lector.proximas(HASTA, AHORA, 10, comoTx())).rejects.toThrow(
        RangeError,
      );
    });
  });

  describe('el SQL (ADR-17)', () => {
    const fuente = readFileSync(
      join(__dirname, 'sql-lector-senales.ts'),
      'utf8',
    );

    it('debería filtrar cada tabla unida por el tenant de la cita', async () => {
      // Act
      await lector.proximas(AHORA, HASTA, 1, comoTx());

      // Assert
      for (const alias of ['cc', 'rr', 'en']) {
        expect(sql()).toContain(`${alias}."tenant_id" = c."tenant_id"`);
      }
      expect(sql()).toContain('rr."inicio_cita" = c."inicio"');
    });

    it('debería nombrar solo las cuatro tablas de su inventario', () => {
      const tablas = [...fuente.matchAll(/\b(?:FROM|JOIN)\s+"([a-z_]+)"/g)].map(
        (m) => m[1],
      );
      expect([...new Set(tablas)].sort()).toEqual([
        'cambios_cita',
        'citas',
        'enlaces_cita',
        'recordatorios',
      ]);
    });

    it('no debería usar SELECT *, alias.*, escrituras ni bloqueos', () => {
      expect(fuente).not.toMatch(/SELECT\s+\*/i);
      expect(fuente).not.toMatch(/\b[a-z]+\.\*/);
      expect(fuente).not.toMatch(/\b(INSERT|UPDATE|DELETE)\b/);
      expect(fuente).not.toMatch(/FOR\s+(NO\s+KEY\s+)?(UPDATE|SHARE)/i);
    });

    it('no debería leer datos de la persona ni el tipo de consulta (ADR-14 decisión 7)', () => {
      for (const prohibida of [
        'pacientes',
        'paciente_id',
        'tipo_consulta',
        'nombre',
        'rut',
        'telefono',
        'correo',
        'fecha_nacimiento',
      ]) {
        expect(fuente).not.toMatch(new RegExp(`"${prohibida}"`));
      }
      expect(fuente).not.toMatch(/\bpacientes\b/);
    });
  });
});
