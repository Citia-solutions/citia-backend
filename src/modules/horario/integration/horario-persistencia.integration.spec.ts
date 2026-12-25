import { join } from 'node:path';

import { DataSource, DataSourceOptions, EntityManager } from 'typeorm';

import { typeOrmTestConfig } from '../../../../test/typeorm-test.config';
import { TypeOrmTransactionRunner } from '../../../shared/infrastructure/typeorm-transaction-runner';
import { HorarioAtencionService } from '../application/horario-atencion.service';
import { SemanaHabitual } from '../domain/horario-atencion';
import { HorarioDeFecha } from '../domain/horario-atencion.repository';
import { SqlLectorCitasVigentes } from '../infrastructure/persistence/sql-lector-citas-vigentes';
import { TypeOrmHorarioAtencionRepository } from '../infrastructure/persistence/typeorm-horario-atencion.repository';

/**
 * Persistencia del horario de atención contra PostgreSQL real, sobre el esquema
 * de las migraciones (ADR-18).
 *
 * ⚠️ REQUIERE PostgreSQL real (vars TEST_DB_*). Borra el esquema de la base
 * de test al empezar (`dropSchema`). Corre con `npm run test:integration`.
 */

const MIGRACIONES = join(__dirname, '../../../database/migrations/*.ts')
  // El patrón es un glob: en Windows, la barra invertida sería un escape.
  .replace(/\\/g, '/');

const MANANA = [{ desde: '09:00', hasta: '13:00' }];
const DOS_TRAMOS = [
  { desde: '09:00', hasta: '13:00' },
  { desde: '15:00', hasta: '19:00' },
];
const SEMANA: SemanaHabitual = [
  DOS_TRAMOS,
  MANANA,
  MANANA,
  MANANA,
  MANANA,
  [],
  [],
];

/** Lunes a domingo. */
const RANGO = { desde: '2026-12-21', hasta: '2026-12-27' };
const SIN_TOPE = { desde: '2026-01-01', hasta: null };

