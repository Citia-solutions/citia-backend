import { ConfigService } from '@nestjs/config';
import { DataSource, DataSourceOptions } from 'typeorm';

import { typeOrmTestConfig } from '../../../../test/typeorm-test.config';
import { AceptacionTerminosOrmEntity } from '../../paciente/infrastructure/persistence/aceptacion-terminos.orm-entity';
import { PacienteOrmEntity } from '../../paciente/infrastructure/persistence/paciente.orm-entity';
import { TenantOrmEntity } from '../../tenant/infrastructure/persistence/tenant.orm-entity';
import { RolUsuario } from '../../usuario/domain/usuario.entity';
import { UsuarioOrmEntity } from '../../usuario/infrastructure/persistence/usuario.orm-entity';
import {
  ActorCambio,
  CambioCita,
  TipoCambio,
} from '../domain/cambio-cita.entity';
import { EstadoCita } from '../domain/cita.entity';
import { CambioCitaOrmEntity } from '../infrastructure/persistence/cambio-cita.orm-entity';
import { CitaOrmEntity } from '../infrastructure/persistence/cita.orm-entity';
import { EnlaceCitaOrmEntity } from '../infrastructure/persistence/enlace-cita.orm-entity';
import { TypeOrmCambioCitaRepository } from '../infrastructure/persistence/typeorm-cambio-cita.repository';
import { TypeOrmCitaRepository } from '../infrastructure/persistence/typeorm-cita.repository';

/**
 * Persistencia de US-08 contra PostgreSQL real (plan
 * `context/US/08-ficha-paciente.md`):
 *
 *  - **DT-47 por el adaptador:** `registrar` no manda `ocurrido_en` y el
 *    default `clock_timestamp()` (declarado también en la entidad ORM, para
 *    `synchronize`) separa y ordena dos cambios de la MISMA transacción;
 *    `historialDeCita` los devuelve en ese orden.
 *  - **`primerCierre`** (DT-48): el cierre más antiguo (no la corrección
 *    posterior), con su `estado_anterior`; desempate por `id`; otro tenant o
 *    sin cierres → `null`.
 *  - **`buscarSinCerrar`** (F6): solo `pendiente|confirmada` con
 *    `inicio <= ahora`, del usuario y tenant, `inicio DESC`, con tope.
 *
 * Instantes fijos salvo en DT-47 (que usa la hora de la base).
 *
 * ⚠️ REQUIERE PostgreSQL real (vars TEST_DB_*), con synchronize/dropSchema.
 * Corre con `npm run test:integration` (en serie: comparte `citia_test`).
 */

const ENTIDADES = [
  TenantOrmEntity,
  UsuarioOrmEntity,
  PacienteOrmEntity,
  AceptacionTerminosOrmEntity,
  CitaOrmEntity,
  CambioCitaOrmEntity,
  EnlaceCitaOrmEntity,
];

const HORA = 3_600_000;
const AHORA = new Date('2026-12-02T15:00:00.000Z');
const hace = (horas: number): Date => new Date(AHORA.getTime() - horas * HORA);

