import { randomUUID } from 'node:crypto';
import { join } from 'node:path';

import {
  DataSource,
  DataSourceOptions,
  EntityManager,
  QueryRunner,
} from 'typeorm';

import { typeOrmTestConfig } from '../../../../test/typeorm-test.config';
import { NuevaAlerta, TipoAlerta } from '../domain/alerta';
import { Destinatario } from '../domain/alerta.repository';
import {
  Dispositivo,
  DispositivoAVerificar,
  MAXIMO_DISPOSITIVOS_POR_USUARIO,
} from '../domain/dispositivo';
import { EnvioPush, EstadoEnvioAlerta } from '../domain/envio-alerta';
import { TypeOrmAlertaRepository } from '../infrastructure/persistence/typeorm-alerta.repository';
import { TypeOrmDispositivoRepository } from '../infrastructure/persistence/typeorm-dispositivo.repository';
import { TypeOrmEnvioAlertaRepository } from '../infrastructure/persistence/typeorm-envio-alerta.repository';

/**
 * Persistencia del web push contra PostgreSQL real, sobre el esquema de las
 * migraciones (US-05 entrega 2, ADR-19 §4): dispositivos y envíos.
 *
 * ⚠️ REQUIERE PostgreSQL real (vars TEST_DB_*). Borra el esquema de la base
 * de test al empezar (`dropSchema`). Corre con `npm run test:integration`.
 */

const MIGRACIONES = join(__dirname, '../../../database/migrations/*.ts')
  // El patrón es un glob: en Windows, la barra invertida sería un escape.
  .replace(/\\/g, '/');

const MIN = 60_000;
const DIA = 24 * 60 * MIN;
const AHORA = new Date('2026-12-28T12:00:00.000Z');
const INICIO_CITA = new Date('2026-12-29T18:00:00.000Z');

const minutosDespues = (minutos: number): Date =>
  new Date(AHORA.getTime() + minutos * MIN);

/** Lo que guarda la base de un envío. */
interface FilaEnvio {
  id: string;
  alerta_id: string;
  dispositivo_id: string | null;
  canal: string;
  estado: string;
  intentos: number;
  proximo_intento_en: Date | null;
  ultimo_error: string | null;
  recibido_en: Date | null;
}

