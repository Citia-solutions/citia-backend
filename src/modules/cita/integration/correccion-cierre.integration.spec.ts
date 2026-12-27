import { Logger } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { Test, TestingModule } from '@nestjs/testing';
import { TypeOrmModule, TypeOrmModuleOptions } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';

import { typeOrmTestConfig } from '../../../../test/typeorm-test.config';
import { TransactionRunner } from '../../../shared/application/transaction-runner';
import { DespachadorEventosSalida } from '../../../shared/infrastructure/salida/despachador-eventos-salida';
import { AuthenticatedUser } from '../../auth/jwt-payload.interface';
import { RecordatorioModule } from '../../recordatorio/recordatorio.module';
import { SolicitudCita } from '../../solicitud/domain/solicitud-cita.entity';
import { SolicitudCitaRepository } from '../../solicitud/domain/solicitud-cita.repository';
import { SolicitudModule } from '../../solicitud/solicitud.module';
import { TenantOrmEntity } from '../../tenant/infrastructure/persistence/tenant.orm-entity';
import { RolUsuario } from '../../usuario/domain/usuario.entity';
import { UsuarioOrmEntity } from '../../usuario/infrastructure/persistence/usuario.orm-entity';
import { CitasService } from '../application/citas.service';
import { EnlacesCitaService } from '../application/enlaces-cita.service';
import { CitaModule } from '../cita.module';
import { EstadoCita } from '../domain/cita.entity';
import { CitaRepository } from '../domain/cita.repository';
import { PLAZO_CORRECCION_CIERRE_MS } from '../domain/correccion-cierre';
import { EnlaceCitaRepository } from '../domain/enlace-cita.repository';
import {
  MENSAJE_PLAZO_CORRECCION_VENCIDO,
  PlazoCorreccionVencidoError,
} from '../domain/exceptions/plazo-correccion-vencido.error';
import { TransicionEstadoInvalidaError } from '../domain/exceptions/transicion-estado-invalida.error';

/**
 * Corrección de un cierre (US-08, DT-48; ADR-14 E9) contra PostgreSQL real,
 * con los módulos REALES de `cita`, `solicitud` y `recordatorio` (sus
 * suscriptores del outbox registrados al iniciar) y el despachador de
 * `SharedModule`:
 *
 *  - corregir a `asistio` un cierre del job G1 (actor `sistema`, desde
 *    `pendiente`): la bitácora queda append-only (la fila original intacta,
 *    una fila nueva con `estado_anterior` terminal y actor `profesional`), el
 *    hecho `CitaAsistida` llega a `eventos_salida` en el mismo tx, y los
 *    suscriptores de recordatorios y solicitudes no hacen nada con la cita ya
 *    terminal (reconcilian y lo que quedó del cierre sigue igual);
 *  - el destino de "No asistió" lo da el PRIMER cierre (`pendiente` →
 *    `ghosting`), y corregir no alarga el plazo;
 *  - el plazo de 7 días: con el primer cierre movido atrás por SQL → 409
 *    (`PlazoCorreccionVencidoError`, mensaje fijo) sin escribir nada; un
 *    minuto antes del borde, todavía corrige;
 *  - una cancelada o el mismo desenlace → `TransicionEstadoInvalidaError`.
 *
 * El reloj de `CitasService` es el real: las citas se crean en el futuro y se
 * mueven al pasado por SQL antes de cerrarlas (como las e2e de US-07.01).
 *
 * ⚠️ REQUIERE PostgreSQL real (vars TEST_DB_*), con synchronize/dropSchema.
 * Corre con `npm run test:integration` (en serie: comparte `citia_test`).
 */

const configuracionTypeOrm = {
  ...typeOrmTestConfig,
  // Las entidades de cita, paciente, solicitud y recordatorio las registran
  // sus módulos (forFeature).
  autoLoadEntities: true,
} as TypeOrmModuleOptions;

const DIA = 24 * 3_600_000;
const POLITICA = {
  maxIntentos: 3,
  esperaBaseMs: 10_000,
  esperaMaximaMs: 60_000,
  variacion: 0,
};

