import { randomUUID } from 'node:crypto';
import { readdirSync } from 'node:fs';
import { join } from 'node:path';

import { DataSource, DataSourceOptions } from 'typeorm';

import { typeOrmTestConfig } from '../../../test/typeorm-test.config';
import { AlertaOrmEntity } from '../../modules/alerta/infrastructure/persistence/alerta.orm-entity';
import { DispositivoAlertaOrmEntity } from '../../modules/alerta/infrastructure/persistence/dispositivo-alerta.orm-entity';
import { EnvioAlertaOrmEntity } from '../../modules/alerta/infrastructure/persistence/envio-alerta.orm-entity';
import { CitaOrmEntity } from '../../modules/cita/infrastructure/persistence/cita.orm-entity';
import { PacienteOrmEntity } from '../../modules/paciente/infrastructure/persistence/paciente.orm-entity';
import { SolicitudCitaOrmEntity } from '../../modules/solicitud/infrastructure/persistence/solicitud-cita.orm-entity';
import { TenantOrmEntity } from '../../modules/tenant/infrastructure/persistence/tenant.orm-entity';
import { UsuarioOrmEntity } from '../../modules/usuario/infrastructure/persistence/usuario.orm-entity';

/**
 * Migraciones de US-05 contra PostgreSQL real: la entrega 1a (1750000026000,
 * `alertas`) y la 2 (1750000027000, `alertas_dispositivos` y `alertas_envios`),
 * cada una en su `describe`. Mismo patrón que
 * `migraciones-us0702.integration.spec.ts`:
 *
 *  1. Todo el historial (27) sube en un lote, como el `entrypoint.sh`.
 *  2. El esquema: columnas, restricciones e índices, y que el planificador usa
 *     los índices con las consultas del adaptador.
 *  3. El `down` revierte (26 → 25).
 *  4. Vuelve a subir sobre datos de antes: CHECK, FK y únicas.
 *  5. Con alertas, vuelve a bajar y a subir: el down no se niega y las pierde.
 *  6. Con `synchronize` desde las entidades la tabla queda igual.
 *
 * Los pasos dependen del anterior: corren en orden, dentro de su `describe`.
 *
 * ⚠️ REQUIERE PostgreSQL real (vars TEST_DB_*). Borra el esquema de la base
 * de test al empezar (`dropSchema`). Corre con `npm run test:integration`.
 */

const CARPETA = join(__dirname, '../migrations');
/** Hasta la de cada entrega: una posterior cambiaría cuál deshace el `down`. */
const migracionesHasta = (ultima: string): string[] =>
  readdirSync(CARPETA)
    .filter((archivo) => archivo.endsWith('.ts'))
    .filter((archivo) => archivo.split('-')[0] <= ultima)
    .sort()
    // Se leen como glob: en Windows, la barra invertida sería un escape.
    .map((archivo) => join(CARPETA, archivo).replace(/\\/g, '/'));

const US_05 = 'CreateAlertas1750000026000';
const US_05_PUSH = 'CreateAlertasDispositivosYEnvios1750000027000';
const ANTERIOR = 'CreateHorariosAtencion1750000025000';
const AHORA = new Date('2026-12-28T12:00:30.000Z');

interface ErrorPostgres {
  code?: string;
  constraint?: string;
}

async function errorDe(promesa: Promise<unknown>): Promise<ErrorPostgres> {
  try {
    await promesa;
  } catch (error: unknown) {
    const { driverError } = error as { driverError?: ErrorPostgres };
    return { code: driverError?.code, constraint: driverError?.constraint };
  }
  throw new Error('se esperaba que la base rechazara la sentencia');
}

/** Columnas (tipo, nulabilidad, default), restricciones e índices de una tabla. */
interface FormaTabla {
  columnas: Record<string, string>;
  restricciones: Record<string, string>;
  indices: Record<string, string>;
}

