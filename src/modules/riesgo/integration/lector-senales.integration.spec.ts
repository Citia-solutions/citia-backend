import { join } from 'node:path';

import { DataSource, DataSourceOptions, EntityManager } from 'typeorm';

import { typeOrmTestConfig } from '../../../../test/typeorm-test.config';
import { SenalesCita } from '../domain/senales-cita';
import { SqlLectorSenales } from '../infrastructure/persistence/sql-lector-senales';

/**
 * `SqlLectorSenales` contra PostgreSQL real, sobre el esquema de las
 * MIGRACIONES (ADR-17 regla 7: "contra el esquema real, condición por
 * condición"), no el de `synchronize`: así los enums de `citas` y
 * `cambios_cita` tienen los nombres de producción y el `::text` se prueba de
 * verdad.
 *
 * Cada señal con datos reales (plan US-07.02, Definición de Terminado):
 *  - la reserva: último `creada|reagendada`; sin cambios → `citas.creado_en`;
 *  - los reagendamientos pedidos por el paciente (paciente, profesional y
 *    vacío; una cancelación pedida por el paciente no cuenta);
 *  - los recordatorios de la hora vigente y no los de la anterior, en orden,
 *    con su estado, motivo y entrega;
 *  - la última apertura entre dos versiones del enlace;
 *  - los filtros: profesional, tenant, rango `[desde, hasta)`, `inicio > ahora`
 *    y solo `pendiente|confirmada`;
 *  - aislamiento: las filas de otro tenant colgadas de la misma cita no
 *    cuentan (defensa en profundidad en cada `LATERAL`);
 *  - `proximas` barre todos los tenants, respeta `(ahora, hasta]` y el límite.
 *
 * Las filas se insertan con SQL a mano (este módulo no importa `cita` ni
 * `recordatorio`). Los instantes son fijos.
 *
 * ⚠️ REQUIERE PostgreSQL real (vars TEST_DB_*). Borra el esquema de la base
 * de test al empezar (`dropSchema`). Corre con `npm run test:integration`.
 */

const MIGRACIONES = join(__dirname, '../../../database/migrations/*.ts')
  // El patrón es un glob: en Windows, la barra invertida sería un escape.
  .replace(/\\/g, '/');

const MINUTO = 60_000;
const HORA = 60 * MINUTO;
const DIA = 24 * HORA;

// Miércoles 2 de diciembre de 2026, 09:00 en Chile (UTC-3).
const AHORA = new Date('2026-12-02T12:00:00.000Z');
// Jueves 3, 10:00 en Chile.
const INICIO = new Date('2026-12-03T13:00:00.000Z');
const DESDE = new Date('2026-12-02T03:00:00.000Z');
const HASTA = new Date('2026-12-04T03:00:00.000Z');

const masMs = (fecha: Date, ms: number): Date => new Date(fecha.getTime() + ms);

interface Organizacion {
  tenantId: string;
  profesionalId: string;
  otroProfesionalId: string;
  atendidoId: string;
}

interface Cita {
  org?: 'a' | 'b';
  profesional?: 'uno' | 'otro';
  inicio?: Date;
  estado?: string;
  creadoEn?: Date;
}

interface Recordatorio {
  estado: string;
  motivo?: string | null;
  inicioCita?: Date;
  antelacionMin?: number;
  entregadoEn?: Date | null;
  /** Por defecto, el de la cita. */
  org?: 'a' | 'b';
}

