import { randomUUID } from 'node:crypto';
import { join } from 'node:path';

import { DataSource, DataSourceOptions, EntityManager } from 'typeorm';

import { typeOrmTestConfig } from '../../../../test/typeorm-test.config';
import {
  Alerta,
  NuevaAlerta,
  RETENCION_ALERTAS_DIAS,
  TipoAlerta,
} from '../domain/alerta';
import { Destinatario, PosicionAlerta } from '../domain/alerta.repository';
import { SqlLectorAlertas } from '../infrastructure/persistence/sql-lector-alertas';
import { TypeOrmAlertaRepository } from '../infrastructure/persistence/typeorm-alerta.repository';

/**
 * Persistencia de las alertas contra PostgreSQL real, sobre el esquema de las
 * migraciones (US-05, ADR-19): el repositorio y el lector de tablas ajenas.
 *
 * ⚠️ REQUIERE PostgreSQL real (vars TEST_DB_*). Borra el esquema de la base
 * de test al empezar (`dropSchema`). Corre con `npm run test:integration`.
 */

const MIGRACIONES = join(__dirname, '../../../database/migrations/*.ts')
  // El patrón es un glob: en Windows, la barra invertida sería un escape.
  .replace(/\\/g, '/');

const MIN = 60_000;
const DIA = 24 * 60 * MIN;
const OCURRIDA = new Date('2026-12-28T12:00:00.000Z');
const LEIDA = new Date('2026-12-28T13:00:00.000Z');
const DESPUES = new Date('2026-12-28T14:00:00.000Z');
const INICIO_CITA = new Date('2026-12-29T18:00:00.000Z');

const minutosDespues = (minutos: number): Date =>
  new Date(OCURRIDA.getTime() + minutos * MIN);

