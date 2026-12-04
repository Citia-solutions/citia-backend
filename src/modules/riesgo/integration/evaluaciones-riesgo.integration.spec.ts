import { join } from 'node:path';

import { DataSource, DataSourceOptions, EntityManager } from 'typeorm';

import { typeOrmTestConfig } from '../../../../test/typeorm-test.config';
import { FotoRiesgo } from '../domain/evaluaciones-riesgo.repository';
import { NivelRiesgo } from '../domain/regla-riesgo';
import { PgCandadoTarea } from '../infrastructure/persistence/pg-candado-tarea';
import { SqlLectorSenales } from '../infrastructure/persistence/sql-lector-senales';
import { TypeOrmEvaluacionesRiesgoRepository } from '../infrastructure/persistence/typeorm-evaluaciones-riesgo.repository';

/**
 * La foto del riesgo contra PostgreSQL real, sobre el esquema de las
 * migraciones (plan US-07.02, Definición de Terminado, "Integración"):
 *
 *  - `insertar` escribe el lote entero (motivos en su orden, la versión y
 *    `evaluada_en` del reloj de la app) y no escribe nada si una foto es
 *    inválida, sin abortar la transacción;
 *  - `ultimosNiveles` devuelve el nivel de la ÚLTIMA foto de cada cita (por
 *    `evaluada_en`, no por orden de inserción) y omite las citas sin foto;
 *  - el candado `riesgo.evaluacion` excluye entre réplicas (dos DataSource,
 *    dos pools) sin esperar, y se suelta al terminar la transacción;
 *  - **dos ticks en paralelo** desde dos "réplicas", con los adaptadores
 *    reales (candado → `proximas` → `ultimosNiveles` → `insertar`): una sola
 *    foto por cita; repetir el tick con el mismo nivel no escribe nada y un
 *    nivel distinto sí. La evaluación aquí es un doble (el nivel lo fija la
 *    prueba): el servicio real (`RegistrarEvaluacionesService`) lo prueban
 *    sus propias specs.
 *
 * ⚠️ REQUIERE PostgreSQL real (vars TEST_DB_*). Borra el esquema de la base
 * de test al empezar (`dropSchema`). Corre con `npm run test:integration`.
 */

const MIGRACIONES = join(__dirname, '../../../database/migrations/*.ts')
  // El patrón es un glob: en Windows, la barra invertida sería un escape.
  .replace(/\\/g, '/');

const CLAVE = 'riesgo.evaluacion';
const VERSION = '2026-12-02';
const MINUTO = 60_000;
const HORA = 60 * MINUTO;
const DIA = 24 * HORA;
const AHORA = new Date('2026-12-02T12:00:30.000Z');

const masMs = (fecha: Date, ms: number): Date => new Date(fecha.getTime() + ms);

interface FilaFoto {
  tenantId: string;
  citaId: string;
  nivel: string;
  puntos: number;
  motivos: string[];
  versionParametros: string;
  evaluadaEn: Date;
}

