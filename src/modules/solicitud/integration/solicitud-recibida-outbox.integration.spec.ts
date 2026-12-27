import { DataSource, DataSourceOptions, EntityManager } from 'typeorm';

import { typeOrmTestConfig } from '../../../../test/typeorm-test.config';
import { EventoDominio } from '../../../shared/application/publicador-eventos';
import { EventoSalidaOrmEntity } from '../../../shared/infrastructure/salida/evento-salida.orm-entity';
import { PublicadorEventosEnSalida } from '../../../shared/infrastructure/salida/publicador-eventos-en-salida';
import { TypeOrmEventosSalidaRepository } from '../../../shared/infrastructure/salida/typeorm-eventos-salida.repository';
import { TypeOrmTransactionRunner } from '../../../shared/infrastructure/typeorm-transaction-runner';
import { ITenantRepository } from '../../tenant/domain/tenant.repository';
import { TenantOrmEntity } from '../../tenant/infrastructure/persistence/tenant.orm-entity';
import { UsuarioOrmEntity } from '../../usuario/infrastructure/persistence/usuario.orm-entity';
import { SolicitudesService } from '../application/solicitudes.service';
import { SolicitudCitaOrmEntity } from '../infrastructure/persistence/solicitud-cita.orm-entity';
import { TypeOrmSolicitudCitaRepository } from '../infrastructure/persistence/typeorm-solicitud-cita.repository';
import { CrearSolicitudDto } from '../presentation/dto/crear-solicitud.dto';

/**
 * `SolicitudesService.recibir` contra PostgreSQL real (US-05, ADR-19): la
 * solicitud y `SolicitudCitaRecibida` se guardan juntos o ninguno, y un
 * descarte silencioso no deja nada en el outbox.
 *
 * ⚠️ REQUIERE PostgreSQL real (vars TEST_DB_*), con synchronize/dropSchema.
 */

const SLUG = 'clinica-recibida-int';

const FORMULARIO: CrearSolicitudDto = {
  rut: '12.345.678-5',
  nombrePaciente: 'Paciente Reservado',
  telefono: '+56 9 8765 4321',
  correo: 'reservado@correo.cl',
  motivo: 'Motivo reservado',
  preferenciaHoraria: 'mañanas',
  consentimiento: true,
  terminosVersion: '1.0',
};

describe('SolicitudCitaRecibida en el outbox (integration)', () => {
  let base: DataSource;
  let tenantId: string;
  let publicador: PublicadorEventosEnSalida;
  let service: SolicitudesService;

  const contar = async (): Promise<{
    solicitudes: number;
    hechos: number;
  }> => ({
    solicitudes: await base.getRepository(SolicitudCitaOrmEntity).count(),
    hechos: await base.getRepository(EventoSalidaOrmEntity).count(),
  });

  beforeAll(async () => {
    base = new DataSource({
      ...(typeOrmTestConfig as DataSourceOptions),
      entities: [
        TenantOrmEntity,
        UsuarioOrmEntity,
        SolicitudCitaOrmEntity,
        EventoSalidaOrmEntity,
      ],
    });
    await base.initialize();
    const tenants = base.getRepository(TenantOrmEntity);
    tenantId = (await tenants.save({ nombre: 'Clínica Recibida', slug: SLUG }))
      .id;

    publicador = new PublicadorEventosEnSalida(
      new TypeOrmEventosSalidaRepository(),
    );
    service = new SolicitudesService(
      new TypeOrmSolicitudCitaRepository(
        base.getRepository(SolicitudCitaOrmEntity),
      ),
      {
        findBySlug: (slug: string) => tenants.findOneBy({ slug }),
      } as unknown as ITenantRepository,
      72,
      { ofrece: () => Promise.resolve(true) },
      new TypeOrmTransactionRunner(base),
      publicador,
    );
  });

  beforeEach(async () => {
    await base.query('TRUNCATE solicitudes_cita, eventos_salida');
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  afterAll(async () => {
    await base?.destroy();
  });

  it('guarda la solicitud y UN hecho pendiente, solo con su id y con la hora de recepción', async () => {
    // Act
    await service.recibir(SLUG, FORMULARIO);

    // Assert
    const [solicitud, ...otras] = await base
      .getRepository(SolicitudCitaOrmEntity)
      .find();
    const hechos = await base.getRepository(EventoSalidaOrmEntity).find();
    expect(otras).toEqual([]);
    expect(hechos).toHaveLength(1);
    expect(hechos[0]).toMatchObject({
      nombre: 'SolicitudCitaRecibida',
      tenantId,
      estado: 'pendiente',
      ocurridoEn: solicitud.recibidaEn,
    });
    expect(hechos[0].payload).toEqual({ solicitudId: solicitud.id });
  });

  it('si algo falla DESPUÉS de escribir el hecho, no queda ni la solicitud ni el hecho', async () => {
    // Arrange — publica de verdad, cuenta dentro del tx y falla
    const publicarReal = (evento: EventoDominio, tx: unknown) =>
      PublicadorEventosEnSalida.prototype.publicar.call(
        publicador,
        evento,
        tx,
      ) as Promise<void>;
    const dentro = { solicitudes: -1, hechos: -1 };
    jest
      .spyOn(publicador, 'publicar')
      .mockImplementationOnce(async (evento, tx) => {
        jest.restoreAllMocks();
        await publicarReal(evento, tx);
        const manager = tx as EntityManager;
        dentro.solicitudes = await manager.count(SolicitudCitaOrmEntity);
        dentro.hechos = await manager.count(EventoSalidaOrmEntity);
        throw new Error('fallo simulado después de publicar');
      });

    // Act
    await expect(service.recibir(SLUG, FORMULARIO)).rejects.toThrow(
      'fallo simulado después de publicar',
    );

    // Assert — se habían escrito las dos, en esa transacción
    expect(dentro).toEqual({ solicitudes: 1, hechos: 1 });
    expect(await contar()).toEqual({ solicitudes: 0, hechos: 0 });
  });

  it('los descartes silenciosos no publican: organización inexistente y solicitud ya abierta', async () => {
    // Act & Assert
    await service.recibir('no-existe', FORMULARIO);
    expect(await contar()).toEqual({ solicitudes: 0, hechos: 0 });

    await service.recibir(SLUG, FORMULARIO);
    await service.recibir(SLUG, FORMULARIO);
    expect(await contar()).toEqual({ solicitudes: 1, hechos: 1 });
  });
});