async function formaDe(
  base: DataSource,
  tabla = 'alertas',
): Promise<FormaTabla> {
  const mapa = async (sql: string): Promise<Record<string, string>> => {
    const filas = await base.query<{ nombre: string; def: string }[]>(sql, [
      tabla,
    ]);
    return Object.fromEntries(filas.map((f) => [f.nombre, f.def]));
  };
  return {
    columnas: await mapa(
      `SELECT a.attname AS nombre,
              concat_ws(' ', format_type(a.atttypid, a.atttypmod),
                        CASE WHEN a.attnotnull THEN 'NOT NULL' END,
                        'DEFAULT ' || pg_get_expr(d.adbin, d.adrelid)) AS def
         FROM pg_attribute a
         LEFT JOIN pg_attrdef d ON d.adrelid = a.attrelid AND d.adnum = a.attnum
        WHERE a.attrelid = $1::text::regclass
          AND a.attnum > 0 AND NOT a.attisdropped`,
    ),
    restricciones: await mapa(
      `SELECT conname AS nombre, pg_get_constraintdef(oid) AS def
         FROM pg_constraint
        WHERE conrelid = $1::text::regclass`,
    ),
    indices: await mapa(
      `SELECT indexname AS nombre, indexdef AS def
         FROM pg_indexes WHERE tablename = $1`,
    ),
  };
}