describe('Web push contra PostgreSQL (integration)', () => {
  let base: DataSource;
  let alertas: TypeOrmAlertaRepository;
  let dispositivos: TypeOrmDispositivoRepository;
  let envios: TypeOrmEnvioAlertaRepository;
  let ana: Destinatario; // organización A
  let beto: Destinatario; // organización A
  let carla: Destinatario; // organización B
  let citaDeAna: string;
  let solicitudDeA: string;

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

  const insertarUsuario = async (
    tenantId: string,
    email: string,
  ): Promise<Destinatario> => ({
    tenantId,
    usuarioId: await insertar('usuarios', {
      email,
      password_hash: 'x',
      nombre_completo: 'Profesional',
      tenant_id: tenantId,
    }),
  });

  const enTx = <T>(trabajo: (tx: EntityManager) => Promise<T>): Promise<T> =>
    base.transaction(trabajo);

  /** Una transacción que queda abierta: la otra réplica, a medio camino. */
  const enTxAbierta = async (
    trabajo: (tx: EntityManager, abierta: QueryRunner) => Promise<void>,
  ): Promise<void> => {
    const abierta = base.createQueryRunner();
    await abierta.connect();
    await abierta.startTransaction();
    try {
      await trabajo(abierta.manager, abierta);
    } finally {
      if (abierta.isTransactionActive) await abierta.rollbackTransaction();
      await abierta.release();
    }
  };

  /** Espera a que `n` sesiones de esta base estén detenidas por un bloqueo. */
  const hastaQueEsperen = async (n: number): Promise<void> => {
    for (let i = 0; i < 200; i++) {
      const [{ total }] = await base.query<{ total: number }[]>(
        `SELECT count(*)::int AS total FROM pg_stat_activity
          WHERE datname = current_database() AND wait_event_type = 'Lock'`,
      );
      if (total >= n) return;
      await new Promise((resolver) => setTimeout(resolver, 10));
    }
    throw new Error(`se esperaban ${n} sesiones detenidas`);
  };

  const suscripcion = (
    de: Destinatario,
    cambios: Partial<DispositivoAVerificar> = {},
  ): DispositivoAVerificar => ({
    ...de,
    endpoint: `https://push.invalid/${randomUUID()}`,
    claveP256dh: 'clave-p256dh',
    claveAuth: 'clave-auth',
    nombre: 'Chrome en Windows',
    ...cambios,
  });

  const verificar = (
    dispositivo: DispositivoAVerificar,
    en: Date = AHORA,
  ): Promise<Dispositivo> =>
    enTx((tx) => dispositivos.verificar(dispositivo, en, tx));

  const idsDe = async (de: Destinatario): Promise<string[]> =>
    (await dispositivos.listar(de, null)).map((d) => d.id);

  const crearAlertas = (...de: Destinatario[]): Promise<string[]> => {
    const nuevas = de.map(
      (destinatario): NuevaAlerta => ({
        ...destinatario,
        tipo: TipoAlerta.CITA_CANCELADA,
        eventoId: randomUUID(),
        citaId: citaDeAna,
        solicitudId: null,
        inicioCita: INICIO_CITA,
        ocurridaEn: AHORA,
        leidaEn: null,
      }),
    );
    return enTx((tx) => alertas.crear(nuevas, tx));
  };

  const crearPush = (alertaIds: string[], en: Date = AHORA): Promise<number> =>
    enTx((tx) => envios.crearPush(alertaIds, en, tx));

  const reclamar = (ahora: Date = AHORA): Promise<EnvioPush | null> =>
    enTx((tx) => envios.reclamarPush(ahora, tx));

  const filas = (): Promise<FilaEnvio[]> =>
    base.query<FilaEnvio[]>(
      `SELECT id, alerta_id, dispositivo_id, canal, estado, intentos,
              proximo_intento_en, ultimo_error, recibido_en
         FROM alertas_envios ORDER BY proximo_intento_en, id`,
    );

  /** Un dispositivo de Ana, una alerta suya y su envío pendiente. */
  const unPendiente = async (): Promise<{
    envioId: string;
    alertaId: string;
    dispositivo: Dispositivo;
    suscrita: DispositivoAVerificar;
  }> => {
    const suscrita = suscripcion(ana);
    const dispositivo = await verificar(suscrita);
    const [alertaId] = await crearAlertas(ana);
    await crearPush([alertaId]);
    const [{ id: envioId }] = await filas();
    return { envioId, alertaId, dispositivo, suscrita };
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
    alertas = new TypeOrmAlertaRepository(base);
    dispositivos = new TypeOrmDispositivoRepository(base);
    envios = new TypeOrmEnvioAlertaRepository(base);

    const tenantA = await insertar('tenants', { nombre: 'A', slug: 'a' });
    const tenantB = await insertar('tenants', { nombre: 'B', slug: 'b' });
    ana = await insertarUsuario(tenantA, 'ana@push.cl');
    beto = await insertarUsuario(tenantA, 'beto@push.cl');
    carla = await insertarUsuario(tenantB, 'carla@push.cl');
    const pacienteId = await insertar('pacientes', {
      nombre: 'Paciente',
      telefono: '+56 9 0',
      tenant_id: tenantA,
    });
    citaDeAna = await insertar('citas', {
      inicio: INICIO_CITA,
      duracion_min: 45,
      tipo_consulta: 'Control',
      tenant_id: tenantA,
      paciente_id: pacienteId,
      usuario_id: ana.usuarioId,
    });
    solicitudDeA = await insertar('solicitudes_cita', {
      tenant_id: tenantA,
      rut: '11111111-1',
      nombre_paciente: 'Solicitante',
      telefono: '+56 9 0',
      correo: 'p@push.cl',
      motivo: 'Control',
      preferencia_horaria: 'Mañana',
    });
  });

  afterAll(async () => {
    await base?.destroy();
  });

  beforeEach(async () => {
    await base.query('TRUNCATE alertas, alertas_dispositivos, alertas_envios');
  });

  describe('verificar', () => {
    it('crea el dispositivo y devuelve solo lo que se muestra', async () => {
      const dispositivo = await verificar(suscripcion(ana));

      expect(dispositivo).toEqual({
        id: expect.any(String) as string,
        nombre: 'Chrome en Windows',
        verificadoEn: AHORA,
      });
      expect(await dispositivos.listar(ana, null)).toEqual([dispositivo]);
    });

    it('del mismo usuario: mismo id, y actualiza claves, nombre y fecha', async () => {
      // Arrange
      const suscrita = suscripcion(ana);
      const { id } = await verificar(suscrita);

      // Act
      const verificado = await verificar(
        {
          ...suscrita,
          claveP256dh: 'otra-p256dh',
          claveAuth: 'otra-auth',
          nombre: 'Edge en Windows',
        },
        minutosDespues(5),
      );

      // Assert
      expect(verificado).toEqual({
        id,
        nombre: 'Edge en Windows',
        verificadoEn: minutosDespues(5),
      });
      expect(
        await base.query(
          'SELECT clave_p256dh, clave_auth FROM alertas_dispositivos',
        ),
      ).toEqual([{ clave_p256dh: 'otra-p256dh', clave_auth: 'otra-auth' }]);
    });

    it.each([
      ['de la misma organización', () => beto],
      ['de otra organización', () => carla],
    ])('de otro usuario %s: cambia de dueño y de id', async (_caso, otro) => {
      // Arrange
      const suscrita = suscripcion(ana);
      const { id } = await verificar(suscrita);

      // Act
      const reasignado = await verificar({ ...suscrita, ...otro() });

      // Assert
      expect(reasignado.id).not.toBe(id);
      expect(await idsDe(ana)).toEqual([]);
      expect(await idsDe(otro())).toEqual([reasignado.id]);
    });

    it('con el máximo, sale el de verificación más antigua', async () => {
      // Arrange — el primero en crearse se verificó de nuevo: ya no es el más antiguo
      const primera = suscripcion(ana);
      await verificar(primera, minutosDespues(0));
      const ids: string[] = [];
      for (let i = 1; i < MAXIMO_DISPOSITIVOS_POR_USUARIO; i++) {
        ids.push((await verificar(suscripcion(ana), minutosDespues(i))).id);
      }
      const renovado = await verificar(primera, minutosDespues(20));
      const deBeto = await verificar(suscripcion(beto), minutosDespues(-60));

      // Act
      const nuevo = await verificar(suscripcion(ana), minutosDespues(30));

      // Assert — el de Beto, más antiguo que todos, no cuenta
      expect(await idsDe(ana)).toEqual([
        nuevo.id,
        renovado.id,
        ...ids.slice(1).reverse(),
      ]);
      expect(await idsDe(beto)).toEqual([deBeto.id]);
    });

    it('nunca sale el recién verificado, aunque su fecha sea la más antigua', async () => {
      // Arrange
      for (let i = 0; i < MAXIMO_DISPOSITIVOS_POR_USUARIO; i++) {
        await verificar(suscripcion(ana), minutosDespues(i));
      }

      // Act — un reloj atrasado, u otra alta que confirmó antes
      const atrasado = await verificar(suscripcion(ana), minutosDespues(-60));

      // Assert
      const ids = await idsDe(ana);
      expect(ids).toHaveLength(MAXIMO_DISPOSITIVOS_POR_USUARIO);
      expect(ids).toContain(atrasado.id);
    });

    it('dos altas simultáneas del mismo endpoint: la segunda espera y ninguna falla', async () => {
      // Arrange
      const suscrita = suscripcion(ana);
      await enTxAbierta(async (tx, abierta) => {
        const primera = await dispositivos.verificar(suscrita, AHORA, tx);

        // Act
        const segunda = verificar(suscrita, minutosDespues(1));
        await hastaQueEsperen(1);
        await abierta.commitTransaction();

        // Assert
        expect((await segunda).id).toBe(primera.id);
      });
      expect(await idsDe(ana)).toHaveLength(1);
    });

    it('dos usuarios a la vez con el mismo endpoint: queda uno solo, con el último', async () => {
      // Arrange
      const suscrita = suscripcion(ana);
      await enTxAbierta(async (tx, abierta) => {
        await dispositivos.verificar(suscrita, AHORA, tx);

        // Act
        const deBeto = verificar({ ...suscrita, ...beto });
        await hastaQueEsperen(1);
        await abierta.commitTransaction();

        // Assert
        const { id } = await deBeto;
        expect(await idsDe(beto)).toEqual([id]);
      });
      expect(await idsDe(ana)).toEqual([]);
    });

    it('muchas altas a la vez del mismo usuario no pasan del máximo', async () => {
      await Promise.all(
        Array.from({ length: MAXIMO_DISPOSITIVOS_POR_USUARIO + 5 }, (_n, i) =>
          verificar(suscripcion(ana), minutosDespues(i)),
        ),
      );

      expect(await idsDe(ana)).toHaveLength(MAXIMO_DISPOSITIVOS_POR_USUARIO);
    });
  });

  describe('listar y borrar', () => {
    it('listar: el más reciente primero; desde incluye el borde', async () => {
      // Arrange
      const [viejo, justo, nuevo] = [
        await verificar(suscripcion(ana), minutosDespues(-1)),
        await verificar(suscripcion(ana), AHORA),
        await verificar(suscripcion(ana), minutosDespues(1)),
      ];

      // Act & Assert
      expect(await dispositivos.listar(ana, null)).toEqual([
        nuevo,
        justo,
        viejo,
      ]);
      expect(await dispositivos.listar(ana, AHORA)).toEqual([nuevo, justo]);
    });

    it('ni otro usuario ni un tenant que no es el del usuario ven ni borran', async () => {
      // Arrange
      const { id } = await verificar(suscripcion(ana));
      const cruzado = { tenantId: carla.tenantId, usuarioId: ana.usuarioId };

      for (const intruso of [beto, carla, cruzado]) {
        // Act
        await expect(dispositivos.borrar(intruso, id)).resolves.toBeUndefined();

        // Assert
        expect(await dispositivos.listar(intruso, null)).toEqual([]);
      }
      expect(await idsDe(ana)).toEqual([id]);
    });

    it('borrar: el propio; uno que no existe se ignora', async () => {
      const { id } = await verificar(suscripcion(ana));
      const otro = await verificar(suscripcion(ana));

      await dispositivos.borrar(ana, id);
      await dispositivos.borrar(ana, randomUUID());

      expect(await idsDe(ana)).toEqual([otro.id]);
    });

    it('borrarVencido: borra y deja sus envíos sin dispositivo', async () => {
      const { dispositivo, envioId } = await unPendiente();

      await enTx((tx) => dispositivos.borrarVencido(dispositivo.id, tx));

      expect(await idsDe(ana)).toEqual([]);
      expect(await filas()).toEqual([
        expect.objectContaining({ id: envioId, dispositivo_id: null }),
      ]);
    });

    it('borrarVencido mientras el usuario lo da de baja: no se traban', async () => {
      // Arrange — el job tiene el envío; el DELETE del usuario lo espera
      const { dispositivo } = await unPendiente();
      let baja: Promise<void> | undefined;
      await enTxAbierta(async (tx, job) => {
        await envios.reclamarPush(AHORA, tx);
        baja = dispositivos.borrar(ana, dispositivo.id);
        await hastaQueEsperen(1);

        // Act — el servicio push respondió 410
        await dispositivos.borrarVencido(dispositivo.id, tx);
        await job.commitTransaction();
      });

      // Assert
      await expect(baja).resolves.toBeUndefined();
      expect(await idsDe(ana)).toEqual([]);
    });
  });

  describe('crearPush', () => {
    it('uno por dispositivo del destinatario de cada alerta, para ya', async () => {
      // Arrange
      const deAna = [
        await verificar(suscripcion(ana)),
        await verificar(suscripcion(ana)),
      ];
      const deBeto = await verificar(suscripcion(beto));
      await verificar(suscripcion(carla));
      const ids = await crearAlertas(ana, beto);
      const [otra] = await crearAlertas(ana); // no se pide

      // Act
      const creados = await crearPush(ids, minutosDespues(1));

      // Assert
      const guardados = await filas();
      expect(creados).toBe(3);
      expect(guardados.map((f) => f.dispositivo_id).sort()).toEqual(
        [...deAna, deBeto].map((d) => d.id).sort(),
      );
      expect(guardados.map((f) => f.alerta_id)).not.toContain(otra);
      for (const fila of guardados) {
        expect(fila).toMatchObject({
          canal: 'push',
          estado: 'pendiente',
          intentos: 0,
          proximo_intento_en: minutosDespues(1),
          ultimo_error: null,
          recibido_en: null,
        });
      }
    });

    it('repetirlo no duplica ni reinicia; un dispositivo nuevo sí suma', async () => {
      // Arrange
      const { alertaId } = await unPendiente();

      // Act
      const repetido = await crearPush([alertaId, alertaId], minutosDespues(9));
      await verificar(suscripcion(ana));
      const conOtro = await crearPush([alertaId]);

      // Assert
      expect([repetido, conOtro]).toEqual([0, 1]);
      expect((await filas()).map((f) => f.proximo_intento_en)).toEqual([
        AHORA,
        AHORA,
      ]);
    });

    it('sin dispositivos o sin alertas no crea nada', async () => {
      const ids = await crearAlertas(ana);

      expect(await crearPush(ids)).toBe(0);
      expect(await crearPush([])).toBe(0);
    });

    it('un dispositivo que se está borrando no hace fallar el hecho', async () => {
      // Arrange
      const suscrita = suscripcion(ana);
      await verificar(suscrita);
      const queda = await verificar(suscripcion(ana));
      const ids = await crearAlertas(ana);

      await enTxAbierta(async (tx, abierta) => {
        await dispositivos.verificar({ ...suscrita, ...beto }, AHORA, tx);

        // Act
        const creando = crearPush(ids);
        await hastaQueEsperen(1);
        await abierta.commitTransaction();

        // Assert
        await expect(creando).resolves.toBe(1);
      });
      expect((await filas()).map((f) => f.dispositivo_id)).toEqual([queda.id]);
    });
  });

  describe('reclamarPush', () => {
    it('trae la alerta y el dispositivo, con lo necesario para enviar', async () => {
      const { envioId, alertaId, dispositivo, suscrita } = await unPendiente();

      expect(await reclamar()).toEqual({
        id: envioId,
        intentos: 0,
        alerta: {
          id: alertaId,
          ...ana,
          tipo: TipoAlerta.CITA_CANCELADA,
          citaId: citaDeAna,
          inicioCita: INICIO_CITA,
          ocurridaEn: AHORA,
          leidaEn: null,
        },
        dispositivo: {
          id: dispositivo.id,
          endpoint: suscrita.endpoint,
          claveP256dh: suscrita.claveP256dh,
          claveAuth: suscrita.claveAuth,
          verificadoEn: AHORA,
        },
      });
    });

    it('el más antiguo primero, y no antes de su hora', async () => {
      // Arrange
      await verificar(suscripcion(ana));
      const [tarde] = await crearAlertas(ana);
      const [antes] = await crearAlertas(ana);
      await crearPush([tarde], minutosDespues(2));
      await crearPush([antes], minutosDespues(1));

      // Act & Assert
      expect(await reclamar(AHORA)).toBeNull();
      expect((await reclamar(minutosDespues(1)))?.alerta.id).toBe(antes);
      expect((await reclamar(minutosDespues(9)))?.alerta.id).toBe(antes);
    });

    it('ni los correos ni los que ya terminaron', async () => {
      const { alertaId } = await unPendiente();
      await insertar('alertas_envios', {
        alerta_id: alertaId,
        canal: 'correo',
        proximo_intento_en: minutosDespues(-9),
      });
      expect((await reclamar())?.dispositivo).not.toBeNull();

      for (const estado of ['enviado', 'fallido', 'omitido']) {
        await base.query(
          `UPDATE alertas_envios SET estado = $1 WHERE canal = 'push'`,
          [estado],
        );
        expect(await reclamar()).toBeNull();
      }
    });

    it('dos reclamos a la vez no toman el mismo', async () => {
      // Arrange — dos envíos y tres réplicas
      await verificar(suscripcion(ana));
      await crearPush(await crearAlertas(ana, ana));

      await enTxAbierta(async (una) => {
        await enTxAbierta(async (otra) => {
          // Act
          const primero = await envios.reclamarPush(AHORA, una);
          const segundo = await envios.reclamarPush(AHORA, otra);
          const tercero = await reclamar();

          // Assert
          expect(new Set([primero?.id, segundo?.id])).toEqual(
            new Set((await filas()).map((f) => f.id)),
          );
          expect(tercero).toBeNull();
        });
      });
    });

    it('dado de baja: el envío sigue pendiente, sin dispositivo', async () => {
      const { envioId, dispositivo } = await unPendiente();

      await dispositivos.borrar(ana, dispositivo.id);

      expect(await reclamar()).toMatchObject({
        id: envioId,
        dispositivo: null,
      });
    });

    it('reasignado a otro usuario: el aviso del anterior queda sin dispositivo', async () => {
      const { envioId, suscrita } = await unPendiente();

      await verificar({ ...suscrita, ...beto });

      expect(await reclamar()).toMatchObject({
        id: envioId,
        alerta: { usuarioId: ana.usuarioId },
        dispositivo: null,
      });
    });

    it.each([
      ['otro usuario', () => ({ ...beto })],
      ['otra organización', () => ({ ...ana, tenantId: carla.tenantId })],
    ])(
      'aunque la fila apunte a un dispositivo de %s, no lo entrega',
      async (_caso, dueno) => {
        // Arrange — no debería pasar: se fuerza a mano
        const { dispositivo } = await unPendiente();
        const { tenantId, usuarioId } = dueno();
        await base.query(
          `UPDATE alertas_dispositivos SET tenant_id = $1, usuario_id = $2 WHERE id = $3`,
          [tenantId, usuarioId, dispositivo.id],
        );

        // Act & Assert
        expect((await reclamar())?.dispositivo).toBeNull();
      },
    );
  });

  describe('bloquearPendiente y guardar', () => {
    it('un reintento sigue pendiente para después; un final ya no se bloquea', async () => {
      // Arrange
      const { envioId } = await unPendiente();
      const bloquear = () =>
        enTx((tx) => envios.bloquearPendiente(envioId, tx));

      // Act & Assert — reintento
      await enTx((tx) =>
        envios.guardar(
          envioId,
          {
            estado: EstadoEnvioAlerta.PENDIENTE,
            intentos: 1,
            proximoIntentoEn: minutosDespues(1),
            ultimoError: 'http_503',
          },
          tx,
        ),
      );
      expect(await bloquear()).toBe(1);
      expect(await reclamar()).toBeNull();
      expect(await reclamar(minutosDespues(1))).toMatchObject({ intentos: 1 });

      // Final
      const final = {
        estado: EstadoEnvioAlerta.ENVIADO,
        intentos: 2,
        proximoIntentoEn: null,
        ultimoError: null,
      };
      await enTx((tx) => envios.guardar(envioId, final, tx));
      expect(await bloquear()).toBeNull();
      expect(await filas()).toEqual([
        expect.objectContaining({
          estado: 'enviado',
          intentos: 2,
          proximo_intento_en: null,
          ultimo_error: null,
        }),
      ]);

      // Un final no se pisa
      await expect(
        enTx((tx) => envios.guardar(envioId, final, tx)),
      ).rejects.toThrow(/ya no está pendiente/);
    });

    it('recorta un código largo a lo que admite la columna', async () => {
      const { envioId } = await unPendiente();

      await enTx((tx) =>
        envios.guardar(
          envioId,
          {
            estado: EstadoEnvioAlerta.FALLIDO,
            intentos: 1,
            proximoIntentoEn: null,
            ultimoError: 'x'.repeat(200),
          },
          tx,
        ),
      );

      expect((await filas())[0].ultimo_error).toBe('x'.repeat(64));
    });

    it('bloquearPendiente: un id que no existe es null', async () => {
      expect(
        await enTx((tx) => envios.bloquearPendiente(randomUUID(), tx)),
      ).toBeNull();
    });
  });

  describe('acusar', () => {
    it('gana el primero; un id que no existe no hace nada', async () => {
      const { envioId } = await unPendiente();

      await envios.acusar(randomUUID(), AHORA);
      expect((await filas())[0].recibido_en).toBeNull();

      await envios.acusar(envioId, minutosDespues(1));
      await envios.acusar(envioId, minutosDespues(2));
      expect((await filas())[0].recibido_en).toEqual(minutosDespues(1));
    });

    it('antes del commit que lo deja enviado: espera y no se pierde', async () => {
      // Arrange — el job ya llamó al servicio push y no ha confirmado
      const { envioId } = await unPendiente();
      let acuse: Promise<void> | undefined;
      await enTxAbierta(async (tx, job) => {
        await envios.reclamarPush(AHORA, tx);
        acuse = envios.acusar(envioId, minutosDespues(1));
        await hastaQueEsperen(1);

        // Act
        await envios.guardar(
          envioId,
          {
            estado: EstadoEnvioAlerta.ENVIADO,
            intentos: 1,
            proximoIntentoEn: null,
            ultimoError: null,
          },
          tx,
        );
        await job.commitTransaction();
      });
      await acuse;

      // Assert
      expect(await filas()).toEqual([
        expect.objectContaining({
          estado: 'enviado',
          recibido_en: minutosDespues(1),
        }),
      ]);
    });

    it('sigue ahí aunque después se borre el dispositivo', async () => {
      const { envioId, dispositivo } = await unPendiente();
      await envios.acusar(envioId, AHORA);

      await dispositivos.borrar(ana, dispositivo.id);

      expect(await filas()).toEqual([
        expect.objectContaining({ dispositivo_id: null, recibido_en: AHORA }),
      ]);
    });
  });

  it('la purga se lleva los envíos de las alertas que borra, y solo esos', async () => {
    // Arrange
    const { alertaId, dispositivo } = await unPendiente();
    const [reciente] = await crearAlertas(ana);
    await crearPush([reciente]);
    await base.query('UPDATE alertas SET creada_en = $1 WHERE id = $2', [
      new Date(AHORA.getTime() - 91 * DIA),
      alertaId,
    ]);

    // Act
    const { borradas } = await enTx((tx) =>
      alertas.purgar(new Date(AHORA.getTime() - 90 * DIA), tx),
    );

    // Assert
    expect(borradas).toBe(1);
    expect((await filas()).map((f) => f.alerta_id)).toEqual([reciente]);
    expect(await idsDe(ana)).toEqual([dispositivo.id]);
  });

  it('todo se deshace con la transacción de quien llama', async () => {
    await verificar(suscripcion(ana));

    await expect(
      enTx(async (tx) => {
        const ids = await alertas.crear(
          [
            {
              ...ana,
              tipo: TipoAlerta.SOLICITUD_RECIBIDA,
              eventoId: randomUUID(),
              citaId: null,
              solicitudId: solicitudDeA,
              inicioCita: null,
              ocurridaEn: AHORA,
              leidaEn: null,
            },
          ],
          tx,
        );
        expect(await envios.crearPush(ids, AHORA, tx)).toBe(1);
        await dispositivos.verificar(suscripcion(ana), AHORA, tx);
        throw new Error('deshacer');
      }),
    ).rejects.toThrow('deshacer');

    expect(await filas()).toEqual([]);
    expect(await idsDe(ana)).toHaveLength(1);
  });

  it('sin tx lanzan los métodos que lo exigen', async () => {
    const id = randomUUID();
    const llamadas = [
      dispositivos.verificar(suscripcion(ana), AHORA, undefined),
      dispositivos.borrarVencido(id, undefined),
      envios.crearPush([id], AHORA, undefined),
      envios.reclamarPush(AHORA, undefined),
      envios.bloquearPendiente(id, undefined),
      envios.guardar(
        id,
        {
          estado: EstadoEnvioAlerta.OMITIDO,
          intentos: 0,
          proximoIntentoEn: null,
          ultimoError: null,
        },
        undefined,
      ),
    ];
    for (const llamada of llamadas) {
      await expect(llamada).rejects.toThrow(/requiere una transacción/);
    }
  });
});
