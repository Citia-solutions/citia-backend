import { DataSource, DataSourceOptions } from 'typeorm';

import { typeOrmTestConfig } from '../../../test/typeorm-test.config';
import { CitaOrmEntity } from '../../modules/cita/infrastructure/persistence/cita.orm-entity';
import { PacienteOrmEntity } from '../../modules/paciente/infrastructure/persistence/paciente.orm-entity';
import { EvaluacionRiesgoOrmEntity } from '../../modules/riesgo/infrastructure/persistence/evaluacion-riesgo.orm-entity';
import { TenantOrmEntity } from '../../modules/tenant/infrastructure/persistence/tenant.orm-entity';
import { UsuarioOrmEntity } from '../../modules/usuario/infrastructure/persistence/usuario.orm-entity';
import { CreateTenantsAndUsuarios1750000000000 } from '../migrations/1750000000000-CreateTenantsAndUsuarios';
import { AddSlugToTenants1750000001000 } from '../migrations/1750000001000-AddSlugToTenants';
import { CreatePacientes1750000002000 } from '../migrations/1750000002000-CreatePacientes';
import { CreateCitas1750000003000 } from '../migrations/1750000003000-CreateCitas';
import { AddRutYContactoAPacientes1750000004000 } from '../migrations/1750000004000-AddRutYContactoAPacientes';
import { CreateCambiosCita1750000005000 } from '../migrations/1750000005000-CreateCambiosCita';
import { CreateSolicitudesCita1750000006000 } from '../migrations/1750000006000-CreateSolicitudesCita';
import { AddResueltaEnASolicitudesCita1750000007000 } from '../migrations/1750000007000-AddResueltaEnASolicitudesCita';
import { CreateEventosSalida1750000008000 } from '../migrations/1750000008000-CreateEventosSalida';
import { CreateConfiguracionesRecordatorio1750000009000 } from '../migrations/1750000009000-CreateConfiguracionesRecordatorio';
import { CreateRecordatorios1750000010000 } from '../migrations/1750000010000-CreateRecordatorios';
import { CreateSupresionesCorreo1750000011000 } from '../migrations/1750000011000-CreateSupresionesCorreo';
import { CreateEnlacesCita1750000012000 } from '../migrations/1750000012000-CreateEnlacesCita';
import { AddDescartadaAEstadoSolicitudesCita1750000013000 } from '../migrations/1750000013000-AddDescartadaAEstadoSolicitudesCita';
import { AddReagendamientoASolicitudesCita1750000014000 } from '../migrations/1750000014000-AddReagendamientoASolicitudesCita';
import { AddOrigenACitas1750000015000 } from '../migrations/1750000015000-AddOrigenACitas';
import { AddPedidoPorACambiosCita1750000016000 } from '../migrations/1750000016000-AddPedidoPorACambiosCita';
import { AddPrimeraAperturaAEnlacesCita1750000017000 } from '../migrations/1750000017000-AddPrimeraAperturaAEnlacesCita';
import { AddIndiceCierreGhostingACitas1750000018000 } from '../migrations/1750000018000-AddIndiceCierreGhostingACitas';
import { AddPerfilYSesionesAUsuarios1750000019000 } from '../migrations/1750000019000-AddPerfilYSesionesAUsuarios';
import { CreateMensajesSoporte1750000020000 } from '../migrations/1750000020000-CreateMensajesSoporte';
import { CreateAceptacionesTerminos1750000021000 } from '../migrations/1750000021000-CreateAceptacionesTerminos';
import { AddTerminosVersionASolicitudesCita1750000022000 } from '../migrations/1750000022000-AddTerminosVersionASolicitudesCita';
import { ClockTimestampEnCambiosCita1750000023000 } from '../migrations/1750000023000-ClockTimestampEnCambiosCita';
import { CreateEvaluacionesRiesgo1750000024000 } from '../migrations/1750000024000-CreateEvaluacionesRiesgo';