describe('Bitácora de cierres y citas sin cerrar contra PostgreSQL (integration)', () => {
  let base: DataSource;
  let citas: TypeOrmCitaRepository;
  let cambios: TypeOrmCambioCitaRepository;

  let tenantA: string;
  let tenantB: string;
  let usuarioA: string;
  let otroUsuarioA: string;
  let usuarioB: string;
  let pacienteA: string;
  let pacienteB: string;

  const crearCita = async (
    opciones: {
      inicio?: Date;
      estado?: EstadoCita;
      usuario?: 'a' | 'otro' | 'b';
    } = {},
  ): Promise<string> => {
    const usuario = opciones.usuario ?? 'a';
    const enB = usuario === 'b';
    const [{ id }] = await base.query<{ id: string }[]>(
      `INSERT INTO citas
         (inicio, duracion_min, tipo_consulta, estado, tenant_id, paciente_id, usuario_id)
       VALUES ($1, 45, 'Control', $2, $3, $4, $5)
       RETURNING id::text AS id`,
      [
        opciones.inicio ?? hace(2),
        opciones.estado ?? EstadoCita.PENDIENTE,
        enB ? tenantB : tenantA,
        enB ? pacienteB : pacienteA,
        usuario === 'a'
          ? usuarioA
          : usuario === 'otro'
            ? otroUsuarioA
            : usuarioB,
      ],
    );
    return id;
  };

  /** Un cambio con hora e id fijos si se piden (SQL, como un dato del pasado). */
  const insertarCambio = (
    citaId: string,
    cambio: {
      tipo: TipoCambio;
      ocurridoEn: Date;
      estadoAnterior?: EstadoCita | null;
      estadoNuevo?: EstadoCita | null;
      actor?: ActorCambio;
      id?: string;
    },
  ): Promise<unknown> =>
    base.query(
      `INSERT INTO cambios_cita
         (id, cita_id, tenant_id, tipo, estado_anterior, estado_nuevo, actor_tipo, ocurrido_en)
       VALUES (COALESCE($1::uuid, gen_random_uuid()), $2, $3, $4, $5, $6, $7, $8)`,
      [
        cambio.id ?? null,
        citaId,
        tenantA,
        cambio.tipo,
        cambio.estadoAnterior ?? null,
        cambio.estadoNuevo ?? null,
        cambio.actor ?? ActorCambio.PROFESIONAL,
        cambio.ocurridoEn,
      ],
    );

  beforeAll(async () => {
    base = new DataSource({
      ...(typeOrmTestConfig as DataSourceOptions),
      entities: ENTIDADES,
    });
    await base.initialize();
    citas = new TypeOrmCitaRepository(
      base.getRepository(CitaOrmEntity),
      new ConfigService(),
    );
    cambios = new TypeOrmCambioCitaRepository(
      base.getRepository(CambioCitaOrmEntity),
    );

    const [a, b] = await base.getRepository(TenantOrmEntity).save([
      { nombre: 'Clínica Cierres', slug: 'clinica-cierres-int' },
      { nombre: 'Otra Clínica Cierres', slug: 'otra-clinica-cierres-int' },
    ]);
    tenantA = a.id;
    tenantB = b.id;
    const usuario = (email: string, tenantId: string) => ({
      email,
      passwordHash: '$2b$10$hash-de-prueba',
      nombreCompleto: 'Dra. Cierres',
      rol: RolUsuario.PROFESIONAL,
      tenantId,
    });
    const [ua, uo, ub] = await base
      .getRepository(UsuarioOrmEntity)
      .save([
        usuario('dra@cierres-int.cl', tenantA),
        usuario('otra@cierres-int.cl', tenantA),
        usuario('dra@otra-cierres-int.cl', tenantB),
      ]);
    usuarioA = ua.id;
    otroUsuarioA = uo.id;
    usuarioB = ub.id;
    const paciente = (tenantId: string) => ({
      nombre: 'Paciente Cierres',
      telefono: '+56 9 0000 0000',
      correo: null,
      consentimiento: true,
      rut: null,
      tenantId,
    });
    const [pa, pb] = await base
      .getRepository(PacienteOrmEntity)
      .save([paciente(tenantA), paciente(tenantB)]);
    pacienteA = pa.id;
    pacienteB = pb.id;
  });

  beforeEach(async () => {
    await base.query('TRUNCATE enlaces_cita, cambios_cita, citas');
  });

  afterAll(async () => {
    await base?.destroy();
  });

  // ---------------------------------------------------------------------------
  describe('ocurrido_en = clock_timestamp() (DT-47) por el adaptador', () => {
    it('el esquema de synchronize declara el mismo default que la migración', async () => {
      const [{ defecto }] = await base.query<{ defecto: string }[]>(
        `SELECT column_default AS defecto FROM information_schema.columns
          WHERE table_schema = 'public' AND table_name = 'cambios_cita'
            AND column_name = 'ocurrido_en'`,
      );
      expect(defecto).toBe('clock_timestamp()');
    });

    it('dos registrar en la MISMA transacción quedan con instantes distintos, en orden, e historialDeCita los devuelve así', async () => {
      // Arrange
      const citaId = await crearCita({ estado: EstadoCita.CONFIRMADA });
      const cambio = (tipo: TipoCambio) =>
        CambioCita.registrar({
          citaId,
          tenantId: tenantA,
          tipo,
          actorTipo: ActorCambio.PROFESIONAL,
          actorId: usuarioA,
        });

      // Act
      const [primero, segundo] = await base.transaction(async (tx) => {
        const uno = await cambios.registrar(cambio(TipoCambio.CONFIRMADA), tx);
        await tx.query('SELECT pg_sleep(0.005)');
        const dos = await cambios.registrar(cambio(TipoCambio.REAGENDADA), tx);
        return [uno, dos];
      });

      // Assert
      expect(primero.ocurridoEn).toBeInstanceOf(Date);
      expect(segundo.ocurridoEn.getTime()).toBeGreaterThan(
        primero.ocurridoEn.getTime(),
      );
      const historial = await cambios.historialDeCita(citaId, tenantA);
      expect(historial.map((c) => c.tipo)).toEqual([
        TipoCambio.CONFIRMADA,
        TipoCambio.REAGENDADA,
      ]);
      expect(historial.map((c) => c.ocurridoEn.getTime())).toEqual([
        primero.ocurridoEn.getTime(),
        segundo.ocurridoEn.getTime(),
      ]);
    });

    it('historialDeCita: a igual ocurrido_en desempata por id ASC', async () => {
      // Arrange
      const citaId = await crearCita();
      const mismo = hace(1);
      const idMayor = 'ffffffff-0000-4000-8000-000000000001';
      const idMenor = '00000000-0000-4000-8000-000000000001';
      await insertarCambio(citaId, {
        tipo: TipoCambio.EDITADA,
        ocurridoEn: mismo,
        id: idMayor,
      });
      await insertarCambio(citaId, {
        tipo: TipoCambio.CONFIRMADA,
        ocurridoEn: mismo,
        id: idMenor,
      });

      // Act
      const historial = await cambios.historialDeCita(citaId, tenantA);

      // Assert
      expect(historial.map((c) => c.id)).toEqual([idMenor, idMayor]);
    });
  });

  // ---------------------------------------------------------------------------
  describe('primerCierre (DT-48)', () => {
    it('devuelve el PRIMER cierre (no la corrección posterior) con su estado anterior', async () => {
      // Arrange — confirmada → no_asistio (primer cierre) → asistio (corrección)
      const citaId = await crearCita({ estado: EstadoCita.ASISTIO });
      await insertarCambio(citaId, {
        tipo: TipoCambio.CREADA,
        ocurridoEn: hace(30),
        estadoNuevo: EstadoCita.PENDIENTE,
      });
      await insertarCambio(citaId, {
        tipo: TipoCambio.CONFIRMADA,
        ocurridoEn: hace(20),
        estadoAnterior: EstadoCita.PENDIENTE,
        estadoNuevo: EstadoCita.CONFIRMADA,
      });
      await insertarCambio(citaId, {
        tipo: TipoCambio.NO_ASISTIO,
        ocurridoEn: hace(3),
        estadoAnterior: EstadoCita.CONFIRMADA,
        estadoNuevo: EstadoCita.NO_ASISTIO,
      });
      await insertarCambio(citaId, {
        tipo: TipoCambio.ASISTIO,
        ocurridoEn: hace(1),
        estadoAnterior: EstadoCita.NO_ASISTIO,
        estadoNuevo: EstadoCita.ASISTIO,
      });

      // Act
      const cierre = await cambios.primerCierre(citaId, tenantA);

      // Assert
      expect(cierre).toEqual({
        ocurridoEn: hace(3),
        estadoAnterior: EstadoCita.CONFIRMADA,
      });
    });

    it('un ghosting del job G1 (actor sistema) desde pendiente también es un primer cierre', async () => {
      // Arrange
      const citaId = await crearCita({ estado: EstadoCita.GHOSTING });
      await insertarCambio(citaId, {
        tipo: TipoCambio.GHOSTING,
        ocurridoEn: hace(5),
        estadoAnterior: EstadoCita.PENDIENTE,
        estadoNuevo: EstadoCita.GHOSTING,
        actor: ActorCambio.SISTEMA,
      });

      // Act & Assert
      expect(await cambios.primerCierre(citaId, tenantA)).toEqual({
        ocurridoEn: hace(5),
        estadoAnterior: EstadoCita.PENDIENTE,
      });
    });

    it('a igual instante desempata por id ASC', async () => {
      // Arrange
      const citaId = await crearCita({ estado: EstadoCita.ASISTIO });
      await insertarCambio(citaId, {
        tipo: TipoCambio.ASISTIO,
        ocurridoEn: hace(2),
        estadoAnterior: EstadoCita.PENDIENTE,
        id: 'ffffffff-0000-4000-8000-000000000002',
      });
      await insertarCambio(citaId, {
        tipo: TipoCambio.GHOSTING,
        ocurridoEn: hace(2),
        estadoAnterior: EstadoCita.CONFIRMADA,
        id: '00000000-0000-4000-8000-000000000002',
      });

      // Act & Assert
      expect(await cambios.primerCierre(citaId, tenantA)).toEqual({
        ocurridoEn: hace(2),
        estadoAnterior: EstadoCita.CONFIRMADA,
      });
    });

    it('null sin cierres, con otro tenant, y si el primer cierre no trae estado_anterior', async () => {
      // Arrange
      const sinCierre = await crearCita({ estado: EstadoCita.CANCELADA });
      await insertarCambio(sinCierre, {
        tipo: TipoCambio.CANCELADA,
        ocurridoEn: hace(2),
        estadoAnterior: EstadoCita.PENDIENTE,
      });
      const cerrada = await crearCita({ estado: EstadoCita.ASISTIO });
      await insertarCambio(cerrada, {
        tipo: TipoCambio.ASISTIO,
        ocurridoEn: hace(2),
        estadoAnterior: EstadoCita.CONFIRMADA,
      });
      const inconsistente = await crearCita({ estado: EstadoCita.ASISTIO });
      await insertarCambio(inconsistente, {
        tipo: TipoCambio.ASISTIO,
        ocurridoEn: hace(2),
        estadoAnterior: null,
      });

      // Act & Assert
      expect(await cambios.primerCierre(sinCierre, tenantA)).toBeNull();
      expect(await cambios.primerCierre(cerrada, tenantB)).toBeNull();
      expect(await cambios.primerCierre(inconsistente, tenantA)).toBeNull();
      expect(await cambios.primerCierre(cerrada, tenantA)).not.toBeNull();
    });

    it('lee dentro del tx con la cita ya bloqueada (FOR NO KEY UPDATE)', async () => {
      // Arrange
      const citaId = await crearCita({ estado: EstadoCita.NO_ASISTIO });
      await insertarCambio(citaId, {
        tipo: TipoCambio.NO_ASISTIO,
        ocurridoEn: hace(4),
        estadoAnterior: EstadoCita.CONFIRMADA,
      });

      // Act
      const cierre = await base.transaction(async (tx) => {
        const cita = await citas.buscarPorIdParaActualizar(citaId, tenantA, tx);
        expect(cita).not.toBeNull();
        return cambios.primerCierre(citaId, tenantA, tx);
      });

      // Assert
      expect(cierre?.estadoAnterior).toBe(EstadoCita.CONFIRMADA);
    });
  });

  // ---------------------------------------------------------------------------
  describe('buscarSinCerrar (F6)', () => {
    it('solo pendiente|confirmada con inicio <= ahora, del usuario y tenant, inicio DESC', async () => {
      // Arrange — entran:
      const antigua = await crearCita({ inicio: hace(24 * 400) });
      const confirmada = await crearCita({
        inicio: hace(5),
        estado: EstadoCita.CONFIRMADA,
      });
      const pendiente = await crearCita({ inicio: hace(1) });
      const justoAhora = await crearCita({ inicio: AHORA });
      // No entran: futura, terminales, de otro profesional, de otro tenant.
      await crearCita({ inicio: new Date(AHORA.getTime() + 1) });
      for (const estado of [
        EstadoCita.ASISTIO,
        EstadoCita.NO_ASISTIO,
        EstadoCita.GHOSTING,
        EstadoCita.CANCELADA,
      ]) {
        await crearCita({ inicio: hace(3), estado });
      }
      await crearCita({ inicio: hace(2), usuario: 'otro' });
      await crearCita({ inicio: hace(2), usuario: 'b' });

      // Act
      const sinCerrar = await citas.buscarSinCerrar(
        usuarioA,
        tenantA,
        AHORA,
        100,
      );

      // Assert
      expect(sinCerrar.map((c) => c.id)).toEqual([
        justoAhora,
        pendiente,
        confirmada,
        antigua,
      ]);
      expect(sinCerrar[2].estado).toBe(EstadoCita.CONFIRMADA);
      expect(sinCerrar[0].pacienteId).toBe(pacienteA);
    });

    it('respeta el tope: devuelve las más recientes', async () => {
      // Arrange
      const ids: string[] = [];
      for (let h = 1; h <= 5; h++)
        ids.push(await crearCita({ inicio: hace(h) }));

      // Act
      const sinCerrar = await citas.buscarSinCerrar(
        usuarioA,
        tenantA,
        AHORA,
        3,
      );

      // Assert
      expect(sinCerrar.map((c) => c.id)).toEqual(ids.slice(0, 3));
    });

    it('con el usuario de otro tenant no ve nada del tenant pedido', async () => {
      // Arrange
      await crearCita({ inicio: hace(1) });

      // Act & Assert
      expect(
        await citas.buscarSinCerrar(usuarioB, tenantA, AHORA, 100),
      ).toEqual([]);
      expect(
        await citas.buscarSinCerrar(usuarioA, tenantB, AHORA, 100),
      ).toEqual([]);
    });
  });
});
