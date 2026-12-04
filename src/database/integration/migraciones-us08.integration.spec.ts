import { DataSource, DataSourceOptions } from 'typeorm';

import { typeOrmTestConfig } from '../../../test/typeorm-test.config';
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

/**
 * Migración de US-08 (1750000023000, DT-47) contra PostgreSQL real. El resto
 * de las pruebas de integración crean el esquema con `synchronize` (desde las
 * entidades): el SQL de las migraciones solo se prueba aquí. Mismo patrón que
 * `migraciones-us10.integration.spec.ts`.
 *
 *  1. Todo el historial (23) sube en UN lote con `transaction: 'all'` (como
 *     `migration:run` y el `entrypoint.sh`).
 *  2. `cambios_cita.ocurrido_en` queda `TIMESTAMPTZ NOT NULL DEFAULT
 *     clock_timestamp()`, y dos cambios escritos en la MISMA transacción
 *     quedan con instantes distintos y en el orden de escritura.
 *  3. Las filas de antes de la migración no se tocan (P10: no se reparan).
 *  4. El `down` vuelve a `now()` (dos cambios de una transacción vuelven a
 *     empatar) y la migración sube otra vez.
 *
 * Los pasos dependen del anterior: corren en orden, en un solo `describe`.
 *
 * ⚠️ REQUIERE PostgreSQL real (vars TEST_DB_*). Borra el esquema de
 * `citia_test` al empezar (`dropSchema`). Corre con `npm run test:integration`.
 */

const ANTERIORES = [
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
];

const MIGRACIONES = [...ANTERIORES, ClockTimestampEnCambiosCita1750000023000];

const US_08 = 'ClockTimestampEnCambiosCita1750000023000';

// Una fila de la bitácora de ANTES de la migración, con su hora fija.
const OCURRIDO_ANTES = '2026-11-20T15:00:00.000Z';

interface Columna {
  nula: string;
  defecto: string | null;
  tipo: string;
}