/**
 * Migración de US-07.02 (1750000024000, `evaluaciones_riesgo`) contra
 * PostgreSQL real. Mismo patrón que `migraciones-us10.integration.spec.ts`.
 *
 *  1. Todo el historial (25) sube en UN lote con `transaction: 'all'` (como
 *     `migration:run` y el `entrypoint.sh`).
 *  2. El esquema: columnas (tipo, largo, nulabilidad, default), PK, las dos
 *     FK, los dos CHECK y el índice (con `evaluada_en DESC`, y que el
 *     planificador lo usa con la consulta de `ultimosNiveles`).
 *  3. El `down` revierte (24 → 23).
 *  4. Vuelve a subir sobre datos de antes (una cita): los CHECK, las FK y los
 *     default sobre el esquema migrado.
 *  5. Con fotos, vuelve a bajar y a subir: el down no se niega y las pierde.
 *  6. Un esquema creado con `synchronize` desde las entidades deja la tabla
 *     igual (salvo el orden del índice, que el decorador no admite).
 *
 * Los pasos dependen del anterior: corren en orden, en un solo `describe`.
 *
 * ⚠️ REQUIERE PostgreSQL real (vars TEST_DB_*). Borra el esquema de
 * `citia_test` al empezar (`dropSchema`). Corre con `npm run test:integration`.
 */

const MIGRACIONES = [
  CreateTenantsAndUsuarios1750000000000,
  AddSlugToTenants1750000001000,
  CreatePacientes1750000002000,
  CreateCitas1750000003000,
  AddRutYContactoAPacientes1750000004000,
  CreateCambiosCita1750000005000,
  CreateSolicitudesCita1750000006000,
  AddResueltaEnASolicitudesCita1750000007000,
  CreateEventosSalida1750000008000,
  CreateConfiguracionesRecordatorio1750000009000,
  CreateRecordatorios1750000010000,
  CreateSupresionesCorreo1750000011000,
  CreateEnlacesCita1750000012000,
  AddDescartadaAEstadoSolicitudesCita1750000013000,
  AddReagendamientoASolicitudesCita1750000014000,
  AddOrigenACitas1750000015000,
  AddPedidoPorACambiosCita1750000016000,
  AddPrimeraAperturaAEnlacesCita1750000017000,
  AddIndiceCierreGhostingACitas1750000018000,
  AddPerfilYSesionesAUsuarios1750000019000,
  CreateMensajesSoporte1750000020000,
  CreateAceptacionesTerminos1750000021000,
  AddTerminosVersionASolicitudesCita1750000022000,
  ClockTimestampEnCambiosCita1750000023000,
  CreateEvaluacionesRiesgo1750000024000,
];

const US_0702 = 'CreateEvaluacionesRiesgo1750000024000';

const AHORA = new Date('2026-12-02T12:00:30.000Z');

interface ErrorPostgres {
  code?: string;
  constraint?: string;
}

async function errorDe(promesa: Promise<unknown>): Promise<ErrorPostgres> {
  try {
    await promesa;
  } catch (error: unknown) {
    const e = error as ErrorPostgres & { driverError?: ErrorPostgres };
    return {
      code: e.code ?? e.driverError?.code,
      constraint: e.constraint ?? e.driverError?.constraint,
    };
  }
  throw new Error('se esperaba que la base rechazara la sentencia');
}

interface Columna {
  nula: string;
  defecto: string | null;
  tipo: string;
  largo: number | null;
}

/** Columnas, restricciones e índices de una tabla, para comparar dos esquemas. */
interface FormaTabla {
  columnas: Record<string, Columna & { udt: string }>;
  restricciones: Record<string, string>;
  indices: string[];
}