describe('SqlLectorSenales contra PostgreSQL (integration)', () => {
  let base: DataSource;
  let lector: SqlLectorSenales;
  let a: Organizacion;
  let b: Organizacion;

  const org = (cual: 'a' | 'b' = 'a'): Organizacion => (cual === 'a' ? a : b);

  const crearOrganizacion = async (slug: string): Promise<Organizacion> => {
    const [{ id: tenantId }] = await base.query<{ id: string }[]>(
      `INSERT INTO tenants (nombre, slug) VALUES ($1, $1) RETURNING id::text AS id`,
      [slug],
    );
    const profesional = async (n: string) => {
      const [{ id }] = await base.query<{ id: string }[]>(
        `INSERT INTO usuarios (email, password_hash, nombre_completo, tenant_id)
         VALUES ($1, 'x', 'Dra.', $2) RETURNING id::text AS id`,
        [`${n}@${slug}.cl`, tenantId],
      );
      return id;
    };
    const profesionalId = await profesional('uno');
    const otroProfesionalId = await profesional('otro');
    const [{ id: atendidoId }] = await base.query<{ id: string }[]>(
      `INSERT INTO pacientes (nombre, telefono, tenant_id)
       VALUES ('P', '+56 9 0', $1) RETURNING id::text AS id`,
      [tenantId],
    );
    return { tenantId, profesionalId, otroProfesionalId, atendidoId };
  };

  const insertarCita = async (c: Cita = {}): Promise<string> => {
    const o = org(c.org);
    const [{ id }] = await base.query<{ id: string }[]>(
      `INSERT INTO citas
         (inicio, duracion_min, tipo_consulta, estado, tenant_id, paciente_id, usuario_id, creado_en)
       VALUES ($1, 45, 'Control', $2, $3, $4, $5, $6)
       RETURNING id::text AS id`,
      [
        c.inicio ?? INICIO,
        c.estado ?? 'pendiente',
        o.tenantId,
        o.atendidoId,
        c.profesional === 'otro' ? o.otroProfesionalId : o.profesionalId,
        c.creadoEn ?? masMs(AHORA, -3 * DIA),
      ],
    );
    return id;
  };

  const insertarCambio = (
    citaId: string,
    tipo: string,
    ocurridoEn: Date,
    extra: {
      actor?: string;
      pedidoPor?: string | null;
      org?: 'a' | 'b';
    } = {},
  ): Promise<unknown> =>
    base.query(
      `INSERT INTO cambios_cita (cita_id, tenant_id, tipo, actor_tipo, pedido_por, ocurrido_en)
       VALUES ($1, $2, $3, $4, $5, $6)`,
      [
        citaId,
        org(extra.org).tenantId,
        tipo,
        extra.actor ?? 'profesional',
        extra.pedidoPor ?? null,
        ocurridoEn,
      ],
    );

  const insertarRecordatorio = (
    citaId: string,
    r: Recordatorio,
  ): Promise<unknown> => {
    const inicioCita = r.inicioCita ?? INICIO;
    const antelacion = r.antelacionMin ?? 1440;
    const programadoPara = masMs(inicioCita, -antelacion * MINUTO);
    return base.query(
      `INSERT INTO recordatorios
         (tenant_id, cita_id, canal, antelacion_min, inicio_cita, programado_para,
          vence_en, estado, motivo, proximo_intento_en, entregado_en)
       VALUES ($1, $2, 'email', $3, $4, $5, $4, $6, $7, $5, $8)`,
      [
        org(r.org).tenantId,
        citaId,
        antelacion,
        inicioCita,
        programadoPara,
        r.estado,
        r.motivo ?? null,
        r.entregadoEn ?? null,
      ],
    );
  };

  /** Una versión del enlace. Las anteriores a la vigente quedan revocadas. */
  const insertarEnlace = (
    citaId: string,
    version: number,
    primeraApertura: Date | null,
    extra: { revocado?: boolean; org?: 'a' | 'b' } = {},
  ): Promise<unknown> =>
    base.query(
      `INSERT INTO enlaces_cita
         (cita_id, tenant_id, version, token_hash, revocado_en, motivo_revocacion, primera_apertura_en)
       VALUES ($1, $2, $3, $4, $5, $6, $7)`,
      [
        citaId,
        org(extra.org).tenantId,
        version,
        `${version}${extra.org ?? 'a'}`.padEnd(64, 'f').slice(0, 64),
        extra.revocado ? masMs(AHORA, -DIA) : null,
        extra.revocado ? 'invalidado' : null,
        primeraApertura,
      ],
    );

  const delProfesional = (
    cual: 'a' | 'b' = 'a',
    desde = DESDE,
    hasta = HASTA,
    ahora = AHORA,
  ): Promise<SenalesCita[]> =>
    lector.delProfesional(
      org(cual).tenantId,
      org(cual).profesionalId,
      desde,
      hasta,
      ahora,
    );

  const unaSola = async (citaId: string): Promise<SenalesCita> => {
    const senales = (await delProfesional()).filter((s) => s.citaId === citaId);
    expect(senales).toHaveLength(1);
    return senales[0];
  };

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
    lector = new SqlLectorSenales(base);
    a = await crearOrganizacion('clinica-a');
    b = await crearOrganizacion('clinica-b');
  });

  afterAll(async () => {
    await base?.destroy();
  });

  beforeEach(async () => {
    await base.query(
      'TRUNCATE evaluaciones_riesgo, cambios_cita, recordatorios, enlaces_cita, citas CASCADE',
    );
  });

  it('el esquema es el de las migraciones, con la de US-07.02', async () => {
    // Aplicada, no 'la última': otras migraciones vienen después.
    const aplicadas = await base.query<{ name: string }[]>(
      'SELECT name FROM migrations',
    );
    expect(aplicadas.map((m) => m.name)).toContain(
      'CreateEvaluacionesRiesgo1750000024000',
    );
  });

  describe('reservadaEn', () => {
    it('es el último cambio creada o reagendada (no los otros tipos)', async () => {
      // Arrange
      const citaId = await insertarCita();
      const reagendada = masMs(AHORA, -2 * DIA);
      await insertarCambio(citaId, 'creada', masMs(AHORA, -10 * DIA));
      await insertarCambio(citaId, 'reagendada', masMs(AHORA, -5 * DIA));
      await insertarCambio(citaId, 'reagendada', reagendada);
      await insertarCambio(citaId, 'editada', masMs(AHORA, -DIA));
      await insertarCambio(citaId, 'confirmada', masMs(AHORA, -HORA), {
        actor: 'paciente',
      });

      // Act
      const senales = await unaSola(citaId);

      // Assert
      expect(senales.reservadaEn).toEqual(reagendada);
    });

    it('sin cambios creada|reagendada (citas anteriores a la bitácora) es citas.creado_en', async () => {
      // Arrange
      const creadoEn = masMs(AHORA, -20 * DIA);
      const citaId = await insertarCita({ creadoEn });
      await insertarCambio(citaId, 'editada', masMs(AHORA, -DIA));

      // Act
      const senales = await unaSola(citaId);

      // Assert
      expect(senales.reservadaEn).toEqual(creadoEn);
    });

    it('un cambio creada de OTRO tenant colgado de la cita no cuenta', async () => {
      // Arrange
      const creadoEn = masMs(AHORA, -20 * DIA);
      const citaId = await insertarCita({ creadoEn });
      await insertarCambio(citaId, 'creada', masMs(AHORA, -DIA), { org: 'b' });

      // Act / Assert
      expect((await unaSola(citaId)).reservadaEn).toEqual(creadoEn);
    });
  });

  describe('reagendamientosPedidosPorPaciente', () => {
    it('cuenta solo los reagendada con pedido_por = paciente', async () => {
      // Arrange
      const citaId = await insertarCita();
      const t = (h: number) => masMs(AHORA, -h * HORA);
      // Dos del paciente (uno por su enlace, otro por teléfono)
      await insertarCambio(citaId, 'reagendada', t(50), {
        actor: 'paciente',
        pedidoPor: 'paciente',
      });
      await insertarCambio(citaId, 'reagendada', t(40), {
        pedidoPor: 'paciente',
      });
      // No cuentan: del profesional, vacío, una cancelación del paciente
      await insertarCambio(citaId, 'reagendada', t(30), {
        pedidoPor: 'profesional',
      });
      await insertarCambio(citaId, 'reagendada', t(20), { pedidoPor: null });
      await insertarCambio(citaId, 'cancelada', t(10), {
        pedidoPor: 'paciente',
      });
      // Ni uno del paciente registrado bajo otro tenant
      await insertarCambio(citaId, 'reagendada', t(5), {
        pedidoPor: 'paciente',
        org: 'b',
      });

      // Act / Assert
      expect((await unaSola(citaId)).reagendamientosPedidosPorPaciente).toBe(2);
    });

    it('es 0 sin cambios', async () => {
      const citaId = await insertarCita();
      expect((await unaSola(citaId)).reagendamientosPedidosPorPaciente).toBe(0);
    });
  });

  describe('recordatoriosHoraVigente', () => {
    it('trae solo los de inicio_cita = inicio vigente, en orden, con estado, motivo y entrega', async () => {
      // Arrange — la cita se reagendó: la hora anterior era el día 2 a las 18:00
      const anterior = masMs(INICIO, -19 * HORA);
      const entregado = masMs(AHORA, -2 * HORA);
      const citaId = await insertarCita();
      await insertarRecordatorio(citaId, {
        estado: 'fallido',
        motivo: 'rebote',
        inicioCita: anterior,
      });
      await insertarRecordatorio(citaId, {
        estado: 'cancelado',
        motivo: 'reprogramado',
        inicioCita: anterior,
        antelacionMin: 120,
      });
      // De la hora vigente: el de 120 min se programa DESPUÉS que el de 1440
      await insertarRecordatorio(citaId, {
        estado: 'programado',
        antelacionMin: 120,
      });
      await insertarRecordatorio(citaId, {
        estado: 'entregado',
        entregadoEn: entregado,
      });

      // Act
      const senales = await unaSola(citaId);

      // Assert
      expect(senales.recordatoriosHoraVigente).toEqual([
        { estado: 'entregado', motivo: null, entregadoEn: entregado },
        { estado: 'programado', motivo: null, entregadoEn: null },
      ]);
    });

    it.each<[string, string | null]>([
      ['fallido', 'rebote'],
      ['fallido', 'vencido'],
      ['omitido', 'limite_tenant'],
      ['omitido', 'fusionado'],
      ['cancelado', 'desactivado'],
      ['enviado', null],
    ])('devuelve %s/%s tal cual', async (estado, motivo) => {
      // Arrange
      const citaId = await insertarCita();
      await insertarRecordatorio(citaId, { estado, motivo });

      // Act / Assert
      expect((await unaSola(citaId)).recordatoriosHoraVigente).toEqual([
        { estado, motivo, entregadoEn: null },
      ]);
    });

    it('es [] sin recordatorios, o si solo hay de otro tenant', async () => {
      // Arrange
      const citaId = await insertarCita();
      await insertarRecordatorio(citaId, {
        estado: 'fallido',
        motivo: 'rebote',
        org: 'b',
      });

      // Act / Assert
      expect((await unaSola(citaId)).recordatoriosHoraVigente).toEqual([]);
    });
  });

  describe('ultimaAperturaEn', () => {
    it('es la mayor primera_apertura_en entre las versiones del enlace', async () => {
      // Arrange
      const citaId = await insertarCita();
      const vieja = masMs(AHORA, -4 * DIA);
      const nueva = masMs(AHORA, -3 * HORA);
      await insertarEnlace(citaId, 1, vieja, { revocado: true });
      await insertarEnlace(citaId, 2, nueva);

      // Act / Assert
      expect((await unaSola(citaId)).ultimaAperturaEn).toEqual(nueva);
    });

    it('la de una versión anterior también vale si la vigente no se abrió (la regla decide contra reservadaEn)', async () => {
      // Arrange
      const citaId = await insertarCita();
      const vieja = masMs(AHORA, -4 * DIA);
      await insertarEnlace(citaId, 1, vieja, { revocado: true });
      await insertarEnlace(citaId, 2, null);

      // Act / Assert
      expect((await unaSola(citaId)).ultimaAperturaEn).toEqual(vieja);
    });

    it('es null sin enlace, sin aperturas, o con una apertura solo de otro tenant', async () => {
      // Arrange
      const sinEnlace = await insertarCita();
      const sinAbrir = await insertarCita({ inicio: masMs(INICIO, HORA) });
      await insertarEnlace(sinAbrir, 1, null);
      await insertarEnlace(sinAbrir, 2, masMs(AHORA, -HORA), {
        revocado: true,
        org: 'b',
      });

      // Act
      const senales = await delProfesional();

      // Assert
      expect(senales.map((s) => [s.citaId, s.ultimaAperturaEn])).toEqual([
        [sinEnlace, null],
        [sinAbrir, null],
      ]);
    });
  });

  describe('delProfesional: qué citas trae', () => {
    it('una cita sin nada más trae todas sus señales en blanco', async () => {
      // Arrange
      const creadoEn = masMs(AHORA, -DIA);
      const citaId = await insertarCita({ creadoEn });

      // Act / Assert
      expect(await delProfesional()).toEqual([
        {
          citaId,
          tenantId: a.tenantId,
          usuarioId: a.profesionalId,
          inicio: INICIO,
          estado: 'pendiente',
          reservadaEn: creadoEn,
          reagendamientosPedidosPorPaciente: 0,
          recordatoriosHoraVigente: [],
          ultimaAperturaEn: null,
        },
      ]);
    });

    it('solo pendiente y confirmada', async () => {
      // Arrange
      const ids: Record<string, string> = {};
      let minuto = 0;
      for (const estado of [
        'pendiente',
        'confirmada',
        'cancelada',
        'asistio',
        'no_asistio',
        'ghosting',
      ]) {
        ids[estado] = await insertarCita({
          estado,
          inicio: masMs(INICIO, (minuto += 30) * MINUTO),
        });
      }

      // Act
      const senales = await delProfesional();

      // Assert
      expect(senales.map((s) => [s.citaId, s.estado])).toEqual([
        [ids.pendiente, 'pendiente'],
        [ids.confirmada, 'confirmada'],
      ]);
    });

    it('[desde, hasta) e inicio > ahora, ordenadas por inicio', async () => {
      // Arrange
      const enDesde = new Date('2026-12-02T15:00:00.000Z');
      const desde = enDesde;
      const hasta = masMs(INICIO, HORA);
      const ids = {
        enAhora: await insertarCita({ inicio: AHORA }),
        recienPasada: await insertarCita({ inicio: masMs(AHORA, -1) }),
        justoDespues: await insertarCita({ inicio: masMs(AHORA, 1) }),
        enDesde: await insertarCita({ inicio: enDesde }),
        antesDeDesde: await insertarCita({ inicio: masMs(enDesde, -1) }),
        ultima: await insertarCita({ inicio: masMs(hasta, -1) }),
        enHasta: await insertarCita({ inicio: hasta }),
        medio: await insertarCita({ inicio: INICIO }),
      };

      // Act — con desde = AHORA − 1 h: el piso lo pone `ahora`
      const conAhora = await delProfesional(
        'a',
        masMs(AHORA, -HORA),
        hasta,
        AHORA,
      );
      // Act — con desde en la tarde: el piso lo pone `desde`
      const conDesde = await delProfesional('a', desde, hasta, AHORA);

      // Assert
      expect(conAhora.map((s) => s.citaId)).toEqual([
        ids.justoDespues,
        ids.antesDeDesde,
        ids.enDesde,
        ids.medio,
        ids.ultima,
      ]);
      expect(conDesde.map((s) => s.citaId)).toEqual([
        ids.enDesde,
        ids.medio,
        ids.ultima,
      ]);
    });

    it('solo las del profesional pedido y de su tenant', async () => {
      // Arrange
      const mia = await insertarCita();
      await insertarCita({ profesional: 'otro' });
      const deB = await insertarCita({ org: 'b' });

      // Act
      const deA = await delProfesional('a');
      const soloB = await delProfesional('b');
      // El profesional de A con el tenant de B: nada
      const cruzado = await lector.delProfesional(
        b.tenantId,
        a.profesionalId,
        DESDE,
        HASTA,
        AHORA,
      );

      // Assert
      expect(deA.map((s) => s.citaId)).toEqual([mia]);
      expect(soloB.map((s) => [s.citaId, s.tenantId])).toEqual([
        [deB, b.tenantId],
      ]);
      expect(cruzado).toEqual([]);
    });

    it('lee igual dentro de una transacción', async () => {
      // Arrange
      const citaId = await insertarCita();

      // Act
      const senales = await base.transaction((tx: EntityManager) =>
        lector.delProfesional(
          a.tenantId,
          a.profesionalId,
          DESDE,
          HASTA,
          AHORA,
          tx,
        ),
      );

      // Assert
      expect(senales.map((s) => s.citaId)).toEqual([citaId]);
    });
  });

  describe('proximas (barrido global)', () => {
    it('barre todos los tenants y profesionales con ahora < inicio ≤ hasta, vigentes, por inicio', async () => {
      // Arrange
      const hasta = masMs(AHORA, 7 * DIA);
      const ids = {
        a1: await insertarCita({ inicio: masMs(AHORA, HORA) }),
        b1: await insertarCita({ org: 'b', inicio: masMs(AHORA, 2 * HORA) }),
        otro: await insertarCita({
          profesional: 'otro',
          inicio: masMs(AHORA, 3 * HORA),
          estado: 'confirmada',
        }),
        enHasta: await insertarCita({ org: 'b', inicio: hasta }),
      };
      await insertarCita({ inicio: AHORA });
      await insertarCita({ inicio: masMs(hasta, 1) });
      await insertarCita({ inicio: masMs(AHORA, HORA), estado: 'cancelada' });

      // Act
      const senales = await base.transaction((tx: EntityManager) =>
        lector.proximas(AHORA, hasta, 2000, tx),
      );

      // Assert
      expect(senales.map((s) => [s.citaId, s.tenantId])).toEqual([
        [ids.a1, a.tenantId],
        [ids.b1, b.tenantId],
        [ids.otro, a.tenantId],
        [ids.enHasta, b.tenantId],
      ]);
    });

    it('respeta el límite (las primeras por inicio)', async () => {
      // Arrange
      const primera = await insertarCita({ inicio: masMs(AHORA, HORA) });
      const segunda = await insertarCita({
        org: 'b',
        inicio: masMs(AHORA, 2 * HORA),
      });
      await insertarCita({ inicio: masMs(AHORA, 3 * HORA) });

      // Act
      const senales = await lector.proximas(AHORA, masMs(AHORA, DIA), 2);

      // Assert
      expect(senales.map((s) => s.citaId)).toEqual([primera, segunda]);
    });

    it('trae las mismas señales que delProfesional', async () => {
      // Arrange
      const citaId = await insertarCita();
      await insertarCambio(citaId, 'creada', masMs(AHORA, -DIA));
      await insertarRecordatorio(citaId, {
        estado: 'entregado',
        entregadoEn: masMs(AHORA, -HORA),
      });
      await insertarEnlace(citaId, 1, masMs(AHORA, -MINUTO));

      // Act
      const [global] = await lector.proximas(AHORA, HASTA, 10);

      // Assert
      expect(global).toEqual(await unaSola(citaId));
    });
  });
});
