import { DataSource, DataSourceOptions } from 'typeorm';

import { typeOrmTestConfig } from '../../../../test/typeorm-test.config';
import { AceptacionTerminosOrmEntity } from '../../paciente/infrastructure/persistence/aceptacion-terminos.orm-entity';
import { PacienteOrmEntity } from '../../paciente/infrastructure/persistence/paciente.orm-entity';
import { TenantOrmEntity } from '../../tenant/infrastructure/persistence/tenant.orm-entity';
import { RolUsuario } from '../../usuario/domain/usuario.entity';
import { UsuarioOrmEntity } from '../../usuario/infrastructure/persistence/usuario.orm-entity';
import { EstadoCita } from '../domain/cita.entity';
import { VENTANA_HISTORIAL_MS } from '../domain/lector-historial-paciente';
import { CambioCitaOrmEntity } from '../infrastructure/persistence/cambio-cita.orm-entity';
import { CitaOrmEntity } from '../infrastructure/persistence/cita.orm-entity';
import { EnlaceCitaOrmEntity } from '../infrastructure/persistence/enlace-cita.orm-entity';
import { SqlLectorHistorialPaciente } from '../infrastructure/persistence/sql-lector-historial-paciente';

/**
 * Lector de la ficha del paciente (US-08, F2–F4) contra PostgreSQL real, con
 * el SQL de `SqlLectorHistorialPaciente`:
 *
 *  - los dos contadores con datos reales, caso por caso (Definición de
 *    Terminado): un `reagendada` con `pedido_por` vacío NO cuenta; uno del
 *    profesional no cuenta; uno del paciente de hace 366 días no cuenta; un
 *    `ghosting` corregido a `asistio` no cuenta; un `no_asistio` no cuenta;
 *    otro tenant no cuenta. Y los bordes de la ventana (`>= desde`,
 *    `<= ahora`);
 *  - el historial paginado: de a 20, `inicio DESC` (a igual inicio, `id
 *    DESC`), la página 2 trae las siguientes 20, una página fuera de rango
 *    trae `items` vacío con el `total`, y no se mezclan otros pacientes ni
 *    otro tenant.
 *
 * Instantes fijos: el lector no lee relojes (los da quien llama).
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

const DIA = 24 * 3_600_000;
const AHORA = new Date('2026-12-02T15:00:00.000Z');
const DESDE = new Date(AHORA.getTime() - VENTANA_HISTORIAL_MS);
const hace = (dias: number): Date => new Date(AHORA.getTime() - dias * DIA);

describe('LectorHistorialPaciente contra PostgreSQL (integration)', () => {
  let base: DataSource;
  let lector: SqlLectorHistorialPaciente;

  let tenantA: string;
  let tenantB: string;
  let usuarioA: string;
  let usuarioB: string;

  const crearPaciente = async (
    tenantId: string,
    nombre: string,
  ): Promise<string> => {
    const paciente = await base.getRepository(PacienteOrmEntity).save({
      nombre,
      telefono: '+56 9 0000 0000',
      correo: null,
      consentimiento: true,
      rut: null,
      tenantId,
    });
    return paciente.id;
  };

  const crearCita = async (
    pacienteId: string,
    opciones: { inicio?: Date; estado?: EstadoCita; tenant?: 'a' | 'b' } = {},
  ): Promise<string> => {
    const enB = opciones.tenant === 'b';
    const [{ id }] = await base.query<{ id: string }[]>(
      `INSERT INTO citas
         (inicio, duracion_min, tipo_consulta, estado, tenant_id, paciente_id, usuario_id)
       VALUES ($1, 45, 'Control', $2, $3, $4, $5)
       RETURNING id::text AS id`,
      [
        opciones.inicio ?? hace(30),
        opciones.estado ?? EstadoCita.PENDIENTE,
        enB ? tenantB : tenantA,
        pacienteId,
        enB ? usuarioB : usuarioA,
      ],
    );
    return id;
  };

  /** Un cambio de la bitácora con su hora fija (SQL, como un dato del pasado). */
  const insertarCambio = (
    citaId: string,
    cambio: {
      tipo: string;
      ocurridoEn: Date;
      pedidoPor?: 'paciente' | 'profesional' | null;
      actor?: 'profesional' | 'paciente' | 'sistema';
      estadoAnterior?: EstadoCita | null;
      estadoNuevo?: EstadoCita | null;
      tenant?: 'a' | 'b';
    },
  ): Promise<unknown> =>
    base.query(
      `INSERT INTO cambios_cita
         (cita_id, tenant_id, tipo, estado_anterior, estado_nuevo, actor_tipo, pedido_por, ocurrido_en)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
      [
        citaId,
        cambio.tenant === 'b' ? tenantB : tenantA,
        cambio.tipo,
        cambio.estadoAnterior ?? null,
        cambio.estadoNuevo ?? null,
        cambio.actor ?? 'profesional',
        cambio.pedidoPor ?? null,
        cambio.ocurridoEn,
      ],
    );

  beforeAll(async () => {
    base = new DataSource({
      ...(typeOrmTestConfig as DataSourceOptions),
      entities: ENTIDADES,
    });
    await base.initialize();
    lector = new SqlLectorHistorialPaciente(base);

    const [a, b] = await base.getRepository(TenantOrmEntity).save([
      { nombre: 'Clínica Ficha', slug: 'clinica-ficha-int' },
      { nombre: 'Otra Clínica Ficha', slug: 'otra-clinica-ficha-int' },
    ]);
    tenantA = a.id;
    tenantB = b.id;
    const [ua, ub] = await base.getRepository(UsuarioOrmEntity).save([
      {
        email: 'dra@ficha-int.cl',
        passwordHash: '$2b$10$hash-de-prueba',
        nombreCompleto: 'Dra. Ficha',
        rol: RolUsuario.PROFESIONAL,
        tenantId: tenantA,
      },
      {
        email: 'dra@otra-ficha-int.cl',
        passwordHash: '$2b$10$hash-de-prueba',
        nombreCompleto: 'Dra. Otra Ficha',
        rol: RolUsuario.PROFESIONAL,
        tenantId: tenantB,
      },
    ]);
    usuarioA = ua.id;
    usuarioB = ub.id;
  });

  beforeEach(async () => {
    await base.query(
      'TRUNCATE enlaces_cita, cambios_cita, citas, aceptaciones_terminos, pacientes',
    );
  });

  afterAll(async () => {
    await base?.destroy();
  });

  // ---------------------------------------------------------------------------
  describe('contadores', () => {
    it('cambiosPedidosPorPaciente: solo reagendada con pedido_por = paciente desde hace 365 días, de las citas del paciente en el tenant', async () => {
      // Arrange
      const paciente = await crearPaciente(tenantA, 'Paciente Ficha');
      const otroPaciente = await crearPaciente(tenantA, 'Otro Paciente');
      const cita = await crearCita(paciente);
      const otraCita = await crearCita(paciente, { inicio: hace(10) });
      const citaDeOtro = await crearCita(otroPaciente);

      // Cuentan (3):
      // - pedido por el paciente, hecho por el profesional (por teléfono);
      await insertarCambio(cita, {
        tipo: 'reagendada',
        ocurridoEn: hace(40),
        pedidoPor: 'paciente',
      });
      // - pedido y hecho por el paciente (bandeja), en OTRA cita suya;
      await insertarCambio(otraCita, {
        tipo: 'reagendada',
        ocurridoEn: hace(12),
        pedidoPor: 'paciente',
        actor: 'paciente',
      });
      // - justo en el borde de la ventana (>= desde).
      await insertarCambio(cita, {
        tipo: 'reagendada',
        ocurridoEn: DESDE,
        pedidoPor: 'paciente',
      });

      // No cuentan:
      // - `pedido_por` vacío (= del profesional, H12);
      await insertarCambio(cita, {
        tipo: 'reagendada',
        ocurridoEn: hace(20),
        pedidoPor: null,
      });
      // - pedido por el profesional;
      await insertarCambio(cita, {
        tipo: 'reagendada',
        ocurridoEn: hace(21),
        pedidoPor: 'profesional',
      });
      // - pedido por el paciente hace 366 días (y 1 ms antes del borde);
      await insertarCambio(cita, {
        tipo: 'reagendada',
        ocurridoEn: hace(366),
        pedidoPor: 'paciente',
      });
      await insertarCambio(cita, {
        tipo: 'reagendada',
        ocurridoEn: new Date(DESDE.getTime() - 1),
        pedidoPor: 'paciente',
      });
      // - una cancelación pedida por el paciente (no es un cambio de hora);
      await insertarCambio(cita, {
        tipo: 'cancelada',
        ocurridoEn: hace(5),
        pedidoPor: 'paciente',
      });
      // - de otro paciente.
      await insertarCambio(citaDeOtro, {
        tipo: 'reagendada',
        ocurridoEn: hace(5),
        pedidoPor: 'paciente',
      });

      // Act
      const contadores = await lector.contadores(
        paciente,
        tenantA,
        DESDE,
        AHORA,
      );

      // Assert
      expect(contadores.cambiosPedidosPorPaciente).toBe(3);
    });

    it('noConfirmoNiLlego: citas del paciente con estado ACTUAL ghosting y desde <= inicio <= ahora', async () => {
      // Arrange
      const paciente = await crearPaciente(tenantA, 'Paciente Ghosting');
      const otroPaciente = await crearPaciente(tenantA, 'Otro Ghosting');

      // Cuentan (3): dentro, y los dos bordes.
      await crearCita(paciente, {
        inicio: hace(60),
        estado: EstadoCita.GHOSTING,
      });
      await crearCita(paciente, { inicio: DESDE, estado: EstadoCita.GHOSTING });
      await crearCita(paciente, { inicio: AHORA, estado: EstadoCita.GHOSTING });

      // No cuentan:
      // - un ghosting corregido a asistio (estado actual asistio; la bitácora
      //   guarda el ghosting);
      const corregida = await crearCita(paciente, {
        inicio: hace(8),
        estado: EstadoCita.ASISTIO,
      });
      await insertarCambio(corregida, {
        tipo: 'ghosting',
        ocurridoEn: hace(7),
        actor: 'sistema',
        estadoAnterior: EstadoCita.PENDIENTE,
        estadoNuevo: EstadoCita.GHOSTING,
      });
      await insertarCambio(corregida, {
        tipo: 'asistio',
        ocurridoEn: hace(6),
        estadoAnterior: EstadoCita.GHOSTING,
        estadoNuevo: EstadoCita.ASISTIO,
      });
      // - un no_asistio;
      await crearCita(paciente, {
        inicio: hace(15),
        estado: EstadoCita.NO_ASISTIO,
      });
      // - un ghosting de hace 366 días, y uno 1 ms antes del borde;
      await crearCita(paciente, {
        inicio: hace(366),
        estado: EstadoCita.GHOSTING,
      });
      await crearCita(paciente, {
        inicio: new Date(DESDE.getTime() - 1),
        estado: EstadoCita.GHOSTING,
      });
      // - un ghosting con inicio después de `ahora` (dato raro: fuera de la
      //   ventana);
      await crearCita(paciente, {
        inicio: new Date(AHORA.getTime() + 1),
        estado: EstadoCita.GHOSTING,
      });
      // - de otro paciente.
      await crearCita(otroPaciente, {
        inicio: hace(3),
        estado: EstadoCita.GHOSTING,
      });

      // Act
      const contadores = await lector.contadores(
        paciente,
        tenantA,
        DESDE,
        AHORA,
      );

      // Assert
      expect(contadores.noConfirmoNiLlego).toBe(3);
      expect(contadores.cambiosPedidosPorPaciente).toBe(0);
    });

    it('otro tenant no cuenta: el mismo paciente leído con otro tenant da ceros', async () => {
      // Arrange
      const paciente = await crearPaciente(tenantA, 'Paciente Aislado');
      const cita = await crearCita(paciente, {
        inicio: hace(3),
        estado: EstadoCita.GHOSTING,
      });
      await insertarCambio(cita, {
        tipo: 'reagendada',
        ocurridoEn: hace(4),
        pedidoPor: 'paciente',
      });

      // Act
      const propio = await lector.contadores(paciente, tenantA, DESDE, AHORA);
      const ajeno = await lector.contadores(paciente, tenantB, DESDE, AHORA);

      // Assert
      expect(propio).toEqual({
        cambiosPedidosPorPaciente: 1,
        noConfirmoNiLlego: 1,
      });
      expect(ajeno).toEqual({
        cambiosPedidosPorPaciente: 0,
        noConfirmoNiLlego: 0,
      });
    });

    it('un paciente sin citas da ceros (y uno inexistente también)', async () => {
      // Arrange
      const paciente = await crearPaciente(tenantA, 'Paciente Nuevo');

      // Act & Assert
      expect(await lector.contadores(paciente, tenantA, DESDE, AHORA)).toEqual({
        cambiosPedidosPorPaciente: 0,
        noConfirmoNiLlego: 0,
      });
      expect(
        await lector.contadores(
          '00000000-0000-4000-8000-000000000000',
          tenantA,
          DESDE,
          AHORA,
        ),
      ).toEqual({ cambiosPedidosPorPaciente: 0, noConfirmoNiLlego: 0 });
    });

    it('lee dentro de una transacción cuando la recibe', async () => {
      // Arrange
      const paciente = await crearPaciente(tenantA, 'Paciente Tx');
      await crearCita(paciente, {
        inicio: hace(2),
        estado: EstadoCita.GHOSTING,
      });

      // Act
      const contadores = await base.transaction((tx) =>
        lector.contadores(paciente, tenantA, DESDE, AHORA, tx),
      );

      // Assert
      expect(contadores.noConfirmoNiLlego).toBe(1);
    });
  });

  // ---------------------------------------------------------------------------
  describe('citas (historial paginado)', () => {
    const POR_PAGINA = 20;

    /** 45 citas del paciente, una por día hacia atrás desde mañana; sus ids, de la más nueva a la más antigua. */
    const sembrarHistorial = async (pacienteId: string): Promise<string[]> => {
      const ids: string[] = [];
      for (let n = 0; n < 45; n++) {
        ids.push(
          await crearCita(pacienteId, {
            inicio: new Date(AHORA.getTime() + DIA - n * DIA),
            estado: n % 3 === 0 ? EstadoCita.ASISTIO : EstadoCita.PENDIENTE,
          }),
        );
      }
      return ids;
    };

    it('la página 1 trae las 20 más nuevas (inicio DESC) con sus datos y el total', async () => {
      // Arrange
      const paciente = await crearPaciente(tenantA, 'Paciente Historial');
      const ids = await sembrarHistorial(paciente);

      // Act
      const pagina = await lector.citas(paciente, tenantA, {
        offset: 0,
        limite: POR_PAGINA,
      });

      // Assert
      expect(pagina.total).toBe(45);
      expect(pagina.items.map((c) => c.id)).toEqual(ids.slice(0, 20));
      expect(pagina.items[0]).toEqual({
        id: ids[0],
        inicio: new Date(AHORA.getTime() + DIA),
        duracionMin: 45,
        tipoConsulta: 'Control',
        estado: EstadoCita.ASISTIO,
      });
      expect(pagina.items[1].estado).toBe(EstadoCita.PENDIENTE);
      // Pasadas y futuras: la primera es de mañana.
      expect(pagina.items[0].inicio.getTime()).toBeGreaterThan(AHORA.getTime());
    });

    it('la página 2 trae las siguientes 20; la 3, las 5 que quedan; la 4, ninguna con el total', async () => {
      // Arrange
      const paciente = await crearPaciente(tenantA, 'Paciente Páginas');
      const ids = await sembrarHistorial(paciente);

      // Act
      const [p2, p3, p4] = await Promise.all(
        [2, 3, 4].map((n) =>
          lector.citas(paciente, tenantA, {
            offset: (n - 1) * POR_PAGINA,
            limite: POR_PAGINA,
          }),
        ),
      );

      // Assert
      expect(p2.items.map((c) => c.id)).toEqual(ids.slice(20, 40));
      expect(p3.items.map((c) => c.id)).toEqual(ids.slice(40, 45));
      expect(p4).toEqual({ items: [], total: 45 });
      expect(p2.total).toBe(45);
    });

    it('a igual inicio desempata por id DESC, y no mezcla otros pacientes ni otro tenant', async () => {
      // Arrange
      const paciente = await crearPaciente(tenantA, 'Paciente Empate');
      const otro = await crearPaciente(tenantA, 'Otro Paciente');
      const mismoInicio = hace(1);
      const empatadas = [
        await crearCita(paciente, { inicio: mismoInicio }),
        await crearCita(paciente, { inicio: mismoInicio }),
        await crearCita(paciente, { inicio: mismoInicio }),
      ];
      await crearCita(otro, { inicio: hace(1) });
      const pacienteB = await crearPaciente(tenantB, 'Paciente de B');
      await crearCita(pacienteB, { inicio: hace(1), tenant: 'b' });

      // Act
      const pagina = await lector.citas(paciente, tenantA, {
        offset: 0,
        limite: POR_PAGINA,
      });
      const ajena = await lector.citas(paciente, tenantB, {
        offset: 0,
        limite: POR_PAGINA,
      });

      // Assert
      expect(pagina.total).toBe(3);
      expect(pagina.items.map((c) => c.id)).toEqual(
        [...empatadas].sort().reverse(),
      );
      expect(ajena).toEqual({ items: [], total: 0 });
    });
  });
});