describe('Horario de atención contra PostgreSQL (integration)', () => {
  let base: DataSource;
  let repo: TypeOrmHorarioAtencionRepository;
  let lector: SqlLectorCitasVigentes;
  let tenantA: string;
  let tenantB: string;
  let ana: string; // organización A
  let beto: string; // organización A
  let carla: string; // organización B

  const insertarTenant = async (slug: string): Promise<string> => {
    const [{ id }] = await base.query<{ id: string }[]>(
      `INSERT INTO tenants (nombre, slug) VALUES ($1, $1) RETURNING id::text AS id`,
      [slug],
    );
    return id;
  };

  const insertarUsuario = async (
    tenantId: string,
    email: string,
  ): Promise<string> => {
    const [{ id }] = await base.query<{ id: string }[]>(
      `INSERT INTO usuarios (email, password_hash, nombre_completo, tenant_id)
       VALUES ($1, 'x', 'Profesional', $2) RETURNING id::text AS id`,
      [email, tenantId],
    );
    return id;
  };

  const guardarHabitual = (
    tenantId: string,
    usuarioId: string,
    semana: SemanaHabitual,
  ): Promise<void> =>
    base.transaction((tx: EntityManager) =>
      repo.guardarHabitual(tenantId, usuarioId, semana, tx),
    );

  const reemplazar = (
    tenantId: string,
    usuarioId: string,
    dias: HorarioDeFecha[],
    rango = RANGO,
  ): Promise<void> =>
    base.transaction((tx: EntityManager) =>
      repo.reemplazarFechas(tenantId, usuarioId, rango, dias, tx),
    );

  const fechasDe = async (
    tenantId: string,
    usuarioId: string,
  ): Promise<Record<string, unknown>> =>
    Object.fromEntries(
      (await repo.obtener(tenantId, usuarioId, SIN_TOPE)).porFecha,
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
    repo = new TypeOrmHorarioAtencionRepository(base);
    lector = new SqlLectorCitasVigentes(base);

    tenantA = await insertarTenant('horario-a');
    tenantB = await insertarTenant('horario-b');
    ana = await insertarUsuario(tenantA, 'ana@horario.cl');
    beto = await insertarUsuario(tenantA, 'beto@horario.cl');
    carla = await insertarUsuario(tenantB, 'carla@horario.cl');
  });

  afterAll(async () => {
    await base?.destroy();
  });

  beforeEach(async () => {
    await base.query(
      'TRUNCATE horarios_atencion, horarios_atencion_fechas, citas CASCADE',
    );
  });

  describe('habitual', () => {
    it('sin filas = sin configurar', async () => {
      const horario = await repo.obtener(tenantA, ana, SIN_TOPE);

      expect(horario.habitual).toBeNull();
      expect(horario.porFecha.size).toBe(0);
      expect(horario.dia('2026-12-21').origen).toBe('predeterminado');
      expect(await repo.obtenerDeOrganizacion(tenantA, SIN_TOPE)).toEqual([]);
    });

    it('guarda y reemplaza sobre la misma fila, conservando creado_en', async () => {
      // Arrange
      await guardarHabitual(tenantA, ana, SEMANA);
      await base.query(
        `UPDATE horarios_atencion
            SET creado_en = '2026-01-01T00:00:00Z', actualizado_en = '2026-01-01T00:00:00Z'`,
      );
      const nueva: SemanaHabitual = [[], ...SEMANA.slice(1)];

      // Act
      await guardarHabitual(tenantA, ana, nueva);

      // Assert
      expect((await repo.obtener(tenantA, ana, SIN_TOPE)).habitual).toEqual(
        nueva,
      );
      const filas = await base.query<{ creado: Date; actualizado: Date }[]>(
        `SELECT creado_en AS creado, actualizado_en AS actualizado FROM horarios_atencion`,
      );
      expect(filas).toHaveLength(1);
      expect(filas[0].creado).toEqual(new Date('2026-01-01T00:00:00Z'));
      expect(filas[0].actualizado.getTime()).toBeGreaterThan(
        filas[0].creado.getTime(),
      );
    });

    it('dos guardados simultáneos dejan una fila', async () => {
      await Promise.all([
        guardarHabitual(tenantA, ana, SEMANA),
        guardarHabitual(tenantA, ana, SEMANA),
      ]);

      const [{ n }] = await base.query<{ n: number }[]>(
        'SELECT count(*)::int AS n FROM horarios_atencion',
      );
      expect(n).toBe(1);
    });

    it.each([['[]'], ['{}'], ['7'], ['null']])(
      'el CHECK rechaza una semana %s',
      async (semana) => {
        await expect(
          base.query(
            `INSERT INTO horarios_atencion (tenant_id, usuario_id, semana)
             VALUES ($1, $2, $3::jsonb)`,
            [tenantA, ana, semana],
          ),
        ).rejects.toMatchObject({ driverError: { code: '23514' } });
      },
    );
  });

  describe('fechas', () => {
    it('reemplaza una semana sin tocar las vecinas', async () => {
      // Arrange — los bordes pegados al rango, y dos días dentro
      await reemplazar(
        tenantA,
        ana,
        ['2026-12-20', '2026-12-21', '2026-12-27', '2026-12-28'].map(
          (fecha) => ({ fecha, tramos: MANANA }),
        ),
        { desde: '2026-12-14', hasta: '2027-01-03' },
      );

      // Act — el 21 cambia, el 27 no viene, el 23 es nuevo
      await reemplazar(tenantA, ana, [
        { fecha: '2026-12-21', tramos: DOS_TRAMOS },
        { fecha: '2026-12-23', tramos: MANANA },
      ]);

      // Assert
      expect(await fechasDe(tenantA, ana)).toEqual({
        '2026-12-20': MANANA,
        '2026-12-21': DOS_TRAMOS,
        '2026-12-23': MANANA,
        '2026-12-28': MANANA,
      });
    });

    it('sin días devuelve la semana al habitual', async () => {
      await reemplazar(tenantA, ana, [{ fecha: '2026-12-22', tramos: [] }]);

      await reemplazar(tenantA, ana, []);

      expect(await fechasDe(tenantA, ana)).toEqual({});
    });

    it('un día cerrado (sin tramos) es distinto de no tener fila', async () => {
      await guardarHabitual(tenantA, ana, SEMANA);
      await reemplazar(tenantA, ana, [{ fecha: '2026-12-22', tramos: [] }]);

      const horario = await repo.obtener(tenantA, ana, RANGO);

      expect(horario.dia('2026-12-22')).toEqual({
        tramos: [],
        origen: 'fecha',
      });
      expect(horario.dia('2026-12-23')).toEqual({
        tramos: MANANA,
        origen: 'habitual',
      });
    });

    it('el rango de lectura es inclusivo en los dos extremos', async () => {
      await reemplazar(
        tenantA,
        ana,
        ['2026-12-20', '2026-12-21', '2026-12-27', '2026-12-28'].map(
          (fecha) => ({ fecha, tramos: MANANA }),
        ),
        { desde: '2026-12-14', hasta: '2027-01-03' },
      );

      const horario = await repo.obtener(tenantA, ana, RANGO);

      expect([...horario.porFecha.keys()]).toEqual([
        '2026-12-21',
        '2026-12-27',
      ]);
    });

    it('dos guardados simultáneos de la misma semana no fallan ni se mezclan', async () => {
      // Arrange — el primero toma el candado y no confirma todavía
      const lunes = [{ fecha: '2026-12-21', tramos: MANANA }];
      const martes = [{ fecha: '2026-12-22', tramos: MANANA }];
      const qr = base.createQueryRunner();
      await qr.connect();
      await qr.startTransaction();
      let segundo: Promise<void> | undefined;
      try {
        await repo.reemplazarFechas(tenantA, ana, RANGO, lunes, qr.manager);

        // Act — el segundo espera al primero; otro profesional no espera
        let termino = false;
        segundo = reemplazar(tenantA, ana, martes).then(() => {
          termino = true;
        });
        await reemplazar(tenantA, beto, lunes);
        await new Promise((resolver) => setTimeout(resolver, 200));
        expect(termino).toBe(false);
      } finally {
        await qr.commitTransaction();
        await qr.release();
        await segundo;
      }

      // Assert — queda entero el último, sin el lunes del primero
      expect(await fechasDe(tenantA, ana)).toEqual({ '2026-12-22': MANANA });
    });

    it('copiar una semana reemplaza las siguientes y nada más allá de la fecha', async () => {
      // Arrange — la semana del 21: lunes distinto y jueves cerrado. Después:
      // un martes distinto que se reemplaza, y el 11 de enero, que no se toca.
      const servicio = new HorarioAtencionService(
        new TypeOrmTransactionRunner(base),
        repo,
        lector,
        'America/Santiago',
        () => new Date('2026-12-21T12:00:00Z'),
      );
      await guardarHabitual(tenantA, ana, SEMANA);
      await reemplazar(
        tenantA,
        ana,
        [
          { fecha: '2026-12-21', tramos: DOS_TRAMOS },
          { fecha: '2026-12-24', tramos: [] },
          { fecha: '2026-12-29', tramos: DOS_TRAMOS },
          { fecha: '2027-01-11', tramos: MANANA },
        ],
        { desde: '2026-12-21', hasta: '2027-01-17' },
      );

      // Act — hasta el miércoles 6 de enero
      await servicio.copiarSemana(
        { tenantId: tenantA, usuarioId: ana },
        '2026-12-21',
        '2027-01-06',
      );

      // Assert — el jueves 7 queda fuera de la copia
      expect(await fechasDe(tenantA, ana)).toEqual({
        '2026-12-21': DOS_TRAMOS,
        '2026-12-24': [],
        '2026-12-28': DOS_TRAMOS,
        '2026-12-31': [],
        '2027-01-04': DOS_TRAMOS,
        '2027-01-11': MANANA,
      });
    });

    it('si la transacción se deshace, no cambia nada', async () => {
      await reemplazar(tenantA, ana, [{ fecha: '2026-12-22', tramos: MANANA }]);

      await expect(
        base.transaction(async (tx: EntityManager) => {
          await repo.reemplazarFechas(tenantA, ana, RANGO, [], tx);
          throw new Error('deshacer');
        }),
      ).rejects.toThrow('deshacer');

      expect(await fechasDe(tenantA, ana)).toEqual({ '2026-12-22': MANANA });
    });
  });

  describe('organización', () => {
    it('no lee ni toca lo de otra organización ni lo de otro profesional', async () => {
      // Arrange
      const dia = [{ fecha: '2026-12-22', tramos: MANANA }];
      await guardarHabitual(tenantB, carla, SEMANA);
      await reemplazar(tenantB, carla, dia);
      await reemplazar(tenantA, beto, dia);

      // Act — Ana vacía su semana; y A pregunta por la profesional de B
      await reemplazar(tenantA, ana, []);
      const cruzado = await repo.obtener(tenantA, carla, SIN_TOPE);

      // Assert
      expect(cruzado.habitual).toBeNull();
      expect(cruzado.porFecha.size).toBe(0);
      expect(await fechasDe(tenantB, carla)).toEqual({ '2026-12-22': MANANA });
      expect(await fechasDe(tenantA, beto)).toEqual({ '2026-12-22': MANANA });
      expect(await repo.obtenerDeOrganizacion(tenantA, SIN_TOPE)).toHaveLength(
        1,
      );
    });

    it('obtenerDeOrganizacion: solo habitual, solo fechas y ambos', async () => {
      // Arrange
      const dario = await insertarUsuario(tenantA, 'dario@horario.cl');
      await insertarUsuario(tenantA, 'sin-configurar@horario.cl');
      await guardarHabitual(tenantA, ana, SEMANA);
      await reemplazar(tenantA, beto, [{ fecha: '2026-12-22', tramos: [] }]);
      await guardarHabitual(tenantA, dario, SEMANA);
      await reemplazar(tenantA, dario, [
        { fecha: '2026-12-23', tramos: DOS_TRAMOS },
      ]);

      // Act
      const horarios = await repo.obtenerDeOrganizacion(tenantA, RANGO);
      const otraSemana = await repo.obtenerDeOrganizacion(tenantA, {
        desde: '2026-12-28',
        hasta: null,
      });

      // Assert
      const plano = horarios.map((h) => ({
        habitual: h.habitual,
        fechas: Object.fromEntries(h.porFecha),
      }));
      expect(plano).toHaveLength(3);
      expect(plano).toEqual(
        expect.arrayContaining([
          { habitual: SEMANA, fechas: {} },
          { habitual: null, fechas: { '2026-12-22': [] } },
          { habitual: SEMANA, fechas: { '2026-12-23': DOS_TRAMOS } },
        ]),
      );
      // Fuera del rango de sus fechas, quien solo tiene fechas no aparece.
      expect(otraSemana).toHaveLength(2);
      expect(otraSemana.every((h) => h.porFecha.size === 0)).toBe(true);
    });
  });

  describe('SqlLectorCitasVigentes', () => {
    const DESDE = new Date('2026-12-21T03:00:00.000Z');
    const HASTA = new Date('2026-12-28T03:00:00.000Z');
    const DENTRO = new Date('2026-12-22T12:00:00.000Z');

    const insertarCita = async (
      inicio: Date,
      extra: {
        estado?: string;
        tenantId?: string;
        usuarioId?: string;
        duracionMin?: number;
      } = {},
    ): Promise<void> => {
      const tenantId = extra.tenantId ?? tenantA;
      const [{ id }] = await base.query<{ id: string }[]>(
        `INSERT INTO pacientes (nombre, telefono, tenant_id)
         VALUES ('P', '+56 9 0', $1) RETURNING id::text AS id`,
        [tenantId],
      );
      await base.query(
        `INSERT INTO citas (inicio, duracion_min, tipo_consulta, estado, tenant_id, paciente_id, usuario_id)
         VALUES ($1, $2, 'Control', $3, $4, $5, $6)`,
        [
          inicio,
          extra.duracionMin ?? 45,
          extra.estado ?? 'pendiente',
          tenantId,
          id,
          extra.usuarioId ?? ana,
        ],
      );
    };

    it('devuelve inicio y duración de las pendientes y confirmadas, en orden', async () => {
      // Arrange
      const despues = new Date('2026-12-23T12:00:00.000Z');
      await insertarCita(despues, { estado: 'confirmada', duracionMin: 60 });
      await insertarCita(DENTRO);
      for (const estado of ['cancelada', 'asistio', 'no_asistio', 'ghosting']) {
        await insertarCita(DENTRO, { estado });
      }

      // Act & Assert
      expect(await lector.entre(tenantA, ana, DESDE, HASTA)).toEqual([
        { inicio: DENTRO, duracionMin: 45 },
        { inicio: despues, duracionMin: 60 },
      ]);
    });

    it('incluye desde, excluye hasta; sin tope llega más allá', async () => {
      // Arrange
      await insertarCita(new Date(DESDE.getTime() - 1));
      await insertarCita(DESDE);
      await insertarCita(HASTA);

      // Act
      const conTope = await lector.entre(tenantA, ana, DESDE, HASTA);
      const sinTope = await lector.entre(tenantA, ana, DESDE, null);

      // Assert
      expect(conTope.map((c) => c.inicio)).toEqual([DESDE]);
      expect(sinTope.map((c) => c.inicio)).toEqual([DESDE, HASTA]);
    });

    it('no trae las de otro profesional ni las de otra organización', async () => {
      // Arrange
      await insertarCita(DENTRO, { usuarioId: beto });
      await insertarCita(DENTRO, { tenantId: tenantB, usuarioId: carla });

      // Act & Assert
      expect(await lector.entre(tenantA, ana, DESDE, HASTA)).toEqual([]);
      expect(await lector.entre(tenantA, carla, DESDE, HASTA)).toEqual([]);
    });

    it('lee dentro de la transacción que recibe', async () => {
      await base.transaction(async (tx: EntityManager) => {
        await insertarCita(DENTRO);
        await tx.query(`UPDATE citas SET estado = 'cancelada'`);

        expect(await lector.entre(tenantA, ana, DESDE, HASTA, tx)).toEqual([]);
        expect(await lector.entre(tenantA, ana, DESDE, HASTA)).toHaveLength(1);
      });
    });
  });
});
