import { join } from 'node:path';

import { DataSource, DataSourceOptions } from 'typeorm';

import { typeOrmTestConfig } from '../../../../test/typeorm-test.config';
import { TransactionContext } from '../../../shared/application/transaction-runner';
import { TypeOrmTransactionRunner } from '../../../shared/infrastructure/typeorm-transaction-runner';
import { ConsultarRiesgoService } from '../application/consultar-riesgo.service';
import { RegistrarEvaluacionesService } from '../application/registrar-evaluaciones.service';
import { HORA_MS, PARAMETROS_RIESGO } from '../domain/parametros-riesgo';
import { SenalesCita } from '../domain/senales-cita';
import { PgCandadoTarea } from '../infrastructure/persistence/pg-candado-tarea';
import { SqlLectorSenales } from '../infrastructure/persistence/sql-lector-senales';
import { TypeOrmEvaluacionesRiesgoRepository } from '../infrastructure/persistence/typeorm-evaluaciones-riesgo.repository';

/**
 * Los dos casos de uso del riesgo con TODOS los adaptadores reales, contra
 * PostgreSQL sobre el esquema de las migraciones (plan US-07.02, DdT,
 * "Integración"):
 *
 *  - `RegistrarEvaluacionesService.ejecutar` dos veces en paralelo desde dos
 *    "réplicas" (dos DataSource) → una sola foto por cita (el candado);
 *    repetir con el mismo nivel no escribe; un nivel distinto sí, con la
 *    versión de los parámetros y `evaluada_en` del reloj de la app.
 *  - `ConsultarRiesgoService.listar`: nivel y motivos de citas reales, solo
 *    del profesional pedido.
 *
 * ⚠️ REQUIERE PostgreSQL real (vars TEST_DB_*). Borra el esquema de la base
 * de test al empezar (`dropSchema`). Corre con `npm run test:integration`.
 */

const MIGRACIONES = join(__dirname, '../../../database/migrations/*.ts')
  // El patrón es un glob: en Windows, la barra invertida sería un escape.
  .replace(/\\/g, '/');

const MINUTO = 60_000;
const DIA = 24 * HORA_MS;
const AHORA = new Date('2026-12-02T12:00:30.000Z');
const masMs = (fecha: Date, ms: number): Date => new Date(fecha.getTime() + ms);

/** El lector real, con una pausa tras leer para que el otro tick choque con el candado. */
class LectorLento extends SqlLectorSenales {
  async proximas(
    ahora: Date,
    hasta: Date,
    limite: number,
    tx?: TransactionContext,
  ): Promise<SenalesCita[]> {
    const senales = await super.proximas(ahora, hasta, limite, tx);
    await new Promise((resolver) => setTimeout(resolver, 300));
    return senales;
  }
}

interface FilaFoto {
  citaId: string;
  nivel: string;
  puntos: number;
  motivos: string[];
  versionParametros: string;
  evaluadaEn: Date;
}