describe('Migración de US-05, entrega 1a, contra PostgreSQL (integration)', () => {
  let base: DataSource;
  let formaMigrada: FormaTabla;
  let tenantId: string;
  let usuarioId: string;
  let citaId: string;
  let solicitudId: string;

  const insertar = async (
    tabla: string,
    campos: Record<string, unknown>,
  ): Promise<string> => {
    const nombres = Object.keys(campos);
    const [{ id }] = await base.query<{ id: string }[]>(
      `INSERT INTO "${tabla}" (${nombres.map((n) => `"${n}"`).join(', ')})
       VALUES (${nombres.map((_n, i) => `$${i + 1}`).join(', ')})
       RETURNING "id"`,
      Object.values(campos),
    );
    return id;
  };

  /** INSERT de una alerta con solo lo obligatorio más `extra`. */
  const insertarAlerta = (extra: Record<string, unknown>): Promise<string> =>
    insertar('alertas', {
      tenant_id: tenantId,
      usuario_id: usuarioId,
      evento_id: randomUUID(),
      ocurrida_en: AHORA,
      ...extra,
    });

  const tablaExiste = async (): Promise<boolean> => {
    const [{ existe }] = await base.query<{ existe: boolean }[]>(
      "SELECT to_regclass('public.alertas') IS NOT NULL AS existe",
    );
    return existe;
  };

  const ultimaEjecutada = async (): Promise<string> => {
    const [{ name }] = await base.query<{ name: string }[]>(
      'SELECT name FROM migrations ORDER BY timestamp DESC LIMIT 1',
    );
    return name;
  };

  beforeAll(async () => {
    base = new DataSource({
      ...(typeOrmTestConfig as DataSourceOptions),
      entities: [],
      migrations: migracionesHasta('1750000026000'),
      synchronize: false,
      dropSchema: true,
    });
    await base.initialize();
  });

  afterAll(async () => {
    // El paso 6 la cierra para crear el esquema con `synchronize`.
    if (base?.isInitialized) await base.destroy();
  });

  it('1. sube todo el historial (27) en un solo lote sobre un esquema vacío', async () => {
    const corridas = await base.runMigrations({ transaction: 'all' });

    expect(corridas).toHaveLength(27);
    expect(corridas.at(-1)?.name).toBe(US_05);
  });

  it('2a. columnas, tipos, nulabilidad y default', async () => {
    formaMigrada = await formaDe(base);

    expect(formaMigrada.columnas).toEqual({
      id: 'uuid NOT NULL DEFAULT gen_random_uuid()',
      tenant_id: 'uuid NOT NULL',
      usuario_id: 'uuid NOT NULL',
      tipo: 'character varying(30) NOT NULL',
      evento_id: 'uuid NOT NULL',
      cita_id: 'uuid',
      solicitud_id: 'uuid',
      inicio_cita: 'timestamp with time zone',
      ocurrida_en: 'timestamp with time zone NOT NULL',
      leida_en: 'timestamp with time zone',
      creada_en: 'timestamp with time zone NOT NULL DEFAULT now()',
    });
  });

  it('2b. restricciones: PK, única, cuatro FK (RESTRICT / CASCADE) y ninguna a eventos_salida', () => {
    const fk = (columna: string, tabla: string): string =>
      `FOREIGN KEY (${columna}) REFERENCES ${tabla}(id) ON UPDATE CASCADE ON DELETE RESTRICT`;

    // Los CHECK se prueban por su efecto (4b).
    expect(formaMigrada.restricciones).toEqual({
      PK_alertas: 'PRIMARY KEY (id)',
      uq_alertas_usuario_evento: 'UNIQUE (usuario_id, evento_id)',
      FK_alertas_tenant: fk('tenant_id', 'tenants'),
      FK_alertas_usuario: fk('usuario_id', 'usuarios'),
      FK_alertas_cita: fk('cita_id', 'citas'),
      FK_alertas_solicitud: fk('solicitud_id', 'solicitudes_cita'),
      CHK_alertas_tipo: expect.any(String) as string,
      CHK_alertas_referencias: expect.any(String) as string,
    });
  });

  it('2c. índices, con su orden y sus predicados', () => {
    const { indices } = formaMigrada;
    expect(Object.keys(indices).sort()).toEqual([
      'PK_alertas',
      'idx_alertas_creada',
      'idx_alertas_no_leidas',
      'idx_alertas_usuario_ocurrida',
      'uq_alertas_riesgo_alto',
      'uq_alertas_usuario_evento',
    ]);
    expect(indices.idx_alertas_usuario_ocurrida).toMatch(
      /\(usuario_id, ocurrida_en DESC, id DESC\)$/,
    );
    expect(indices.idx_alertas_no_leidas).toMatch(
      /\(usuario_id, ocurrida_en DESC, id DESC\) WHERE \(leida_en IS NULL\)$/,
    );
    expect(indices.idx_alertas_creada).toMatch(/\(creada_en\)$/);
    expect(indices.uq_alertas_riesgo_alto).toMatch(
      /^CREATE UNIQUE INDEX .*\(usuario_id, cita_id, inicio_cita\) WHERE .*'cita_riesgo_alto'/,
    );
  });

  it.each([
    [
      'el historial por cursor, sin ordenar aparte',
      'idx_alertas_usuario_ocurrida',
      `SELECT "id" FROM "alertas"
        WHERE "tenant_id" = $1 AND "usuario_id" = $1
          AND ("ocurrida_en", "id") < (now(), $1::uuid)
        ORDER BY "ocurrida_en" DESC, "id" DESC LIMIT 30`,
    ],
    [
      'el contador de no leídas y el último aviso',
      'idx_alertas_no_leidas',
      `SELECT count(*)::int,
              max("ocurrida_en") FILTER (WHERE "tipo" = 'cita_cancelada')
         FROM "alertas"
        WHERE "tenant_id" = $1 AND "usuario_id" = $1 AND "leida_en" IS NULL`,
    ],
  ])('2d. %s usa %s', async (_caso, indice, consulta) => {
    const plan = await base.transaction(async (tx) => {
      await tx.query('SET LOCAL enable_seqscan = off');
      await tx.query('SET LOCAL enable_bitmapscan = off');
      const filas = await tx.query<{ 'QUERY PLAN': string }[]>(
        `EXPLAIN ${consulta}`,
        [randomUUID()],
      );
      return filas.map((f) => f['QUERY PLAN']).join('\n');
    });

    expect(plan).toContain(indice);
    expect(plan).not.toContain('Sort');
  });

  it('3. el down revierte (26 → 25)', async () => {
    await base.undoLastMigration();

    expect(await tablaExiste()).toBe(false);
    expect(await ultimaEjecutada()).toBe(ANTERIOR);
  });

  it('4a. con una cita y una solicitud de antes, vuelve a subir', async () => {
    // Arrange
    tenantId = await insertar('tenants', { nombre: 'US-05', slug: 'us05' });
    usuarioId = await insertar('usuarios', {
      email: 'dra@us05.cl',
      password_hash: 'x',
      nombre_completo: 'Dra.',
      tenant_id: tenantId,
    });
    const pacienteId = await insertar('pacientes', {
      nombre: 'P',
      telefono: '+56 9 0',
      tenant_id: tenantId,
    });
    citaId = await insertar('citas', {
      inicio: AHORA,
      duracion_min: 45,
      tipo_consulta: 'Control',
      tenant_id: tenantId,
      paciente_id: pacienteId,
      usuario_id: usuarioId,
    });
    solicitudId = await insertar('solicitudes_cita', {
      tenant_id: tenantId,
      rut: '11111111-1',
      nombre_paciente: 'P',
      telefono: '+56 9 0',
      correo: 'p@us05.cl',
      motivo: 'Control',
      preferencia_horaria: 'Mañana',
    });

    // Act
    const corridas = await base.runMigrations({ transaction: 'all' });

    // Assert
    expect(corridas.map((m) => m.name)).toEqual([US_05]);
  });

  it('4b. los CHECK: tipo conocido y las referencias que exige cada uno', async () => {
    const cita = { cita_id: citaId };
    const solicitud = { solicitud_id: solicitudId };
    const inicio = { inicio_cita: AHORA };

    // Lo mínimo de cada tipo entra
    for (const minima of [
      { tipo: 'cita_confirmada', ...cita },
      { tipo: 'cita_cancelada', ...cita },
      { tipo: 'otra_hora_solicitada', ...cita, ...solicitud },
      { tipo: 'solicitud_recibida', ...solicitud },
      { tipo: 'cita_riesgo_alto', ...cita, ...inicio },
    ]) {
      await expect(insertarAlerta(minima)).resolves.toBeDefined();
    }

    // Sin una de sus referencias, no
    for (const incompleta of [
      { tipo: 'cita_confirmada', ...solicitud },
      { tipo: 'cita_cancelada', ...solicitud },
      { tipo: 'otra_hora_solicitada', ...cita },
      { tipo: 'otra_hora_solicitada', ...solicitud },
      { tipo: 'solicitud_recibida', ...cita },
      { tipo: 'cita_riesgo_alto', ...inicio },
      { tipo: 'cita_riesgo_alto', ...cita },
    ]) {
      expect({
        incompleta,
        ...(await errorDe(insertarAlerta(incompleta))),
      }).toEqual({
        incompleta,
        code: '23514',
        constraint: 'CHK_alertas_referencias',
      });
    }

    for (const tipo of ['otro', 'CITA_CANCELADA']) {
      expect(
        await errorDe(insertarAlerta({ tipo, ...cita, ...solicitud })),
      ).toEqual({ code: '23514', constraint: 'CHK_alertas_tipo' });
    }
  });

  it('4c. las FK, y la cita y la solicitud con alertas no se pueden borrar', async () => {
    const inexistente = randomUUID();
    const completa = {
      tipo: 'otra_hora_solicitada',
      cita_id: citaId,
      solicitud_id: solicitudId,
    };
    for (const [columna, constraint] of [
      ['tenant_id', 'FK_alertas_tenant'],
      ['usuario_id', 'FK_alertas_usuario'],
      ['cita_id', 'FK_alertas_cita'],
      ['solicitud_id', 'FK_alertas_solicitud'],
    ]) {
      expect(
        await errorDe(insertarAlerta({ ...completa, [columna]: inexistente })),
      ).toEqual({ code: '23503', constraint });
    }

    // ON DELETE RESTRICT (hay alertas de 4b)
    for (const [tabla, id, constraint] of [
      ['citas', citaId, 'FK_alertas_cita'],
      ['solicitudes_cita', solicitudId, 'FK_alertas_solicitud'],
    ]) {
      expect(
        await errorDe(base.query(`DELETE FROM "${tabla}" WHERE id = $1`, [id])),
      ).toEqual({ code: '23503', constraint });
    }
  });

  it('4d. las únicas: un hecho por usuario, y un riesgo alto por cita y hora', async () => {
    const evento = { evento_id: randomUUID() };
    const cancelada = { tipo: 'cita_cancelada', cita_id: citaId, ...evento };
    await insertarAlerta(cancelada);
    expect(await errorDe(insertarAlerta(cancelada))).toEqual({
      code: '23505',
      constraint: 'uq_alertas_usuario_evento',
    });

    // Ya hay una de riesgo alto con esa cita y hora (4b)
    const riesgo = { tipo: 'cita_riesgo_alto', cita_id: citaId };
    expect(
      await errorDe(insertarAlerta({ ...riesgo, inicio_cita: AHORA })),
    ).toEqual({ code: '23505', constraint: 'uq_alertas_riesgo_alto' });
    await expect(
      insertarAlerta({ ...riesgo, inicio_cita: new Date('2026-12-30') }),
    ).resolves.toBeDefined();
  });

  it('5. con alertas, vuelve a bajar y a subir; el down no se niega y las pierde', async () => {
    // Arrange — hay alertas de 4b y 4d
    const contar = async (): Promise<number> => {
      const [{ n }] = await base.query<{ n: number }[]>(
        'SELECT count(*)::int AS n FROM alertas',
      );
      return n;
    };
    expect(await contar()).toBeGreaterThan(0);

    // Act — ⚠️ documentado en la migración
    await base.undoLastMigration();
    expect(await tablaExiste()).toBe(false);
    await base.runMigrations({ transaction: 'all' });

    // Assert
    expect(await ultimaEjecutada()).toBe(US_05);
    expect(await contar()).toBe(0);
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
        SolicitudCitaOrmEntity,
        AlertaOrmEntity,
      ],
      migrations: [],
      synchronize: true,
      dropSchema: true,
    });
    await sincronizada.initialize();

    try {
      // Act
      const forma = await formaDe(sincronizada);

      // Assert — salvo dos diferencias conocidas del proyecto: el default del
      // id (`uuid_generate_v4()`) y el orden DESC, que `@Index` no admite.
      expect({
        ...forma.columnas,
        id: 'uuid NOT NULL DEFAULT gen_random_uuid()',
      }).toEqual(formaMigrada.columnas);
      expect(forma.restricciones).toEqual(formaMigrada.restricciones);
      expect(forma.indices).toEqual(
        Object.fromEntries(
          Object.entries(formaMigrada.indices).map(([nombre, def]) => [
            nombre,
            def.replace(/ DESC/g, ''),
          ]),
        ),
      );
    } finally {
      await sincronizada.destroy();
    }
  });
});