describe('Migración de US-08 contra PostgreSQL (integration)', () => {
  let base: DataSource;

  let tenantId: string;
  let citaId: string;
  let cambioViejoId: string;

  const columnaOcurridoEn = async (): Promise<Columna> => {
    const [fila] = await base.query<Columna[]>(
      `SELECT is_nullable AS nula, column_default AS defecto, data_type AS tipo
         FROM information_schema.columns
        WHERE table_schema = 'public'
          AND table_name = 'cambios_cita'
          AND column_name = 'ocurrido_en'`,
    );
    return fila;
  };

  const ejecutadas = async (): Promise<string[]> => {
    const filas = await base.query<{ name: string }[]>(
      'SELECT name FROM migrations ORDER BY timestamp',
    );
    return filas.map((f) => f.name);
  };

  /**
   * Escribe DOS cambios de la cita en UNA transacción, sin mandar
   * `ocurrido_en` (como el adaptador), con una pausa entre los dos, y devuelve
   * sus instantes en el orden de escritura.
   */
  const dosCambiosEnUnaTransaccion = (): Promise<[Date, Date]> =>
    base.transaction(async (tx) => {
      const insertar = async (tipo: string): Promise<Date> => {
        const [{ ocurridoEn }] = await tx.query<{ ocurridoEn: Date }[]>(
          `INSERT INTO cambios_cita (cita_id, tenant_id, tipo, actor_tipo)
           VALUES ($1, $2, $3, 'profesional')
           RETURNING ocurrido_en AS "ocurridoEn"`,
          [citaId, tenantId, tipo],
        );
        return ocurridoEn;
      };
      const primero = await insertar('confirmada');
      // Un milisegundo de verdad entre las dos escrituras: con `now()`
      // seguirían empatadas; con `clock_timestamp()`, no.
      await tx.query('SELECT pg_sleep(0.005)');
      const segundo = await insertar('reagendada');
      return [primero, segundo];
    });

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
    await base?.destroy();
  });

  it('1. sube todo el historial (23) en un solo lote (transaction "all") sobre un esquema vacío', async () => {
    // Act
    const corridas = await base.runMigrations({ transaction: 'all' });

    // Assert
    expect(corridas.map((m) => m.name)).toEqual(
      MIGRACIONES.map((M) => new M().name),
    );
    expect(corridas.map((m) => m.name).at(-1)).toBe(US_08);
  });

  it('2a. cambios_cita.ocurrido_en: TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp()', async () => {
    expect(await columnaOcurridoEn()).toEqual({
      nula: 'NO',
      defecto: 'clock_timestamp()',
      tipo: 'timestamp with time zone',
    });
  });

  it('2b. dos cambios en la misma transacción quedan con instantes distintos y en el orden de escritura', async () => {
    // Arrange
    [{ id: tenantId }] = await base.query<{ id: string }[]>(
      `INSERT INTO tenants (nombre, slug) VALUES ('Clínica US-08', 'clinica-us08')
       RETURNING id::text AS id`,
    );
    const [{ id: usuarioId }] = await base.query<{ id: string }[]>(
      `INSERT INTO usuarios (email, password_hash, nombre_completo, rol, tenant_id)
       VALUES ('dra@us08.cl', 'x', 'Dra. US-08', 'ADMINISTRADOR', $1)
       RETURNING id::text AS id`,
      [tenantId],
    );
    const [{ id: pacienteId }] = await base.query<{ id: string }[]>(
      `INSERT INTO pacientes (nombre, telefono, tenant_id)
       VALUES ('Paciente US-08', '+56 9 0000 0000', $1)
       RETURNING id::text AS id`,
      [tenantId],
    );
    [{ id: citaId }] = await base.query<{ id: string }[]>(
      `INSERT INTO citas (inicio, duracion_min, tipo_consulta, tenant_id, paciente_id, usuario_id)
       VALUES ('2026-12-10T13:00:00Z', 45, 'Control', $1, $2, $3)
       RETURNING id::text AS id`,
      [tenantId, pacienteId, usuarioId],
    );

    // Act
    const [primero, segundo] = await dosCambiosEnUnaTransaccion();

    // Assert
    expect(segundo.getTime()).toBeGreaterThan(primero.getTime());
    // Y el orden de la bitácora (`ocurrido_en`) es el de escritura.
    const tipos = await base.query<{ tipo: string }[]>(
      `SELECT tipo::text AS tipo FROM cambios_cita
        WHERE cita_id = $1 ORDER BY ocurrido_en, id`,
      [citaId],
    );
    expect(tipos.map((t) => t.tipo)).toEqual(['confirmada', 'reagendada']);
  });

  it('3. el down vuelve a now(): dos cambios de una transacción vuelven a empatar', async () => {
    // Arrange — una fila "vieja" con su hora fija
    [{ id: cambioViejoId }] = await base.query<{ id: string }[]>(
      `INSERT INTO cambios_cita (cita_id, tenant_id, tipo, actor_tipo, ocurrido_en)
       VALUES ($1, $2, 'editada', 'profesional', $3)
       RETURNING id::text AS id`,
      [citaId, tenantId, OCURRIDO_ANTES],
    );

    // Act
    await base.undoLastMigration();

    // Assert
    expect((await ejecutadas()).at(-1)).toBe(
      'AddTerminosVersionASolicitudesCita1750000022000',
    );
    expect(await columnaOcurridoEn()).toEqual({
      nula: 'NO',
      defecto: 'now()',
      tipo: 'timestamp with time zone',
    });
    const [primero, segundo] = await dosCambiosEnUnaTransaccion();
    expect(segundo.getTime()).toBe(primero.getTime());
  });

  it('4. sube otra vez en un lote, sin tocar las filas existentes (no repara la bitácora)', async () => {
    // Arrange
    const antes = await base.query<{ id: string; ocurridoEn: Date }[]>(
      `SELECT id::text AS id, ocurrido_en AS "ocurridoEn"
         FROM cambios_cita ORDER BY id`,
    );

    // Act
    const corridas = await base.runMigrations({ transaction: 'all' });

    // Assert
    expect(corridas.map((m) => m.name)).toEqual([US_08]);
    expect(await ejecutadas()).toEqual(MIGRACIONES.map((M) => new M().name));
    expect((await columnaOcurridoEn()).defecto).toBe('clock_timestamp()');
    const despues = await base.query<{ id: string; ocurridoEn: Date }[]>(
      `SELECT id::text AS id, ocurrido_en AS "ocurridoEn"
         FROM cambios_cita ORDER BY id`,
    );
    expect(despues).toEqual(antes);
    expect(
      despues.find((f) => f.id === cambioViejoId)?.ocurridoEn.toISOString(),
    ).toBe(OCURRIDO_ANTES);
    // Y vuelve a separar los cambios de una transacción.
    const [primero, segundo] = await dosCambiosEnUnaTransaccion();
    expect(segundo.getTime()).toBeGreaterThan(primero.getTime());
  });
});