describe('Riesgo de la cita: casos de uso contra PostgreSQL (integration)', () => {
  let base: DataSource;
  let baseB: DataSource;
  let tenantId: string;
  let profesionalId: string;
  let otroProfesionalId: string;
  let atendidoId: string;

  const registro = (
    ds: DataSource,
    ahora: Date,
  ): RegistrarEvaluacionesService =>
    new RegistrarEvaluacionesService(
      new TypeOrmTransactionRunner(ds),
      new PgCandadoTarea(),
      new LectorLento(ds),
      new TypeOrmEvaluacionesRiesgoRepository(),
      { reloj: () => ahora },
    );

  const insertarCita = async (
    inicio: Date,
    estado = 'pendiente',
    usuarioId = profesionalId,
  ): Promise<string> => {
    const [{ id }] = await base.query<{ id: string }[]>(
      `INSERT INTO citas
         (inicio, duracion_min, tipo_consulta, estado, tenant_id, paciente_id, usuario_id, creado_en)
       VALUES ($1, 45, 'Control', $2, $3, $4, $5, $6)
       RETURNING id::text AS id`,
      [inicio, estado, tenantId, atendidoId, usuarioId, masMs(AHORA, -2 * DIA)],
    );
    return id;
  };

  const fotos = (): Promise<FilaFoto[]> =>
    base.query<FilaFoto[]>(
      `SELECT cita_id::text AS "citaId", nivel, puntos, motivos,
              version_parametros AS "versionParametros", evaluada_en AS "evaluadaEn"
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
      `INSERT INTO tenants (nombre, slug) VALUES ('Clínica', 'clinica-riesgo')
       RETURNING id::text AS id`,
    );
    [{ id: profesionalId }] = await base.query<{ id: string }[]>(
      `INSERT INTO usuarios (email, password_hash, nombre_completo, tenant_id)
       VALUES ('dra@riesgo.cl', 'x', 'Dra.', $1) RETURNING id::text AS id`,
      [tenantId],
    );
    [{ id: otroProfesionalId }] = await base.query<{ id: string }[]>(
      `INSERT INTO usuarios (email, password_hash, nombre_completo, tenant_id)
       VALUES ('otro@riesgo.cl', 'x', 'Dr.', $1) RETURNING id::text AS id`,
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

  describe('RegistrarEvaluacionesService', () => {
    it('dos ticks en paralelo → una sola foto por cita; mismo nivel no repite; nivel distinto sí', async () => {
      // Arrange — c1 a 2 h sin confirmar (medio), c2 a 2 días (bajo)
      const c1 = await insertarCita(masMs(AHORA, 2 * HORA_MS));
      const c2 = await insertarCita(masMs(AHORA, 2 * DIA));
      await insertarCita(masMs(AHORA, 8 * DIA)); // fuera de la ventana
      await insertarCita(masMs(AHORA, HORA_MS), 'cancelada'); // no vigente

      // Act — las dos réplicas a la vez
      const resultados = await Promise.all([
        registro(base, AHORA).ejecutar({ limite: 2000 }),
        registro(baseB, AHORA).ejecutar({ limite: 2000 }),
      ]);

      // Assert
      expect(resultados).toEqual(
        expect.arrayContaining([
          { ejecutada: false },
          { ejecutada: true, evaluadas: 2, fotos: 2, truncado: false },
        ]),
      );
      expect(await fotos()).toEqual(
        expect.arrayContaining([
          {
            citaId: c1,
            nivel: 'medio',
            puntos: 1,
            motivos: ['sin_confirmar'],
            versionParametros: PARAMETROS_RIESGO.version,
            evaluadaEn: AHORA,
          },
          {
            citaId: c2,
            nivel: 'bajo',
            puntos: 0,
            motivos: [],
            versionParametros: PARAMETROS_RIESGO.version,
            evaluadaEn: AHORA,
          },
        ]),
      );
      expect(await fotos()).toHaveLength(2);

      // Act — 15 min después, nada cambió: sin fotos
      const segundo = await registro(baseB, masMs(AHORA, 15 * MINUTO)).ejecutar(
        { limite: 2000 },
      );
      // Act — c1 se confirma: pasa a bajo, una foto más
      await base.query(`UPDATE citas SET estado = 'confirmada' WHERE id = $1`, [
        c1,
      ]);
      const tercero = await registro(base, masMs(AHORA, 30 * MINUTO)).ejecutar({
        limite: 2000,
      });

      // Assert
      expect(segundo).toEqual({
        ejecutada: true,
        evaluadas: 2,
        fotos: 0,
        truncado: false,
      });
      expect(tercero).toMatchObject({ ejecutada: true, fotos: 1 });
      const todas = await fotos();
      expect(todas).toHaveLength(3);
      expect(todas[2]).toMatchObject({
        citaId: c1,
        nivel: 'bajo',
        puntos: -4,
        motivos: ['confirmada'],
        evaluadaEn: masMs(AHORA, 30 * MINUTO),
      });
    });

    it('truncado cuando hay más citas que el límite', async () => {
      // Arrange
      await insertarCita(masMs(AHORA, HORA_MS));
      await insertarCita(masMs(AHORA, 2 * HORA_MS));

      // Act
      const resultado = await registro(base, AHORA).ejecutar({ limite: 1 });

      // Assert
      expect(resultado).toEqual({
        ejecutada: true,
        evaluadas: 1,
        fotos: 1,
        truncado: true,
      });
    });
  });

  describe('ConsultarRiesgoService', () => {
    it('las citas del profesional pedido, con nivel y motivos; ni las ya empezadas ni las de otro', async () => {
      // Arrange
      const pendiente = await insertarCita(masMs(AHORA, 2 * HORA_MS));
      const confirmada = await insertarCita(
        masMs(AHORA, 3 * HORA_MS),
        'confirmada',
      );
      await insertarCita(masMs(AHORA, -MINUTO)); // ya empezó
      await insertarCita(masMs(AHORA, HORA_MS), 'pendiente', otroProfesionalId);
      const servicio = new ConsultarRiesgoService(
        new SqlLectorSenales(base),
        true,
        { reloj: () => AHORA },
      );

      // Act
      const resultado = await servicio.listar(
        { tenantId, usuarioId: profesionalId },
        masMs(AHORA, -12 * HORA_MS),
        masMs(AHORA, DIA),
      );

      // Assert
      expect(resultado).toEqual({
        activo: true,
        evaluadoEn: AHORA,
        citas: [
          {
            citaId: pendiente,
            inicio: masMs(AHORA, 2 * HORA_MS),
            nivel: 'medio',
            motivos: ['sin_confirmar'],
            sugerencia: 'pedir_confirmacion',
          },
          {
            citaId: confirmada,
            inicio: masMs(AHORA, 3 * HORA_MS),
            nivel: 'bajo',
            motivos: ['confirmada'],
            sugerencia: null,
          },
        ],
      });
    });
  });
});