describe('Alertas contra PostgreSQL (integration)', () => {
  let base: DataSource;
  let repo: TypeOrmAlertaRepository;
  let lector: SqlLectorAlertas;
  let ana: Destinatario; // organización A
  let beto: Destinatario; // organización A
  let carla: Destinatario; // organización B
  let citaA: string;
  let citaB: string;
  let solicitudA: string;
  let solicitudB: string;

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

  const insertarCita = async (
    de: Destinatario,
    nombre: string,
  ): Promise<string> => {
    const pacienteId = await insertar('pacientes', {
      nombre,
      telefono: '+56 9 0',
      tenant_id: de.tenantId,
    });
    return insertar('citas', {
      inicio: INICIO_CITA,
      duracion_min: 45,
      tipo_consulta: 'Control',
      tenant_id: de.tenantId,
      paciente_id: pacienteId,
      usuario_id: de.usuarioId,
    });
  };

  const insertarSolicitud = (
    tenantId: string,
    nombre: string,
    estado = 'recibida',
  ): Promise<string> =>
    insertar('solicitudes_cita', {
      tenant_id: tenantId,
      rut: '11111111-1',
      nombre_paciente: nombre,
      telefono: '+56 9 0',
      correo: 'p@alertas.cl',
      motivo: 'Control',
      preferencia_horaria: 'Mañana',
      estado,
    });

  /** Una cancelación de la cita de A para Ana, salvo lo que se cambie. */
  const alerta = (cambios: Partial<NuevaAlerta> = {}): NuevaAlerta => ({
    ...ana,
    tipo: TipoAlerta.CITA_CANCELADA,
    eventoId: randomUUID(),
    citaId: citaA,
    solicitudId: null,
    inicioCita: INICIO_CITA,
    ocurridaEn: OCURRIDA,
    leidaEn: null,
    ...cambios,
  });

  const deSolicitud = (cambios: Partial<NuevaAlerta> = {}): NuevaAlerta =>
    alerta({
      tipo: TipoAlerta.SOLICITUD_RECIBIDA,
      citaId: null,
      solicitudId: solicitudA,
      inicioCita: null,
      ...cambios,
    });

  const riesgoAlto = (cambios: Partial<NuevaAlerta> = {}): NuevaAlerta =>
    alerta({ tipo: TipoAlerta.CITA_RIESGO_ALTO, ...cambios });

  const crear = (...alertas: NuevaAlerta[]): Promise<string[]> =>
    base.transaction((tx: EntityManager) => repo.crear(alertas, tx));

  const historial = (
    de: Destinatario,
    despuesDe: PosicionAlerta | null = null,
    limite = 100,
  ): Promise<Alerta[]> =>
    repo.listar(de, { soloNoLeidas: false, despuesDe, limite });

  const noLeidas = async (de: Destinatario): Promise<number> =>
    (await repo.resumen(de)).noLeidas;

  const purgar = (limite: Date) =>
    base.transaction((tx: EntityManager) => repo.purgar(limite, tx));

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
    repo = new TypeOrmAlertaRepository(base);
    lector = new SqlLectorAlertas(base);

    const tenantA = await insertar('tenants', { nombre: 'A', slug: 'a' });
    const tenantB = await insertar('tenants', { nombre: 'B', slug: 'b' });
    ana = await insertarUsuario(tenantA, 'ana@alertas.cl');
    beto = await insertarUsuario(tenantA, 'beto@alertas.cl');
    carla = await insertarUsuario(tenantB, 'carla@alertas.cl');
    citaA = await insertarCita(ana, 'Paciente A');
    citaB = await insertarCita(carla, 'Paciente B');
    solicitudA = await insertarSolicitud(tenantA, 'Solicitante A');
    solicitudB = await insertarSolicitud(tenantB, 'Solicitante B');
  });

  afterAll(async () => {
    await base?.destroy();
  });

  afterEach(() => jest.restoreAllMocks());

  beforeEach(async () => {
    // CASCADE: `alertas_envios` la referencia.
    await base.query('TRUNCATE alertas CASCADE');
  });

  describe('crear', () => {
    it('guarda y devuelve cada campo tal cual, también los opcionales', async () => {
      // Arrange
      const completa = alerta({
        tipo: TipoAlerta.OTRA_HORA_SOLICITADA,
        solicitudId: solicitudA,
        leidaEn: LEIDA,
      });
      const minima = deSolicitud({ ocurridaEn: minutosDespues(-1) });

      // Act
      const creadas = await crear(completa, minima);

      // Assert
      const [deCompleta, deMinima] = await historial(ana);
      expect(deCompleta).toEqual({ ...completa, id: deCompleta.id });
      expect(deMinima).toEqual({ ...minima, id: deMinima.id });
      expect([...creadas].sort()).toEqual([deCompleta.id, deMinima.id].sort());
    });

    it('ignora el hecho repetido, en otra entrega y en la misma lista', async () => {
      // Arrange
      const primera = alerta();
      const [idPrimera] = await crear(primera);
      const nueva = alerta();

      // Act — el repetido trae otra fecha: no pisa lo guardado
      const creadas = await crear(
        { ...primera, ocurridaEn: DESPUES },
        nueva,
        nueva,
      );

      // Assert
      // y solo se devuelve la que se creó ahora
      expect(creadas).toHaveLength(1);
      const filas = await historial(ana);
      expect(filas.map((f) => f.id).sort()).toEqual(
        [idPrimera, ...creadas].sort(),
      );
      expect(filas.every((f) => +f.ocurridaEn === +OCURRIDA)).toBe(true);
    });

    it('un mismo hecho crea una fila por destinatario', async () => {
      const eventoId = randomUUID();

      const creadas = await crear(
        deSolicitud({ eventoId }),
        deSolicitud({ ...beto, eventoId }),
      );

      expect(creadas).toHaveLength(2);
      expect(await historial(ana)).toHaveLength(1);
      expect(await historial(beto)).toHaveLength(1);
    });

    it('riesgo alto: una por cita y hora; otra hora es otra', async () => {
      // Arrange
      await crear(riesgoAlto());

      // Act
      const mismaHora = await crear(riesgoAlto());
      const otraHora = await crear(
        riesgoAlto({ inicioCita: new Date(INICIO_CITA.getTime() + DIA) }),
      );

      // Assert — la única es solo del riesgo alto: dos cancelaciones caben
      expect([mismaHora.length, otraHora.length]).toEqual([0, 1]);
      expect(await crear(alerta(), alerta())).toHaveLength(2);
    });

    it('se deshace con la transacción de quien llama', async () => {
      await expect(
        base.transaction(async (tx: EntityManager) => {
          await repo.crear([alerta()], tx);
          throw new Error('deshacer');
        }),
      ).rejects.toThrow('deshacer');

      expect(await historial(ana)).toEqual([]);
    });
  });

  describe('listar', () => {
    it('pagina por cursor sin saltar ni repetir, con empates de ocurridaEn', async () => {
      // Arrange — 7 alertas, 5 en el mismo instante
      await crear(
        alerta({ ocurridaEn: minutosDespues(1) }),
        ...Array.from({ length: 5 }, () => alerta()),
        alerta({ ocurridaEn: minutosDespues(-1) }),
      );

      // Act — de a 2: los cortes caen dentro del empate
      const vistas: Alerta[] = [];
      let cursor: PosicionAlerta | null = null;
      for (;;) {
        const pagina = await historial(ana, cursor, 2);
        if (pagina.length === 0) break;
        vistas.push(...pagina);
        cursor = pagina[pagina.length - 1];
      }

      // Assert
      const orden = [...vistas].sort(
        (a, b) => +b.ocurridaEn - +a.ocurridaEn || (a.id < b.id ? 1 : -1),
      );
      expect(vistas).toEqual(orden);
      expect(new Set(vistas.map((a) => a.id)).size).toBe(7);
      expect(vistas).toHaveLength(7);
    });

    it('soloNoLeidas deja fuera las leídas, también con cursor', async () => {
      // Arrange
      await crear(
        alerta({ ocurridaEn: minutosDespues(3) }),
        alerta({ ocurridaEn: minutosDespues(2), leidaEn: LEIDA }),
        alerta({ ocurridaEn: minutosDespues(1) }),
      );
      const filtro = { soloNoLeidas: true, limite: 1 };

      // Act
      const [primera] = await repo.listar(ana, { ...filtro, despuesDe: null });
      const segunda = await repo.listar(ana, { ...filtro, despuesDe: primera });

      // Assert
      expect(primera.ocurridaEn).toEqual(minutosDespues(3));
      expect(segunda.map((a) => a.ocurridaEn)).toEqual([minutosDespues(1)]);
    });
  });

  describe('resumen', () => {
    it('sin alertas: cero y null', async () => {
      expect(await repo.resumen(ana)).toEqual({
        noLeidas: 0,
        ultimaEn: null,
        ultimoAvisoEn: null,
      });
    });

    it('cuenta las no leídas; ultimaEn es la más reciente, aunque esté leída', async () => {
      await crear(
        alerta(),
        alerta({ ocurridaEn: minutosDespues(-5) }),
        alerta({ ocurridaEn: minutosDespues(5), leidaEn: LEIDA }),
      );

      expect(await repo.resumen(ana)).toEqual({
        noLeidas: 2,
        ultimaEn: minutosDespues(5),
        ultimoAvisoEn: OCURRIDA,
      });
    });

    it.each([
      TipoAlerta.CITA_CANCELADA,
      TipoAlerta.OTRA_HORA_SOLICITADA,
      TipoAlerta.SOLICITUD_RECIBIDA,
    ])('ultimoAvisoEn: %s sin leer cuenta', async (tipo) => {
      await crear(alerta({ tipo, solicitudId: solicitudA }));

      expect((await repo.resumen(ana)).ultimoAvisoEn).toEqual(OCURRIDA);
    });

    it('ultimoAvisoEn: ni una confirmación, ni un riesgo, ni una leída', async () => {
      // Arrange — las tres son más recientes que la única que cuenta
      await crear(
        alerta(),
        alerta({
          tipo: TipoAlerta.CITA_CONFIRMADA,
          ocurridaEn: minutosDespues(1),
        }),
        riesgoAlto({ ocurridaEn: minutosDespues(2) }),
        deSolicitud({ ocurridaEn: minutosDespues(3), leidaEn: LEIDA }),
      );

      // Act & Assert
      expect(await repo.resumen(ana)).toEqual({
        noLeidas: 3,
        ultimaEn: minutosDespues(3),
        ultimoAvisoEn: OCURRIDA,
      });

      // Leída la que contaba, no queda ninguna
      await repo.marcarLeidasHasta(ana, OCURRIDA, LEIDA);
      expect((await repo.resumen(ana)).ultimoAvisoEn).toBeNull();
    });
  });

  describe('marcar leídas', () => {
    it('por ids: marca las propias e ignora las ajenas y las que no existen', async () => {
      // Arrange
      await crear(
        alerta(),
        alerta({ ocurridaEn: minutosDespues(-1) }),
        deSolicitud(beto),
        deSolicitud({ ...carla, solicitudId: solicitudB }),
      );
      const [propia, otraPropia] = await historial(ana);
      const [deBeto] = await historial(beto);
      const [deCarla] = await historial(carla);

      // Act — resuelve sin más: nada distingue una ajena de una inexistente
      await expect(
        repo.marcarLeidas(
          ana,
          [propia.id, deBeto.id, deCarla.id, randomUUID()],
          LEIDA,
        ),
      ).resolves.toBeUndefined();

      // Assert
      expect(await historial(ana)).toEqual([
        { ...propia, leidaEn: LEIDA },
        otraPropia,
      ]);
      expect(await historial(beto)).toEqual([deBeto]);
      expect(await historial(carla)).toEqual([deCarla]);
    });

    it('hasta: incluye el borde y deja la que llegó después', async () => {
      // Arrange
      await crear(
        alerta({ ocurridaEn: minutosDespues(1) }),
        alerta(),
        alerta({ ocurridaEn: minutosDespues(-1) }),
        deSolicitud(beto),
      );

      // Act
      await repo.marcarLeidasHasta(ana, OCURRIDA, LEIDA);

      // Assert
      expect((await historial(ana)).map((a) => a.leidaEn)).toEqual([
        null,
        LEIDA,
        LEIDA,
      ]);
      expect(await noLeidas(beto)).toBe(1);
    });

    it('por solicitud: a todos los destinatarios, y solo las de esa solicitud y organización', async () => {
      // Arrange
      const otra = await insertarSolicitud(ana.tenantId, 'Otra');
      const eventoId = randomUUID();
      await crear(
        deSolicitud({ eventoId }),
        deSolicitud({ ...beto, eventoId }),
        deSolicitud({ solicitudId: otra }),
        alerta(),
        deSolicitud({ ...carla, solicitudId: solicitudB }),
      );
      const marcar = (tenantId: string, solicitudId: string) =>
        base.transaction((tx: EntityManager) =>
          repo.marcarLeidasPorSolicitud(tenantId, solicitudId, LEIDA, tx),
        );

      // Act — la segunda cruza la organización: sin efecto
      await marcar(ana.tenantId, solicitudA);
      await marcar(ana.tenantId, solicitudB);

      // Assert
      const deAna = await historial(ana);
      expect(
        deAna.filter((a) => a.leidaEn !== null).map((a) => a.solicitudId),
      ).toEqual([solicitudA]);
      expect(deAna).toHaveLength(3);
      expect((await historial(beto))[0].leidaEn).toEqual(LEIDA);
      expect(await noLeidas(carla)).toBe(1);
    });

    it('ninguna de las tres cambia la fecha de una ya leída', async () => {
      // Arrange
      await crear(deSolicitud({ leidaEn: LEIDA }));
      const [{ id }] = await historial(ana);

      // Act
      await repo.marcarLeidas(ana, [id], DESPUES);
      await repo.marcarLeidasHasta(ana, DESPUES, DESPUES);
      await base.transaction((tx: EntityManager) =>
        repo.marcarLeidasPorSolicitud(ana.tenantId, solicitudA, DESPUES, tx),
      );

      // Assert
      expect((await historial(ana))[0].leidaEn).toEqual(LEIDA);
    });
  });

  describe('aislamiento', () => {
    it('ni otro usuario ni un tenant que no es el del usuario leen ni marcan', async () => {
      // Arrange
      await crear(alerta());
      const [{ id }] = await historial(ana);
      const cruzado = { tenantId: carla.tenantId, usuarioId: ana.usuarioId };

      for (const intruso of [beto, carla, cruzado]) {
        // Act
        await repo.marcarLeidas(intruso, [id], LEIDA);
        await repo.marcarLeidasHasta(intruso, DESPUES, LEIDA);

        // Assert
        expect(await historial(intruso)).toEqual([]);
        expect(await repo.resumen(intruso)).toEqual({
          noLeidas: 0,
          ultimaEn: null,
          ultimoAvisoEn: null,
        });
      }
      expect(await noLeidas(ana)).toBe(1);
    });
  });

  describe('purgar', () => {
    const LIMITE = new Date(OCURRIDA.getTime() - RETENCION_ALERTAS_DIAS * DIA);

    /** Crea una alerta y le pone a mano el `creada_en`, que pone la base. */
    const creadaEn = async (de: Destinatario, fecha: Date): Promise<void> => {
      const eventoId = randomUUID();
      await crear(deSolicitud({ ...de, eventoId }));
      await base.query(
        'UPDATE alertas SET creada_en = $1 WHERE evento_id = $2',
        [fecha, eventoId],
      );
    };

    it('borra las de más de 90 días, leídas o no y de cualquier organización; la del borde queda', async () => {
      // Arrange
      const antes = new Date(LIMITE.getTime() - 1);
      await creadaEn(ana, antes);
      await creadaEn(carla, antes);
      await repo.marcarLeidasHasta(ana, OCURRIDA, LEIDA);
      await creadaEn(ana, LIMITE);

      // Act & Assert
      expect(await purgar(LIMITE)).toEqual({ ejecutada: true, borradas: 2 });
      expect(await noLeidas(ana)).toBe(1);
      expect(await historial(ana)).toHaveLength(1);
      expect(await historial(carla)).toEqual([]);
      expect(await purgar(LIMITE)).toEqual({ ejecutada: true, borradas: 0 });
    });

    it('con el candado en otra transacción no borra nada; al soltarlo, sí', async () => {
      // Arrange — otra réplica está purgando y no ha confirmado
      const otra = base.createQueryRunner();
      await otra.connect();
      await otra.startTransaction();
      try {
        await repo.purgar(LIMITE, otra.manager);
        await creadaEn(ana, new Date(LIMITE.getTime() - DIA));

        // Act & Assert
        expect(await purgar(LIMITE)).toEqual({ ejecutada: false, borradas: 0 });
        expect(await historial(ana)).toHaveLength(1);
      } finally {
        await otra.rollbackTransaction();
        await otra.release();
      }
      expect(await purgar(LIMITE)).toEqual({ ejecutada: true, borradas: 1 });
    });
  });

  it('sin tx lanzan los métodos que lo exigen', async () => {
    const llamadas = [
      repo.crear([alerta()], undefined),
      repo.marcarLeidasPorSolicitud(ana.tenantId, solicitudA, LEIDA, undefined),
      repo.purgar(DESPUES, undefined),
      lector.usuariosDe(ana.tenantId, undefined),
      lector.solicitudPorResponder(ana.tenantId, solicitudA, undefined),
    ];
    for (const llamada of llamadas) {
      await expect(llamada).rejects.toThrow(/requiere una transacción/);
    }
  });

  it('las listas vacías no consultan', async () => {
    await base.transaction(async (tx: EntityManager) => {
      const enTx = jest.spyOn(tx, 'query');
      const sinTx = jest.spyOn(base.manager, 'query');

      expect(await repo.crear([], tx)).toEqual([]);
      await repo.marcarLeidas(ana, [], LEIDA);
      expect((await lector.nombresPorCita(ana.tenantId, [])).size).toBe(0);
      expect((await lector.nombresPorSolicitud(ana.tenantId, [])).size).toBe(0);

      expect(enTx).not.toHaveBeenCalled();
      expect(sinTx).not.toHaveBeenCalled();
    });
  });

  describe('SqlLectorAlertas', () => {
    it('usuariosDe: todos los de la organización y ninguno de otra', async () => {
      const [deA, deB] = await base.transaction((tx: EntityManager) =>
        Promise.all([
          lector.usuariosDe(ana.tenantId, tx),
          lector.usuariosDe(carla.tenantId, tx),
        ]),
      );

      expect(deA).toEqual([ana.usuarioId, beto.usuarioId].sort());
      expect(deB).toEqual([carla.usuarioId]);
    });

    it('solicitudPorResponder: solo recibida, de la organización y existente', async () => {
      const porResponder = (tenantId: string, id: string) =>
        base.transaction((tx: EntityManager) =>
          lector.solicitudPorResponder(tenantId, id, tx),
        );

      expect(await porResponder(ana.tenantId, solicitudA)).toBe(true);
      for (const estado of ['aceptada', 'rechazada', 'descartada']) {
        const id = await insertarSolicitud(ana.tenantId, 'R', estado);
        expect(await porResponder(ana.tenantId, id)).toBe(false);
      }
      expect(await porResponder(ana.tenantId, solicitudB)).toBe(false);
      expect(await porResponder(ana.tenantId, randomUUID())).toBe(false);
    });

    it('solicitudPorResponder lee dentro de la transacción que recibe', async () => {
      const id = await insertarSolicitud(ana.tenantId, 'En curso');

      await base.transaction(async (tx: EntityManager) => {
        await tx.query(
          `UPDATE solicitudes_cita SET estado = 'aceptada' WHERE id = $1`,
          [id],
        );
        expect(await lector.solicitudPorResponder(ana.tenantId, id, tx)).toBe(
          false,
        );
      });
    });

    it('sesionesValidasDesde: null sin corte; el corte, solo en su organización', async () => {
      // Arrange
      const corte = new Date('2026-12-20T10:00:00.123Z');
      const de = await insertarUsuario(ana.tenantId, 'corte@alertas.cl');
      const desde = (tenantId: string) =>
        lector.sesionesValidasDesde(tenantId, de.usuarioId);
      try {
        expect(await desde(de.tenantId)).toBeNull();

        // Act & Assert — con tx, lo que ve esa transacción; sin tx, lo confirmado
        await base.transaction(async (tx: EntityManager) => {
          await tx.query(
            'UPDATE usuarios SET sesiones_validas_desde = $1 WHERE id = $2',
            [corte, de.usuarioId],
          );
          expect(
            await lector.sesionesValidasDesde(de.tenantId, de.usuarioId, tx),
          ).toEqual(corte);
          expect(await desde(de.tenantId)).toBeNull();
        });
        expect(await desde(de.tenantId)).toEqual(corte);
        expect(await desde(carla.tenantId)).toBeNull();
      } finally {
        await base.query('DELETE FROM usuarios WHERE id = $1', [de.usuarioId]);
      }
    });

    it('nombres por cita y por solicitud: las ajenas y las inexistentes no aparecen', async () => {
      const citas = await lector.nombresPorCita(ana.tenantId, [
        citaA,
        citaB,
        randomUUID(),
      ]);
      const solicitudes = await lector.nombresPorSolicitud(ana.tenantId, [
        solicitudA,
        solicitudB,
        randomUUID(),
      ]);

      expect([...citas]).toEqual([[citaA, 'Paciente A']]);
      expect([...solicitudes]).toEqual([[solicitudA, 'Solicitante A']]);
    });
  });
});