describe('Fotos del riesgo (evaluaciones_riesgo) contra PostgreSQL (integration)', () => {
  let base: DataSource;
  // La "segunda réplica": su propio DataSource (otro pool de conexiones).
  let baseB: DataSource;
  const repo = new TypeOrmEvaluacionesRiesgoRepository();
  const candado = new PgCandadoTarea();
  let tenantId: string;
  let usuarioId: string;
  let atendidoId: string;

  const insertarCita = async (inicio: Date): Promise<string> => {
    const [{ id }] = await base.query<{ id: string }[]>(
      `INSERT INTO citas (inicio, duracion_min, tipo_consulta, tenant_id, paciente_id, usuario_id)
       VALUES ($1, 45, 'Control', $2, $3, $4) RETURNING id::text AS id`,
      [inicio, tenantId, atendidoId, usuarioId],
    );
    return id;
  };

  const foto = (
    citaId: string,
    extra: Partial<FotoRiesgo> = {},
  ): FotoRiesgo => ({
    tenantId,
    citaId,
    nivel: 'medio',
    puntos: 1,
    motivos: ['sin_confirmar'],
    versionParametros: VERSION,
    evaluadaEn: AHORA,
    ...extra,
  });

  const fotos = (): Promise<FilaFoto[]> =>
    base.query<FilaFoto[]>(
      `SELECT tenant_id::text AS "tenantId", cita_id::text AS "citaId", nivel,
              puntos, motivos, version_parametros AS "versionParametros",
              evaluada_en AS "evaluadaEn"
         FROM evaluaciones_riesgo
        ORDER BY evaluada_en, cita_id`,
    );

  beforeAll(async () => {
    base = new DataSource({
      ...(typeOrmTestConfig as DataSourceOptions),
      entities: [],
      migrations: [MIGRACIONES],
      synchronize: false,
      dropSchema: true,
    });
    await base.initialize();
    await base.runMigrations({ transaction: 'all' });
    baseB = new DataSource({
      ...(typeOrmTestConfig as DataSourceOptions),
      entities: [],
      migrations: [],
      synchronize: false,
      dropSchema: false,
    });
    await baseB.initialize();

    [{ id: tenantId }] = await base.query<{ id: string }[]>(
      `INSERT INTO tenants (nombre, slug) VALUES ('Clínica', 'clinica-fotos')
       RETURNING id::text AS id`,
    );
    [{ id: usuarioId }] = await base.query<{ id: string }[]>(
      `INSERT INTO usuarios (email, password_hash, nombre_completo, tenant_id)
       VALUES ('dra@fotos.cl', 'x', 'Dra.', $1) RETURNING id::text AS id`,
      [tenantId],
    );
    [{ id: atendidoId }] = await base.query<{ id: string }[]>(
      `INSERT INTO pacientes (nombre, telefono, tenant_id)
       VALUES ('P', '+56 9 0', $1) RETURNING id::text AS id`,
      [tenantId],
    );
  });

  afterAll(async () => {
    await baseB?.destroy();
    await base?.destroy();
  });

  beforeEach(async () => {
    await base.query('TRUNCATE evaluaciones_riesgo, citas CASCADE');
  });

  describe('insertar', () => {
    it('escribe el lote entero en una sentencia, con los motivos en su orden', async () => {
      // Arrange
      const c1 = await insertarCita(masMs(AHORA, DIA));
      const c2 = await insertarCita(masMs(AHORA, 2 * DIA));

      // Act
      await base.transaction((tx: EntityManager) =>
        repo.insertar(
          [
            foto(c1, {
              nivel: 'alto',
              puntos: 4,
              motivos: ['recordatorio_no_entregado', 'sin_confirmar'],
            }),
            foto(c2, { nivel: 'bajo', puntos: -4, motivos: ['confirmada'] }),
          ],
          tx,
        ),
      );

      // Assert
      const filas = await fotos();
      expect(filas).toHaveLength(2);
      expect(filas).toEqual(
        expect.arrayContaining([
          {
            tenantId,
            citaId: c1,
            nivel: 'alto',
            puntos: 4,
            motivos: ['recordatorio_no_entregado', 'sin_confirmar'],
            versionParametros: VERSION,
            evaluadaEn: AHORA,
          },
          {
            tenantId,
            citaId: c2,
            nivel: 'bajo',
            puntos: -4,
            motivos: ['confirmada'],
            versionParametros: VERSION,
            evaluadaEn: AHORA,
          },
        ]),
      );
    });

    it('acepta motivos vacíos', async () => {
      // Arrange
      const c1 = await insertarCita(masMs(AHORA, DIA));

      // Act
      await base.transaction((tx: EntityManager) =>
        repo.insertar(
          [foto(c1, { nivel: 'bajo', puntos: 0, motivos: [] })],
          tx,
        ),
      );

      // Assert
      expect((await fotos())[0].motivos).toEqual([]);
    });

    it('con una foto inválida no escribe ninguna y la transacción sigue sana', async () => {
      // Arrange
      const c1 = await insertarCita(masMs(AHORA, DIA));

      // Act
      const sigueSana = await base.transaction(async (tx: EntityManager) => {
        await expect(
          repo.insertar([foto(c1), foto(c1, { puntos: 21 })], tx),
        ).rejects.toThrow(RangeError);
        const [{ uno }] = await tx.query<{ uno: number }[]>('SELECT 1 AS uno');
        return uno === 1;
      });

      // Assert
      expect(sigueSana).toBe(true);
      expect(await fotos()).toEqual([]);
    });

    it('la FK rechaza una cita que no existe', async () => {
      await expect(
        base.transaction((tx: EntityManager) =>
          repo.insertar([foto('00000000-0000-4000-8000-000000000000')], tx),
        ),
      ).rejects.toMatchObject({ driverError: { code: '23503' } });
    });
  });

  describe('ultimosNiveles', () => {
    it('devuelve el nivel de la foto más reciente por evaluada_en, no por orden de inserción', async () => {
      // Arrange
      const c1 = await insertarCita(masMs(AHORA, DIA));
      const c2 = await insertarCita(masMs(AHORA, 2 * DIA));
      const sinFoto = await insertarCita(masMs(AHORA, 3 * DIA));
      await base.transaction(async (tx: EntityManager) => {
        // La más reciente de c1 se inserta PRIMERO
        await repo.insertar(
          [foto(c1, { nivel: 'medio', evaluadaEn: masMs(AHORA, 30 * MINUTO) })],
          tx,
        );
        await repo.insertar(
          [
            foto(c1, { nivel: 'bajo', puntos: 0, evaluadaEn: AHORA }),
            foto(c1, {
              nivel: 'alto',
              puntos: 4,
              evaluadaEn: masMs(AHORA, 15 * MINUTO),
            }),
            foto(c2, { nivel: 'bajo', puntos: -4, evaluadaEn: AHORA }),
          ],
          tx,
        );
      });

      // Act
      const niveles = await base.transaction((tx: EntityManager) =>
        repo.ultimosNiveles([c1, c2, sinFoto, 'no-es-uuid'], tx),
      );

      // Assert
      expect(Object.fromEntries(niveles)).toEqual({
        [c1]: 'medio',
        [c2]: 'bajo',
      });
    });
  });

  describe('candado riesgo.evaluacion', () => {
    it('excluye entre réplicas sin esperar, es reentrante y se suelta al terminar la transacción', async () => {
      // Arrange — la réplica A toma el candado y deja su transacción abierta
      const qrA = base.createQueryRunner();
      await qrA.connect();
      await qrA.startTransaction();
      try {
        // Act / Assert
        expect(await candado.tomar(CLAVE, qrA.manager)).toBe(true);
        expect(await candado.tomar(CLAVE, qrA.manager)).toBe(true);
        const inicio = Date.now();
        expect(
          await baseB.transaction((tx: EntityManager) =>
            candado.tomar(CLAVE, tx),
          ),
        ).toBe(false);
        expect(Date.now() - inicio).toBeLessThan(2_000);
        // Otra clave es otro candado
        expect(
          await baseB.transaction((tx: EntityManager) =>
            candado.tomar('otra.tarea', tx),
          ),
        ).toBe(true);
      } finally {
        await qrA.commitTransaction();
        await qrA.release();
      }

      // Al terminar la transacción de A, B lo toma
      expect(
        await baseB.transaction((tx: EntityManager) =>
          candado.tomar(CLAVE, tx),
        ),
      ).toBe(true);
    });
  });

  describe('dos ticks en paralelo (dos réplicas)', () => {
    /**
     * Un tick con los adaptadores reales y la forma de
     * `RegistrarEvaluacionesService.ejecutar`; el nivel lo fija la prueba.
     * Retiene el candado un momento para que el otro tick llegue mientras.
     */
    const tick = (
      ds: DataSource,
      nivel: NivelRiesgo,
      ahora: Date,
    ): Promise<{ ejecutada: boolean; fotos: number }> =>
      ds.transaction(async (tx: EntityManager) => {
        if (!(await candado.tomar(CLAVE, tx))) {
          return { ejecutada: false, fotos: 0 };
        }
        const lector = new SqlLectorSenales(ds);
        const senales = await lector.proximas(
          ahora,
          masMs(ahora, 7 * DIA),
          2000,
          tx,
        );
        const anteriores = await repo.ultimosNiveles(
          senales.map((s) => s.citaId),
          tx,
        );
        const nuevas = senales
          .filter((s) => anteriores.get(s.citaId) !== nivel)
          .map((s) =>
            foto(s.citaId, { tenantId: s.tenantId, nivel, evaluadaEn: ahora }),
          );
        await new Promise((resolver) => setTimeout(resolver, 300));
        await repo.insertar(nuevas, tx);
        return { ejecutada: true, fotos: nuevas.length };
      });

    it('una sola foto por cita; el mismo nivel no repite; un nivel distinto sí', async () => {
      // Arrange
      const c1 = await insertarCita(masMs(AHORA, HORA));
      const c2 = await insertarCita(masMs(AHORA, 2 * DIA));
      await insertarCita(masMs(AHORA, 8 * DIA)); // fuera de la ventana

      // Act — las dos réplicas a la vez
      const resultados = await Promise.all([
        tick(base, 'medio', AHORA),
        tick(baseB, 'medio', AHORA),
      ]);

      // Assert
      expect(resultados.filter((r) => r.ejecutada)).toEqual([
        { ejecutada: true, fotos: 2 },
      ]);
      expect(resultados.filter((r) => !r.ejecutada)).toHaveLength(1);
      expect((await fotos()).map((f) => f.citaId).sort()).toEqual(
        [c1, c2].sort(),
      );

      // Act — el siguiente tick, mismo nivel: nada
      const segundo = await tick(baseB, 'medio', masMs(AHORA, 15 * MINUTO));
      // Act — otro tick, nivel distinto: una foto más por cita
      const tercero = await tick(base, 'alto', masMs(AHORA, 30 * MINUTO));

      // Assert
      expect(segundo).toEqual({ ejecutada: true, fotos: 0 });
      expect(tercero).toEqual({ ejecutada: true, fotos: 2 });
      expect(await fotos()).toHaveLength(4);
      const niveles = await base.transaction((tx: EntityManager) =>
        repo.ultimosNiveles([c1, c2], tx),
      );
      expect([...niveles.values()]).toEqual(['alto', 'alto']);
    });
  });
});