async function formaDe(base: DataSource, tabla: string): Promise<FormaTabla> {
  const columnas = await base.query<
    (Columna & { nombre: string; udt: string })[]
  >(
    `SELECT column_name AS nombre, is_nullable AS nula, column_default AS defecto,
            data_type AS tipo, udt_name AS udt,
            character_maximum_length::int AS largo
       FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = $1`,
    [tabla],
  );
  const restricciones = await base.query<{ nombre: string; def: string }[]>(
    `SELECT conname AS nombre, pg_get_constraintdef(oid) AS def
       FROM pg_constraint
      WHERE conrelid = to_regclass($1)`,
    [`public.${tabla}`],
  );
  const indices = await base.query<{ nombre: string }[]>(
    'SELECT indexname AS nombre FROM pg_indexes WHERE tablename = $1',
    [tabla],
  );
  return {
    columnas: Object.fromEntries(
      columnas.map(({ nombre, ...resto }) => [nombre, resto]),
    ),
    restricciones: Object.fromEntries(
      restricciones.map((r) => [r.nombre, r.def]),
    ),
    indices: indices.map((i) => i.nombre).sort(),
  };
}

describe('Migración de US-07.02 contra PostgreSQL (integration)', () => {
  let base: DataSource;
  let tenantId: string;
  let citaId: string;
  let formaMigrada: FormaTabla;

  const columna = async (nombre: string): Promise<Columna | null> => {
    const [fila] = await base.query<Columna[]>(
      `SELECT is_nullable AS nula, column_default AS defecto,
              data_type AS tipo, character_maximum_length::int AS largo
         FROM information_schema.columns
        WHERE table_schema = 'public' AND table_name = 'evaluaciones_riesgo'
          AND column_name = $1`,
      [nombre],
    );
    return fila ?? null;
  };

  const definicionIndice = async (nombre: string): Promise<string | null> => {
    const [fila] = await base.query<{ def: string }[]>(
      'SELECT indexdef AS def FROM pg_indexes WHERE indexname = $1',
      [nombre],
    );
    return fila?.def ?? null;
  };

  const restriccion = async (nombre: string): Promise<string | null> => {
    const [fila] = await base.query<{ def: string }[]>(
      'SELECT pg_get_constraintdef(oid) AS def FROM pg_constraint WHERE conname = $1',
      [nombre],
    );
    return fila?.def ?? null;
  };

  const tablaExiste = async (): Promise<boolean> => {
    const [{ existe }] = await base.query<{ existe: boolean }[]>(
      "SELECT to_regclass('public.evaluaciones_riesgo') IS NOT NULL AS existe",
    );
    return existe;
  };

  const ejecutadas = async (): Promise<string[]> => {
    const filas = await base.query<{ name: string }[]>(
      'SELECT name FROM migrations ORDER BY timestamp',
    );
    return filas.map((f) => f.name);
  };

  /** INSERT de una foto con solo lo obligatorio más `extra`. */
  const insertarFoto = (extra: Record<string, unknown> = {}) => {
    const campos: Record<string, unknown> = {
      tenant_id: tenantId,
      cita_id: citaId,
      nivel: 'medio',
      puntos: 1,
      version_parametros: '2026-12-02',
      evaluada_en: AHORA,
      ...extra,
    };
    const nombres = Object.keys(campos);
    return base.query<{ id: string }[]>(
      `INSERT INTO evaluaciones_riesgo (${nombres.map((n) => `"${n}"`).join(', ')})
       VALUES (${nombres.map((_n, i) => `$${i + 1}`).join(', ')})
       RETURNING id::text AS id`,
      Object.values(campos),
    );
  };

  beforeAll(async () => {
    base = new DataSource({
      ...(typeOrmTestConfig as DataSourceOptions),
      entities: [],
      migrations: MIGRACIONES,
      synchronize: false,
      dropSchema: true,
    });
    await base.initialize();
  });

  afterAll(async () => {
    // El paso 6 la cierra para crear el esquema con `synchronize`.
    if (base?.isInitialized) await base.destroy();
  });

  it('1. sube todo el historial (25) en un solo lote (transaction "all") sobre un esquema vacío', async () => {
    // Act
    const corridas = await base.runMigrations({ transaction: 'all' });

    // Assert
    expect(corridas.map((m) => m.name)).toEqual(
      MIGRACIONES.map((M) => new M().name),
    );
    expect(corridas.at(-1)?.name).toBe(US_0702);
  });

  it('2a. evaluaciones_riesgo: columnas, tipos, largos, nulabilidad y default', async () => {
    const esperado: Record<string, Columna> = {
      id: {
        nula: 'NO',
        defecto: 'gen_random_uuid()',
        tipo: 'uuid',
        largo: null,
      },
      tenant_id: { nula: 'NO', defecto: null, tipo: 'uuid', largo: null },
      cita_id: { nula: 'NO', defecto: null, tipo: 'uuid', largo: null },
      nivel: {
        nula: 'NO',
        defecto: null,
        tipo: 'character varying',
        largo: 10,
      },
      puntos: { nula: 'NO', defecto: null, tipo: 'integer', largo: null },
      motivos: {
        nula: 'NO',
        defecto: "'{}'::text[]",
        tipo: 'ARRAY',
        largo: null,
      },
      version_parametros: {
        nula: 'NO',
        defecto: null,
        tipo: 'character varying',
        largo: 20,
      },
      evaluada_en: {
        nula: 'NO',
        defecto: null,
        tipo: 'timestamp with time zone',
        largo: null,
      },
    };
    for (const [nombre, definicion] of Object.entries(esperado)) {
      expect({ nombre, ...(await columna(nombre)) }).toEqual({
        nombre,
        ...definicion,
      });
    }
    const [{ n }] = await base.query<{ n: number }[]>(
      `SELECT count(column_name)::int AS n FROM information_schema.columns
        WHERE table_schema = 'public' AND table_name = 'evaluaciones_riesgo'`,
    );
    expect(n).toBe(Object.keys(esperado).length);

    // Para comparar con el esquema de `synchronize` (paso 6).
    formaMigrada = await formaDe(base, 'evaluaciones_riesgo');
  });

  it('2b. PK, las dos FK (RESTRICT / CASCADE) y los dos CHECK', async () => {
    expect(await restriccion('PK_evaluaciones_riesgo')).toBe(
      'PRIMARY KEY (id)',
    );
    for (const [nombre, tabla, columnaFk] of [
      ['FK_evaluaciones_riesgo_tenant', 'tenants', 'tenant_id'],
      ['FK_evaluaciones_riesgo_cita', 'citas', 'cita_id'],
    ]) {
      const fk = await restriccion(nombre);
      expect(fk).toMatch(
        new RegExp(
          `^FOREIGN KEY \\(${columnaFk}\\) REFERENCES ${tabla}\\(id\\)`,
        ),
      );
      expect(fk).toMatch(/ON UPDATE CASCADE/);
      expect(fk).toMatch(/ON DELETE RESTRICT/);
    }
    const nivel = await restriccion('CHK_evaluaciones_riesgo_nivel');
    for (const valor of ['bajo', 'medio', 'alto']) {
      expect(nivel).toContain(`'${valor}'`);
    }
    expect(await restriccion('CHK_evaluaciones_riesgo_puntos')).toMatch(
      /puntos >= '?-20'?.*puntos <= 20/,
    );
  });

  it('2c. idx_evaluaciones_riesgo_cita: (cita_id, evaluada_en DESC), y la consulta de ultimosNiveles lo usa', async () => {
    // Assert — definición
    expect(await definicionIndice('idx_evaluaciones_riesgo_cita')).toMatch(
      /USING btree \(cita_id, evaluada_en DESC\)$/,
    );

    // Assert — el plan, con la consulta escrita como en el adaptador
    const plan = await base.transaction(async (tx) => {
      await tx.query('SET LOCAL enable_seqscan = off');
      const filas = await tx.query<{ 'QUERY PLAN': string }[]>(
        `EXPLAIN SELECT DISTINCT ON (e."cita_id")
                e."cita_id"::text AS "citaId", e."nivel" AS "nivel"
           FROM "evaluaciones_riesgo" AS e
          WHERE e."cita_id" = ANY($1::uuid[])
          ORDER BY e."cita_id", e."evaluada_en" DESC`,
        [['0c170000-0000-4000-8000-000000000001']],
      );
      return filas.map((f) => f['QUERY PLAN']).join('\n');
    });
    expect(plan).toMatch(/idx_evaluaciones_riesgo_cita/);
  });

  it('3. el down revierte (24 → 23)', async () => {
    // Act
    await base.undoLastMigration();

    // Assert
    expect(await tablaExiste()).toBe(false);
    expect(await definicionIndice('idx_evaluaciones_riesgo_cita')).toBeNull();
    expect((await ejecutadas()).at(-1)).toBe(
      'ClockTimestampEnCambiosCita1750000023000',
    );
  });

  it('4a. con una cita de antes, vuelve a subir', async () => {
    // Arrange
    [{ id: tenantId }] = await base.query<{ id: string }[]>(
      `INSERT INTO tenants (nombre, slug) VALUES ('Clínica US-07.02', 'clinica-us0702')
       RETURNING id::text AS id`,
    );
    const [{ id: usuarioId }] = await base.query<{ id: string }[]>(
      `INSERT INTO usuarios (email, password_hash, nombre_completo, tenant_id)
       VALUES ('dra@us0702.cl', 'x', 'Dra.', $1) RETURNING id::text AS id`,
      [tenantId],
    );
    const [{ id: pacienteId }] = await base.query<{ id: string }[]>(
      `INSERT INTO pacientes (nombre, telefono, tenant_id)
       VALUES ('P', '+56 9 0', $1) RETURNING id::text AS id`,
      [tenantId],
    );
    [{ id: citaId }] = await base.query<{ id: string }[]>(
      `INSERT INTO citas (inicio, duracion_min, tipo_consulta, tenant_id, paciente_id, usuario_id)
       VALUES ($1, 45, 'Control', $2, $3, $4) RETURNING id::text AS id`,
      [new Date('2026-12-03T13:00:00.000Z'), tenantId, pacienteId, usuarioId],
    );

    // Act
    const corridas = await base.runMigrations({ transaction: 'all' });

    // Assert
    expect(corridas.map((m) => m.name)).toEqual([US_0702]);
  });

  it('4b. una foto con lo mínimo: motivos vacío por defecto y evaluada_en intacta', async () => {
    // Act
    const [{ id }] = await insertarFoto();

    // Assert
    const [fila] = await base.query<
      { motivos: string[]; evaluadaEn: Date; puntos: number }[]
    >(
      `SELECT motivos, evaluada_en AS "evaluadaEn", puntos
         FROM evaluaciones_riesgo WHERE id = $1`,
      [id],
    );
    expect(fila).toEqual({ motivos: [], evaluadaEn: AHORA, puntos: 1 });
    expect(id).toMatch(/^[0-9a-f-]{36}$/);
  });

  it('4c. guarda los motivos como text[] en su orden', async () => {
    // Act
    const [{ id }] = await insertarFoto({
      motivos: ['recordatorio_no_entregado', 'sin_confirmar'],
      nivel: 'alto',
      puntos: 4,
    });

    // Assert
    const [{ motivos }] = await base.query<{ motivos: string[] }[]>(
      'SELECT motivos FROM evaluaciones_riesgo WHERE id = $1',
      [id],
    );
    expect(motivos).toEqual(['recordatorio_no_entregado', 'sin_confirmar']);
  });

  it('4d. los CHECK rechazan un nivel ajeno y puntos fuera de [−20, 20]', async () => {
    const casos: [string, Record<string, unknown>, string][] = [
      ['nivel ajeno', { nivel: 'critico' }, 'CHK_evaluaciones_riesgo_nivel'],
      [
        'nivel en mayúsculas',
        { nivel: 'ALTO' },
        'CHK_evaluaciones_riesgo_nivel',
      ],
      ['puntos 21', { puntos: 21 }, 'CHK_evaluaciones_riesgo_puntos'],
      ['puntos −21', { puntos: -21 }, 'CHK_evaluaciones_riesgo_puntos'],
    ];
    for (const [caso, extra, constraint] of casos) {
      expect({ caso, ...(await errorDe(insertarFoto(extra))) }).toEqual({
        caso,
        code: '23514',
        constraint,
      });
    }

    // Los bordes sí entran
    await expect(
      insertarFoto({ puntos: -20, nivel: 'bajo' }),
    ).resolves.toBeDefined();
    await expect(
      insertarFoto({ puntos: 20, nivel: 'alto' }),
    ).resolves.toBeDefined();
    // Obligatorios (23502) y largos (22001)
    expect((await errorDe(insertarFoto({ evaluada_en: null }))).code).toBe(
      '23502',
    );
    expect((await errorDe(insertarFoto({ motivos: null }))).code).toBe('23502');
    expect(
      (await errorDe(insertarFoto({ version_parametros: 'v'.repeat(21) })))
        .code,
    ).toBe('22001');
  });

  it('4e. las FK exigen organización y cita, y no dejan borrar la cita fotografiada', async () => {
    const inexistente = '00000000-0000-4000-8000-000000000000';

    expect(await errorDe(insertarFoto({ tenant_id: inexistente }))).toEqual({
      code: '23503',
      constraint: 'FK_evaluaciones_riesgo_tenant',
    });
    expect(await errorDe(insertarFoto({ cita_id: inexistente }))).toEqual({
      code: '23503',
      constraint: 'FK_evaluaciones_riesgo_cita',
    });
    // ON DELETE RESTRICT
    expect(
      await errorDe(base.query('DELETE FROM citas WHERE id = $1', [citaId])),
    ).toEqual({ code: '23503', constraint: 'FK_evaluaciones_riesgo_cita' });
  });

  it('5. con fotos, vuelve a bajar y a subir; el down no se niega y las pierde', async () => {
    // Arrange — hay fotos de 4b a 4d
    const [{ n: antes }] = await base.query<{ n: number }[]>(
      'SELECT count(id)::int AS n FROM evaluaciones_riesgo',
    );
    expect(antes).toBeGreaterThan(0);

    // Act — ⚠️ documentado en la migración
    await base.undoLastMigration();
    expect(await tablaExiste()).toBe(false);
    const corridas = await base.runMigrations({ transaction: 'all' });

    // Assert
    expect(corridas.map((m) => m.name)).toEqual([US_0702]);
    expect(await ejecutadas()).toEqual(MIGRACIONES.map((M) => new M().name));
    const [{ n }] = await base.query<{ n: number }[]>(
      'SELECT count(id)::int AS n FROM evaluaciones_riesgo',
    );
    expect(n).toBe(0);
  });

  it('6. con synchronize (entidades), la tabla queda igual que con la migración', async () => {
    // Arrange — otro esquema, creado desde las entidades (como las demás suites)
    await base.destroy();
    const sincronizada = new DataSource({
      ...(typeOrmTestConfig as DataSourceOptions),
      entities: [
        TenantOrmEntity,
        UsuarioOrmEntity,
        PacienteOrmEntity,
        CitaOrmEntity,
        EvaluacionRiesgoOrmEntity,
      ],
      migrations: [],
      synchronize: true,
      dropSchema: true,
    });
    await sincronizada.initialize();

    try {
      // Act
      const forma = await formaDe(sincronizada, 'evaluaciones_riesgo');

      // Assert — mismas columnas, mismas restricciones con el mismo texto,
      // mismo índice (el orden DESC no se compara: ver la entidad)
      // Salvo el default del id: `synchronize` usa `uuid_generate_v4()` en
      // todas las entidades del proyecto y las migraciones `gen_random_uuid()`.
      expect(forma.columnas.id.defecto).toBe('uuid_generate_v4()');
      expect({
        ...forma.columnas,
        id: { ...forma.columnas.id, defecto: 'gen_random_uuid()' },
      }).toEqual(formaMigrada.columnas);
      expect(forma.restricciones).toEqual(formaMigrada.restricciones);
      expect(forma.indices).toEqual(formaMigrada.indices);
    } finally {
      await sincronizada.destroy();
    }
  });
});