describe('Migración de US-05, entrega 2, contra PostgreSQL (integration)', () => {
  const TABLAS = ['alertas_dispositivos', 'alertas_envios'] as const;

  let base: DataSource;
  let migradas: Record<string, FormaTabla>;
  let tenantId: string;
  let usuarioId: string;
  let solicitudId: string;
  let alertaId: string;

  const insertar = async (
    tabla: string,
    campos: Record<string, unknown>,
  ): Promise<string> => {
    const nombres = Object.keys(campos);
    const [{ id }] = await base.query<{ id: string }[]>(
      `INSERT INTO "${tabla}" (${nombres.map((n) => `"${n}"`).join(', ')})
       VALUES (${nombres.map((_n, i) => `$${i + 1}`).join(', ')})
       RETURNING "id"`,
      Object.values(campos),
    );
    return id;
  };

  const insertarAlerta = (): Promise<string> =>
    insertar('alertas', {
      tenant_id: tenantId,
      usuario_id: usuarioId,
      tipo: 'solicitud_recibida',
      evento_id: randomUUID(),
      solicitud_id: solicitudId,
      ocurrida_en: AHORA,
    });

  const insertarDispositivo = (
    extra: Record<string, unknown> = {},
  ): Promise<string> =>
    insertar('alertas_dispositivos', {
      tenant_id: tenantId,
      usuario_id: usuarioId,
      endpoint: `https://push.invalid/${randomUUID()}`,
      clave_p256dh: 'p',
      clave_auth: 'a',
      nombre: 'Chrome en Windows',
      verificado_en: AHORA,
      ...extra,
    });

  /** INSERT de un push pendiente, salvo lo que cambie `extra`. */
  const insertarEnvio = (
    extra: Record<string, unknown> = {},
  ): Promise<string> =>
    insertar('alertas_envios', {
      alerta_id: alertaId,
      canal: 'push',
      proximo_intento_en: AHORA,
      ...extra,
    });

  const contar = async (tabla: string): Promise<number> => {
    const [{ n }] = await base.query<{ n: number }[]>(
      `SELECT count(*)::int AS n FROM "${tabla}"`,
    );
    return n;
  };

  const existentes = async (): Promise<string[]> => {
    const filas = await base.query<{ tablename: string }[]>(
      `SELECT tablename FROM pg_tables
        WHERE schemaname = 'public' AND tablename LIKE 'alertas%'
        ORDER BY tablename`,
    );
    return filas.map((f) => f.tablename);
  };

  beforeAll(async () => {
    base = new DataSource({
      ...(typeOrmTestConfig as DataSourceOptions),
      entities: [],
      migrations: migracionesHasta('1750000027000'),
      synchronize: false,
      dropSchema: true,
    });
    await base.initialize();
  });

  afterAll(async () => {
    // El paso 6 la cierra para crear el esquema con `synchronize`.
    if (base?.isInitialized) await base.destroy();
  });

  it('1. sube todo el historial (28) en un solo lote sobre un esquema vacío', async () => {
    const corridas = await base.runMigrations({ transaction: 'all' });

    expect(corridas).toHaveLength(28);
    expect(corridas.at(-1)?.name).toBe(US_05_PUSH);
    migradas = Object.fromEntries(
      await Promise.all(
        TABLAS.map(async (tabla) => [tabla, await formaDe(base, tabla)]),
      ),
    ) as Record<string, FormaTabla>;
  });

  it('2a. columnas, tipos, nulabilidad y default', () => {
    const fecha = 'timestamp with time zone';

    expect(migradas.alertas_dispositivos.columnas).toEqual({
      id: 'uuid NOT NULL DEFAULT gen_random_uuid()',
      tenant_id: 'uuid NOT NULL',
      usuario_id: 'uuid NOT NULL',
      endpoint: 'character varying(2048) NOT NULL',
      clave_p256dh: 'character varying(255) NOT NULL',
      clave_auth: 'character varying(255) NOT NULL',
      nombre: 'character varying(60) NOT NULL',
      verificado_en: `${fecha} NOT NULL`,
      creado_en: `${fecha} NOT NULL DEFAULT now()`,
    });
    expect(migradas.alertas_envios.columnas).toEqual({
      id: 'uuid NOT NULL DEFAULT gen_random_uuid()',
      alerta_id: 'uuid NOT NULL',
      canal: 'character varying(10) NOT NULL',
      dispositivo_id: 'uuid',
      estado: `character varying(20) NOT NULL DEFAULT 'pendiente'::character varying`,
      intentos: 'integer NOT NULL DEFAULT 0',
      proximo_intento_en: fecha,
      ultimo_error: 'character varying(64)',
      recibido_en: fecha,
      creado_en: `${fecha} NOT NULL DEFAULT now()`,
      actualizado_en: `${fecha} NOT NULL DEFAULT now()`,
    });
  });

  it('2b. restricciones: el envío se va con su alerta y sobrevive a su dispositivo', () => {
    const fk = (columna: string, tabla: string, alBorrar: string): string =>
      `FOREIGN KEY (${columna}) REFERENCES ${tabla}(id) ON UPDATE CASCADE ON DELETE ${alBorrar}`;
    const check = expect.stringMatching(/^CHECK/) as string;

    expect(migradas.alertas_dispositivos.restricciones).toEqual({
      PK_alertas_dispositivos: 'PRIMARY KEY (id)',
      uq_alertas_dispositivos_endpoint: 'UNIQUE (endpoint)',
      FK_alertas_dispositivos_tenant: fk('tenant_id', 'tenants', 'RESTRICT'),
      FK_alertas_dispositivos_usuario: fk('usuario_id', 'usuarios', 'RESTRICT'),
    });
    // Los CHECK se prueban por su efecto (4b).
    expect(migradas.alertas_envios.restricciones).toEqual({
      PK_alertas_envios: 'PRIMARY KEY (id)',
      uq_alertas_envios_dispositivo: 'UNIQUE (alerta_id, dispositivo_id)',
      FK_alertas_envios_alerta: fk('alerta_id', 'alertas', 'CASCADE'),
      FK_alertas_envios_dispositivo: fk(
        'dispositivo_id',
        'alertas_dispositivos',
        'SET NULL',
      ),
      CHK_alertas_envios_canal: check,
      CHK_alertas_envios_estado: check,
      CHK_alertas_envios_proximo_intento: check,
    });
  });

  it('2c. índices y sus predicados', () => {
    const dispositivos = migradas.alertas_dispositivos.indices;
    const envios = migradas.alertas_envios.indices;

    expect(Object.keys(dispositivos).sort()).toEqual([
      'PK_alertas_dispositivos',
      'idx_alertas_dispositivos_usuario',
      'uq_alertas_dispositivos_endpoint',
    ]);
    expect(dispositivos.idx_alertas_dispositivos_usuario).toMatch(
      /\(usuario_id, verificado_en\)$/,
    );
    expect(Object.keys(envios).sort()).toEqual([
      'PK_alertas_envios',
      'idx_alertas_envios_dispositivo',
      'idx_alertas_envios_pendientes',
      'uq_alertas_envios_correo',
      'uq_alertas_envios_dispositivo',
    ]);
    expect(envios.idx_alertas_envios_pendientes).toMatch(
      /\(canal, proximo_intento_en\) WHERE .*'pendiente'/,
    );
    expect(envios.uq_alertas_envios_correo).toMatch(
      /^CREATE UNIQUE INDEX .*\(alerta_id\) WHERE .*'correo'/,
    );
    expect(envios.idx_alertas_envios_dispositivo).toMatch(
      /\(dispositivo_id\)$/,
    );
  });

  it.each([
    [
      'el reclamo del job',
      'idx_alertas_envios_pendientes',
      `SELECT "id" FROM "alertas_envios"
        WHERE "canal" = 'push' AND "estado" = 'pendiente'
          AND "proximo_intento_en" <= now() AND "id" <> $1
        ORDER BY "proximo_intento_en" LIMIT 1`,
    ],
    [
      'el CASCADE de la purga',
      'uq_alertas_envios_dispositivo',
      'DELETE FROM "alertas_envios" WHERE "alerta_id" = $1',
    ],
    [
      'el SET NULL de un dispositivo',
      'idx_alertas_envios_dispositivo',
      'UPDATE "alertas_envios" SET "dispositivo_id" = NULL WHERE "dispositivo_id" = $1',
    ],
    [
      'los dispositivos del usuario',
      'idx_alertas_dispositivos_usuario',
      `SELECT "id" FROM "alertas_dispositivos"
        WHERE "usuario_id" = $1 ORDER BY "verificado_en" DESC`,
    ],
  ])('2d. %s usa %s, sin ordenar aparte', async (_caso, indice, consulta) => {
    const plan = await base.transaction(async (tx) => {
      await tx.query('SET LOCAL enable_seqscan = off');
      await tx.query('SET LOCAL enable_bitmapscan = off');
      const filas = await tx.query<{ 'QUERY PLAN': string }[]>(
        `EXPLAIN ${consulta}`,
        [randomUUID()],
      );
      return filas.map((f) => f['QUERY PLAN']).join('\n');
    });

    expect(plan).toContain(indice);
    expect(plan).not.toContain('Sort');
  });

  it('3. el down revierte (27 → 26) y deja `alertas`', async () => {
    await base.undoLastMigration();

    expect(await existentes()).toEqual(['alertas']);
  });

  it('4a. con una alerta de antes, vuelve a subir y la conserva', async () => {
    // Arrange
    tenantId = await insertar('tenants', { nombre: 'US-05', slug: 'us05' });
    usuarioId = await insertar('usuarios', {
      email: 'dra@us05.cl',
      password_hash: 'x',
      nombre_completo: 'Dra.',
      tenant_id: tenantId,
    });
    solicitudId = await insertar('solicitudes_cita', {
      tenant_id: tenantId,
      rut: '11111111-1',
      nombre_paciente: 'P',
      telefono: '+56 9 0',
      correo: 'p@us05.cl',
      motivo: 'Control',
      preferencia_horaria: 'Mañana',
    });
    alertaId = await insertarAlerta();

    // Act
    const corridas = await base.runMigrations({ transaction: 'all' });

    // Assert — sin envíos hacia atrás
    expect(corridas.map((m) => m.name)).toEqual([US_05_PUSH]);
    expect(await contar('alertas')).toBe(1);
    expect(await contar('alertas_envios')).toBe(0);
  });

  it('4b. los CHECK: canal, estado y próximo intento de un pendiente', async () => {
    for (const estado of ['enviado', 'fallido', 'omitido']) {
      await expect(
        insertarEnvio({ estado, proximo_intento_en: null }),
      ).resolves.toBeDefined();
    }

    for (const [extra, constraint] of [
      [{ canal: 'sms' }, 'CHK_alertas_envios_canal'],
      [{ estado: 'recibido' }, 'CHK_alertas_envios_estado'],
      [{ proximo_intento_en: null }, 'CHK_alertas_envios_proximo_intento'],
    ] as const) {
      expect(await errorDe(insertarEnvio(extra))).toEqual({
        code: '23514',
        constraint,
      });
    }
  });

  it('4c. las FK', async () => {
    const inexistente = randomUUID();
    for (const [promesa, constraint] of [
      [
        insertarDispositivo({ tenant_id: inexistente }),
        'FK_alertas_dispositivos_tenant',
      ],
      [
        insertarDispositivo({ usuario_id: inexistente }),
        'FK_alertas_dispositivos_usuario',
      ],
      [insertarEnvio({ alerta_id: inexistente }), 'FK_alertas_envios_alerta'],
      [
        insertarEnvio({ dispositivo_id: inexistente }),
        'FK_alertas_envios_dispositivo',
      ],
    ] as const) {
      expect(await errorDe(promesa)).toEqual({ code: '23503', constraint });
    }
  });

  it('4d. las únicas: un push por alerta y dispositivo, y un correo por alerta', async () => {
    const endpoint = 'https://push.invalid/repetido';
    const dispositivo_id = await insertarDispositivo({ endpoint });
    expect(await errorDe(insertarDispositivo({ endpoint }))).toEqual({
      code: '23505',
      constraint: 'uq_alertas_dispositivos_endpoint',
    });

    await insertarEnvio({ dispositivo_id });
    expect(await errorDe(insertarEnvio({ dispositivo_id }))).toEqual({
      code: '23505',
      constraint: 'uq_alertas_envios_dispositivo',
    });

    // El correo no lleva dispositivo y convive con los push de la alerta
    await insertarEnvio({ canal: 'correo' });
    expect(await errorDe(insertarEnvio({ canal: 'correo' }))).toEqual({
      code: '23505',
      constraint: 'uq_alertas_envios_correo',
    });
  });

  it('5. con datos, vuelve a bajar y a subir; pierde dispositivos y envíos, no alertas', async () => {
    // Arrange — hay filas de 4b y 4d
    for (const tabla of TABLAS) expect(await contar(tabla)).toBeGreaterThan(0);

    // Act — ⚠️ documentado en la migración
    await base.undoLastMigration();
    expect(await existentes()).toEqual(['alertas']);
    await base.runMigrations({ transaction: 'all' });

    // Assert
    expect(await existentes()).toEqual(['alertas', ...TABLAS]);
    for (const tabla of TABLAS) expect(await contar(tabla)).toBe(0);
    expect(await contar('alertas')).toBe(1);
  });

  it('6. con synchronize (entidades), las tablas quedan igual que con la migración', async () => {
    // Arrange
    await base.destroy();
    const sincronizada = new DataSource({
      ...(typeOrmTestConfig as DataSourceOptions),
      entities: [
        TenantOrmEntity,
        UsuarioOrmEntity,
        PacienteOrmEntity,
        CitaOrmEntity,
        SolicitudCitaOrmEntity,
        AlertaOrmEntity,
        DispositivoAlertaOrmEntity,
        EnvioAlertaOrmEntity,
      ],
      migrations: [],
      synchronize: true,
      dropSchema: true,
    });
    await sincronizada.initialize();

    try {
      for (const tabla of TABLAS) {
        // Act
        const forma = await formaDe(sincronizada, tabla);

        // Assert — salvo el default del id (`uuid_generate_v4()`), como en 1a
        expect({
          ...forma,
          columnas: {
            ...forma.columnas,
            id: 'uuid NOT NULL DEFAULT gen_random_uuid()',
          },
        }).toEqual(migradas[tabla]);
      }
    } finally {
      await sincronizada.destroy();
    }
  });
});