/** Una fila completa de la bitácora, tal cual está en la base. */
interface FilaBitacora {
  id: string;
  tipo: string;
  estadoAnterior: string | null;
  estadoNuevo: string | null;
  actorTipo: string;
  actorId: string | null;
  motivo: string | null;
  pedidoPor: string | null;
  ocurridoEn: Date;
}

describe('Corrección de un cierre contra PostgreSQL (integration)', () => {
  let modulo: TestingModule;
  let datos: DataSource;
  let citas: CitasService;
  let enlaces: EnlacesCitaService;
  let transacciones: TransactionRunner;
  let citaRepo: CitaRepository;
  let enlaceRepo: EnlaceCitaRepository;
  let solicitudRepo: SolicitudCitaRepository;
  let despachador: DespachadorEventosSalida;
  let profesional: AuthenticatedUser;

  const bitacoraDe = (citaId: string): Promise<FilaBitacora[]> =>
    datos.query<FilaBitacora[]>(
      `SELECT id::text              AS "id",
              tipo::text            AS "tipo",
              estado_anterior::text AS "estadoAnterior",
              estado_nuevo::text    AS "estadoNuevo",
              actor_tipo::text      AS "actorTipo",
              actor_id::text        AS "actorId",
              motivo                AS "motivo",
              pedido_por::text      AS "pedidoPor",
              ocurrido_en           AS "ocurridoEn"
         FROM cambios_cita
        WHERE cita_id = $1
        ORDER BY ocurrido_en, id`,
      [citaId],
    );

  const hechosDe = (citaId: string) =>
    datos.query<
      {
        nombre: string;
        payload: Record<string, unknown>;
        estado: string;
        ultimoError: string | null;
      }[]
    >(
      `SELECT nombre, payload, estado::text AS estado,
              ultimo_error AS "ultimoError"
         FROM eventos_salida
        WHERE payload->>'citaId' = $1
        ORDER BY ocurrido_en, creado_en`,
      [citaId],
    );

  const estadoDe = async (citaId: string): Promise<string> => {
    const [fila] = await datos.query<{ estado: string }[]>(
      'SELECT estado::text AS estado FROM citas WHERE id = $1',
      [citaId],
    );
    return fila.estado;
  };

  /** Lo que los suscriptores de otros módulos dejaron para la cita. */
  const efectosDe = async (citaId: string) => ({
    recordatorios: await datos.query<unknown[]>(
      `SELECT id::text AS id, estado::text AS estado, motivo::text AS motivo,
              actualizado_en AS "actualizadoEn"
         FROM recordatorios WHERE cita_id = $1 ORDER BY id`,
      [citaId],
    ),
    solicitudes: await datos.query<unknown[]>(
      `SELECT id::text AS id, estado::text AS estado, resuelta_en AS "resueltaEn"
         FROM solicitudes_cita WHERE cita_origen_id = $1 ORDER BY id`,
      [citaId],
    ),
  });

  const despacharTodo = () =>
    despachador.despachar({ lote: 50, politica: POLITICA });

  /**
   * Una cita del profesional (nace en el futuro, con enlace y una petición de
   * otra hora abierta), movida al pasado y cerrada por el job G1 (actor
   * `sistema`, `pendiente → ghosting`). El outbox queda despachado.
   */
  const citaCerradaPorG1 = async (): Promise<string> => {
    const cita = await citas.crearCita(
      {
        inicio: new Date(Date.now() + 3 * DIA).toISOString(),
        duracionMin: 45,
        tipoConsulta: 'Control',
        paciente: {
          nombre: 'Paciente Corrección',
          telefono: '+56 9 1234 5678',
          correo: 'correccion@correo.cl',
          consentimiento: true,
          terminosVersion: '1.0',
        },
      },
      profesional,
    );
    await transacciones.run((tx) =>
      enlaces.asegurarActivo(cita.id, profesional.tenantId, tx),
    );
    const enlace = await enlaceRepo.buscarActivoPorCita(cita.id, datos.manager);
    await solicitudRepo.guardar(
      SolicitudCita.pedirOtraHora({
        tenantId: profesional.tenantId,
        citaOrigenId: cita.id,
        enlaceId: enlace!.id,
        usuarioId: profesional.userId,
        rut: null,
        nombrePaciente: 'Paciente Corrección',
        telefono: '+56 9 1234 5678',
        correo: 'correccion@correo.cl',
        consentimiento: true,
        preferenciaHoraria: 'tardes',
      }),
    );
    await despacharTodo();

    // Ya pasó (el job G1 solo cierra días terminados).
    await datos.query(
      `UPDATE citas SET inicio = now() - interval '2 days' WHERE id = $1`,
      [cita.id],
    );
    await transacciones.run(async (tx) => {
      const bloqueada = await citaRepo.buscarPorIdParaActualizar(
        cita.id,
        profesional.tenantId,
        tx,
      );
      await citas.cerrarPorGhostingEnTx(bloqueada!, tx);
    });
    await despacharTodo();
    return cita.id;
  };

  /** Mueve el primer cierre (y lo que siga) `ms` hacia atrás. */
  const moverCierresAtras = (citaId: string, ms: number) =>
    datos.query(
      `UPDATE cambios_cita
          SET ocurrido_en = ocurrido_en - ($2::bigint * interval '1 millisecond')
        WHERE cita_id = $1
          AND tipo::text IN ('asistio', 'no_asistio', 'ghosting')`,
      [citaId, ms],
    );

  beforeAll(async () => {
    jest.spyOn(Logger.prototype, 'debug').mockImplementation(() => undefined);
    jest.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined);
    modulo = await Test.createTestingModule({
      imports: [
        // APP_TZ, ENLACE_CITA_CLAVE y la mensajería con sus valores por
        // defecto (no producción: `registro`, no envía).
        ConfigModule.forRoot({ isGlobal: true, ignoreEnvFile: true }),
        TypeOrmModule.forRoot(configuracionTypeOrm),
        CitaModule,
        SolicitudModule,
        RecordatorioModule,
      ],
    }).compile();
    // onModuleInit: los módulos registran sus suscriptores del outbox.
    await modulo.init();

    datos = modulo.get(DataSource);
    citas = modulo.get(CitasService);
    enlaces = modulo.get(EnlacesCitaService);
    transacciones = modulo.get(TransactionRunner);
    citaRepo = modulo.get(CitaRepository);
    enlaceRepo = modulo.get(EnlaceCitaRepository);
    solicitudRepo = modulo.get(SolicitudCitaRepository);
    despachador = modulo.get(DespachadorEventosSalida);

    const tenant = await datos
      .getRepository(TenantOrmEntity)
      .save({ nombre: 'Clínica Corrección', slug: 'clinica-correccion-int' });
    const usuario = await datos.getRepository(UsuarioOrmEntity).save({
      email: 'dra@correccion-int.cl',
      passwordHash: '$2b$10$hash-de-prueba',
      nombreCompleto: 'Dra. Corrección',
      rol: RolUsuario.PROFESIONAL,
      tenantId: tenant.id,
    });
    profesional = {
      userId: usuario.id,
      email: usuario.email,
      tenantId: tenant.id,
      rol: RolUsuario.PROFESIONAL,
    };
  });

  beforeEach(async () => {
    await datos.query(
      `TRUNCATE eventos_salida, recordatorios, cambios_cita, enlaces_cita,
                solicitudes_cita, citas, aceptaciones_terminos, pacientes`,
    );
  });

  afterAll(async () => {
    jest.restoreAllMocks();
    await modulo?.close();
  });

  // ---------------------------------------------------------------------------
  describe('un cierre del job G1 corregido a asistio', () => {
    it('debería dejar la fila original intacta y sumar una fila nueva (estado_anterior ghosting, actor profesional, motivo)', async () => {
      // Arrange
      const citaId = await citaCerradaPorG1();
      const antes = await bitacoraDe(citaId);
      const cierreG1 = antes.find((f) => f.tipo === 'ghosting')!;
      expect(cierreG1).toMatchObject({
        actorTipo: 'sistema',
        actorId: null,
        estadoAnterior: 'pendiente',
        estadoNuevo: 'ghosting',
      });

      // Act
      const respuesta = await citas.corregirCierre(
        citaId,
        { desenlace: 'asistio', motivo: 'Sí vino, se olvidó marcarla' },
        profesional,
      );

      // Assert
      expect(respuesta.estado).toBe(EstadoCita.ASISTIO);
      expect(respuesta.avisos).toBeUndefined();
      expect(await estadoDe(citaId)).toBe('asistio');
      const despues = await bitacoraDe(citaId);
      // Append-only: lo de antes, idéntico y en el mismo orden…
      expect(despues.slice(0, antes.length)).toEqual(antes);
      // …y una sola fila nueva al final.
      expect(despues).toHaveLength(antes.length + 1);
      const correccion = despues[despues.length - 1];
      expect(correccion).toMatchObject({
        tipo: 'asistio',
        estadoAnterior: 'ghosting',
        estadoNuevo: 'asistio',
        actorTipo: 'profesional',
        actorId: profesional.userId,
        motivo: 'Sí vino, se olvidó marcarla',
        pedidoPor: null,
      });
      expect(correccion.ocurridoEn.getTime()).toBeGreaterThan(
        cierreG1.ocurridoEn.getTime(),
      );
    });

    it('debería publicar CitaAsistida en eventos_salida (ningún hecho nuevo) con el payload de siempre', async () => {
      // Arrange
      const citaId = await citaCerradaPorG1();

      // Act
      await citas.corregirCierre(citaId, { desenlace: 'asistio' }, profesional);

      // Assert
      const hechos = await hechosDe(citaId);
      expect(hechos.map((h) => h.nombre)).toEqual([
        'CitaCreada',
        'CitaNoAsistida',
        // El cierre descartó la petición de otra hora abierta (ADR-19 §3)
        'SolicitudCitaDescartada',
        'CitaAsistida',
      ]);
      const ultimo = hechos[hechos.length - 1];
      expect(ultimo.estado).toBe('pendiente');
      expect(Object.keys(ultimo.payload).sort()).toEqual([
        'actor',
        'citaId',
        'estado',
        'inicio',
        'inicioAnterior',
        'pacienteId',
        'usuarioId',
      ]);
      expect(ultimo.payload).toMatchObject({
        citaId,
        estado: 'asistio',
        usuarioId: profesional.userId,
        actor: { tipo: 'profesional', id: profesional.userId },
      });
      // Nada del motivo ni de los datos del paciente en el hecho.
      expect(JSON.stringify(ultimo.payload)).not.toContain('Paciente');
    });

    it('los suscriptores de recordatorios y solicitudes reciben el CitaAsistida y no hacen nada con la cita terminal', async () => {
      // Arrange — después del cierre de G1: la petición de otra hora quedó
      // descartada y los recordatorios, como los dejó la cita terminal.
      const citaId = await citaCerradaPorG1();
      const efectosDelCierre = await efectosDe(citaId);
      expect(efectosDelCierre.solicitudes).toEqual([
        expect.objectContaining({ estado: 'descartada' }),
      ]);
      expect(efectosDelCierre.recordatorios.length).toBeGreaterThan(0);
      expect(efectosDelCierre.recordatorios).toEqual(
        efectosDelCierre.recordatorios.map((): unknown =>
          expect.objectContaining({
            estado: 'cancelado',
            motivo: 'cita_terminal',
          }),
        ),
      );

      // Act
      await citas.corregirCierre(citaId, { desenlace: 'asistio' }, profesional);
      const resultado = await despacharTodo();

      // Assert — entregado a los dos sin error…
      expect(resultado).toMatchObject({ procesados: 1, entregados: 1 });
      const hechos = await hechosDe(citaId);
      expect(hechos.every((h) => h.estado === 'entregado')).toBe(true);
      expect(hechos.every((h) => h.ultimoError === null)).toBe(true);
      // …y nada cambió fuera de la cita.
      expect(await efectosDe(citaId)).toEqual(efectosDelCierre);
    });

    it('el historial marca solo la fila nueva como corrección, sin tenantId, actorId ni citaId', async () => {
      // Arrange
      const citaId = await citaCerradaPorG1();
      await citas.corregirCierre(citaId, { desenlace: 'asistio' }, profesional);

      // Act
      const historial = await citas.historial(citaId, profesional);

      // Assert
      expect(historial.map((c) => [c.tipo, c.correccion])).toEqual([
        ['creada', false],
        ['ghosting', false],
        ['asistio', true],
      ]);
      for (const cambio of historial) {
        expect(cambio).not.toHaveProperty('tenantId');
        expect(cambio).not.toHaveProperty('actorId');
        expect(cambio).not.toHaveProperty('citaId');
      }
      expect(historial[1].actorTipo).toBe('sistema');
    });

    it('el voucher trae corregibleHasta = primer cierre + 7 días y la acción corregirCierre (también después de corregir)', async () => {
      // Arrange
      const citaId = await citaCerradaPorG1();
      const cierreG1 = (await bitacoraDe(citaId)).find(
        (f) => f.tipo === 'ghosting',
      )!;
      const esperado = new Date(
        cierreG1.ocurridoEn.getTime() + PLAZO_CORRECCION_CIERRE_MS,
      );

      // Act
      const antes = await citas.detalle(citaId, profesional);
      await citas.corregirCierre(citaId, { desenlace: 'asistio' }, profesional);
      const despues = await citas.detalle(citaId, profesional);

      // Assert — corregir no alarga el plazo: se mide desde el primer cierre
      expect(antes.corregibleHasta).toEqual(esperado);
      expect(antes.accionesPermitidas).toEqual(['corregirCierre']);
      expect(despues.estado).toBe(EstadoCita.ASISTIO);
      expect(despues.corregibleHasta).toEqual(esperado);
      expect(despues.accionesPermitidas).toEqual(['corregirCierre']);
    });
  });

  // ---------------------------------------------------------------------------
  describe('el destino de "No asistió" lo da el primer cierre', () => {
    it('desde un G1 (primer cierre desde pendiente): "No asistió" sobre el mismo ghosting → 409; tras corregir a asistio, "No asistió" vuelve a ghosting y publica CitaNoAsistida', async () => {
      // Arrange
      const citaId = await citaCerradaPorG1();

      // Act & Assert — el mismo desenlace: no hay corrección vacía
      await expect(
        citas.corregirCierre(citaId, { desenlace: 'no_asistio' }, profesional),
      ).rejects.toBeInstanceOf(TransicionEstadoInvalidaError);

      await citas.corregirCierre(citaId, { desenlace: 'asistio' }, profesional);
      const vuelta = await citas.corregirCierre(
        citaId,
        { desenlace: 'no_asistio' },
        profesional,
      );

      expect(vuelta.estado).toBe(EstadoCita.GHOSTING);
      const bitacora = await bitacoraDe(citaId);
      expect(
        bitacora.map((f) => [f.tipo, f.estadoAnterior, f.estadoNuevo]),
      ).toEqual([
        ['creada', null, 'pendiente'],
        ['ghosting', 'pendiente', 'ghosting'],
        ['asistio', 'ghosting', 'asistio'],
        ['ghosting', 'asistio', 'ghosting'],
      ]);
      const hechos = await hechosDe(citaId);
      expect(hechos.map((h) => h.nombre)).toEqual([
        'CitaCreada',
        'CitaNoAsistida',
        // El cierre descartó la petición de otra hora abierta (ADR-19 §3)
        'SolicitudCitaDescartada',
        'CitaAsistida',
        'CitaNoAsistida',
      ]);
      expect(hechos[hechos.length - 1].payload).toMatchObject({
        estado: 'ghosting',
      });
    });

    it('desde una confirmada marcada No asistió por el profesional: corregir a asistio y otra vez a "No asistió" → no_asistio', async () => {
      // Arrange
      const cita = await citas.crearCita(
        {
          inicio: new Date(Date.now() + 2 * DIA).toISOString(),
          duracionMin: 45,
          tipoConsulta: 'Control',
          paciente: {
            nombre: 'Paciente Confirmada',
            telefono: '+56 9 7654 3210',
            correo: 'confirmada@correo.cl',
            consentimiento: true,
            terminosVersion: '1.0',
          },
        },
        profesional,
      );
      await citas.confirmar(cita.id, profesional);
      await datos.query(
        `UPDATE citas SET inicio = now() - interval '1 hour' WHERE id = $1`,
        [cita.id],
      );
      await citas.marcarInasistencia(cita.id, profesional);

      // Act
      await citas.corregirCierre(
        cita.id,
        { desenlace: 'asistio' },
        profesional,
      );
      const vuelta = await citas.corregirCierre(
        cita.id,
        { desenlace: 'no_asistio' },
        profesional,
      );

      // Assert
      expect(vuelta.estado).toBe(EstadoCita.NO_ASISTIO);
      expect((await bitacoraDe(cita.id)).map((f) => f.tipo)).toEqual([
        'creada',
        'confirmada',
        'no_asistio',
        'asistio',
        'no_asistio',
      ]);
    });
  });

  // ---------------------------------------------------------------------------
  describe('el plazo de 7 días desde el primer cierre', () => {
    it('con el primer cierre movido 8 días atrás → PlazoCorreccionVencidoError (mensaje fijo) y no escribe nada', async () => {
      // Arrange
      const citaId = await citaCerradaPorG1();
      await moverCierresAtras(citaId, 8 * DIA);
      const bitacoraAntes = await bitacoraDe(citaId);
      const hechosAntes = await hechosDe(citaId);

      // Act
      const intento = citas.corregirCierre(
        citaId,
        { desenlace: 'asistio' },
        profesional,
      );

      // Assert
      await expect(intento).rejects.toBeInstanceOf(PlazoCorreccionVencidoError);
      await expect(intento).rejects.toThrow(MENSAJE_PLAZO_CORRECCION_VENCIDO);
      expect(MENSAJE_PLAZO_CORRECCION_VENCIDO).toBe(
        'El cierre ya no se puede corregir: pasaron 7 días',
      );
      expect(await estadoDe(citaId)).toBe('ghosting');
      expect(await bitacoraDe(citaId)).toEqual(bitacoraAntes);
      expect(await hechosDe(citaId)).toEqual(hechosAntes);
      // El voucher ya no ofrece corregir, pero dice hasta cuándo se podía.
      const detalle = await citas.detalle(citaId, profesional);
      expect(detalle.accionesPermitidas).toEqual([]);
      expect(detalle.corregibleHasta).not.toBeNull();
      expect(detalle.corregibleHasta!.getTime()).toBeLessThan(Date.now());
    });

    it('a un minuto del borde todavía corrige; una corrección posterior no mueve el plazo', async () => {
      // Arrange — el primer cierre fue hace 7 días menos un minuto
      const citaId = await citaCerradaPorG1();
      await moverCierresAtras(citaId, 7 * DIA - 60_000);

      // Act
      const corregida = await citas.corregirCierre(
        citaId,
        { desenlace: 'asistio' },
        profesional,
      );
      // La corrección recién hecha no cuenta como primer cierre: si el
      // primer cierre se corre ya fuera del plazo, no se puede corregir otra vez.
      await datos.query(
        `UPDATE cambios_cita
            SET ocurrido_en = ocurrido_en - interval '2 minutes'
          WHERE cita_id = $1 AND tipo::text = 'ghosting'`,
        [citaId],
      );

      // Assert
      expect(corregida.estado).toBe(EstadoCita.ASISTIO);
      await expect(
        citas.corregirCierre(citaId, { desenlace: 'no_asistio' }, profesional),
      ).rejects.toBeInstanceOf(PlazoCorreccionVencidoError);
    });
  });

  // ---------------------------------------------------------------------------
  describe('lo que nunca se corrige', () => {
    it('una cancelada → TransicionEstadoInvalidaError, sin escribir nada', async () => {
      // Arrange
      const cita = await citas.crearCita(
        {
          inicio: new Date(Date.now() + 2 * DIA).toISOString(),
          duracionMin: 45,
          tipoConsulta: 'Control',
          paciente: {
            nombre: 'Paciente Cancelada',
            telefono: '+56 9 1111 2222',
            correo: 'cancelada@correo.cl',
            consentimiento: true,
            terminosVersion: '1.0',
          },
        },
        profesional,
      );
      await citas.cancelar(cita.id, profesional);
      const bitacoraAntes = await bitacoraDe(cita.id);

      // Act & Assert
      await expect(
        citas.corregirCierre(cita.id, { desenlace: 'asistio' }, profesional),
      ).rejects.toBeInstanceOf(TransicionEstadoInvalidaError);
      expect(await estadoDe(cita.id)).toBe('cancelada');
      expect(await bitacoraDe(cita.id)).toEqual(bitacoraAntes);
      expect((await hechosDe(cita.id)).map((h) => h.nombre)).toEqual([
        'CitaCreada',
        'CitaCancelada',
      ]);
      expect((await citas.detalle(cita.id, profesional)).corregibleHasta).toBe(
        null,
      );
    });
  });
});
