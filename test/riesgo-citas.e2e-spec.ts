// PRIMERO: entorno de test (NODE_ENV=test, PLANIFICADOR_ACTIVO=false y la base
// de test en DB_*) y RIESGO_CITA_ACTIVO=true, antes de importar AppModule.
import './support/entorno-app-e2e';
import './support/riesgo-activo-e2e';

import { join } from 'node:path';

import { INestApplication, Logger, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { App } from 'supertest/types';
import { DataSource, DataSourceOptions } from 'typeorm';

import { AppModule } from '../src/app.module';
import { PARAMETROS_RIESGO } from '../src/modules/riesgo/domain/parametros-riesgo';
import { PlanificadorRiesgo } from '../src/modules/riesgo/infrastructure/planificacion/planificador-riesgo';
import { typeOrmTestConfig } from './typeorm-test.config';

/**
 * `GET /api/riesgo/citas?desde&hasta` (US-07.02) con la app REAL
 * (`AppModule`, prefijo `api` y el `ValidationPipe` de `main.ts`) sobre el
 * esquema de las MIGRACIONES (no `synchronize`): así los enums de `citas` y
 * `cambios_cita` tienen los nombres de producción y el `::text` del lector se
 * prueba de verdad.
 *
 * Las citas se crean por HTTP (`POST /api/citas`, que escribe el cambio
 * `creada`); las señales que la app solo produce con el planificador o el
 * proveedor de correo (recordatorios con su estado y entrega, aperturas del
 * enlace, reagendamientos pedidos por el paciente, reservas antiguas) se
 * siembran con SQL sobre esas mismas filas. El reloj es el real: los plazos
 * de las reglas tienen margen de horas.
 *
 * Cubre la Definición de Terminado del plan (sección E2e): un caso por nivel,
 * el orden, citas que no aplican (empezada, cancelada, cerrada, fuera de
 * rango), aislamiento por tenant y por profesional, 400, 401, la forma de la
 * respuesta (sin datos del paciente ni `puntos`), la foto de
 * `riesgo.evaluacion` coherente con la ruta, logs solo con conteos,
 * `GET /api/citas/hoy` sin cambios y `RIESGO_CITA_ACTIVO=false`.
 *
 * ⚠️ REQUIERE PostgreSQL real (vars TEST_DB_*). Borra el esquema de la base de
 * test al empezar (`dropSchema`) y corre las migraciones.
 */

const MIGRACIONES = join(__dirname, '../src/database/migrations/*.ts')
  // El patrón es un glob: en Windows, la barra invertida sería un escape.
  .replace(/\\/g, '/');

const MINUTO = 60_000;
const HORA = 60 * MINUTO;
const DIA = 24 * HORA;

interface RiesgoCitaBody {
  citaId: string;
  inicio: string;
  nivel: 'bajo' | 'medio' | 'alto';
  motivos: string[];
  sugerencia: string | null;
}
interface RiesgoCitasBody {
  activo: boolean;
  evaluadoEn: string;
  citas: RiesgoCitaBody[];
}
interface Profesional {
  token: string;
  tenantId: string;
  usuarioId: string;
}
interface CitaCreada {
  id: string;
  pacienteId: string;
}

// Datos de la persona que NUNCA deben salir por la ruta del riesgo.
const NOMBRE_PACIENTE = 'Ximena Riesgosa Fuentealba';
const TELEFONO_PACIENTE = '+56 9 5555 4444';
const TIPO_CONSULTA = 'Consulta Secreta de Riesgo';

describe('Riesgo de las citas (e2e) — GET /api/riesgo/citas', () => {
  let app: INestApplication;
  let datos: DataSource;
  const server = (): App => app.getHttpServer() as App;

  let a: Profesional;
  let b: Profesional;
  // Instante de referencia de la siembra (las reglas miden contra el reloj real).
  let t0: number;
  const en = (ms: number): Date => new Date(t0 + ms);

  // Citas del profesional A (tenant A), por el resultado esperado.
  const ids: Record<string, string> = {};
  const pacientes: string[] = [];

  // --- Helpers HTTP --------------------------------------------------------

  const registrarYEntrar = async (sufijo: string): Promise<Profesional> => {
    const cred = {
      nombreTenant: `Clinica Riesgo ${sufijo}`,
      email: `profesional@riesgo-${sufijo}.cl`,
      password: 'password1234',
      nombreCompleto: `Dra. Riesgo ${sufijo}`,
    };
    const registro = await request(server())
      .post('/api/usuarios')
      .send(cred)
      .expect(201);
    const { id, tenantId, tenantSlug } = registro.body as {
      id: string;
      tenantId: string;
      tenantSlug: string;
    };
    const login = await request(server())
      .post('/api/auth/login')
      .send({ tenantSlug, email: cred.email, password: cred.password })
      .expect(200);
    return {
      token: (login.body as { accessToken: string }).accessToken,
      tenantId,
      usuarioId: id,
    };
  };

  let correlativo = 0;
  const crearCita = async (
    token: string,
    inicio: Date,
  ): Promise<CitaCreada> => {
    correlativo += 1;
    const res = await request(server())
      .post('/api/citas')
      .set('Authorization', `Bearer ${token}`)
      .send({
        inicio: inicio.toISOString(),
        duracionMin: 45,
        tipoConsulta: TIPO_CONSULTA,
        paciente: {
          nombre: `${NOMBRE_PACIENTE} ${correlativo}`,
          telefono: TELEFONO_PACIENTE,
          correo: `riesgo${correlativo}@correo.cl`,
          consentimiento: true,
          terminosVersion: '1.0',
        },
      })
      .expect(201);
    const cita = res.body as CitaCreada;
    pacientes.push(cita.pacienteId);
    return cita;
  };

  const consultar = (
    token: string | null,
    desde: string,
    hasta: string,
  ): request.Test => {
    const peticion = request(server())
      .get('/api/riesgo/citas')
      .query({ desde, hasta });
    return token ? peticion.set('Authorization', `Bearer ${token}`) : peticion;
  };

  // El rango que pide el frontend para "hoy y los próximos días" (≤ 8 días).
  const rango = (): { desde: string; hasta: string } => ({
    desde: en(-HORA).toISOString(),
    hasta: en(7 * DIA).toISOString(),
  });

  const riesgoDe = async (p: Profesional): Promise<RiesgoCitasBody> => {
    const { desde, hasta } = rango();
    const res = await consultar(p.token, desde, hasta).expect(200);
    return res.body as RiesgoCitasBody;
  };

  const porId = (body: RiesgoCitasBody, citaId: string): RiesgoCitaBody => {
    const cita = body.citas.find((c) => c.citaId === citaId);
    if (!cita) throw new Error(`La cita ${citaId} no está en la respuesta`);
    return cita;
  };

  // --- Siembra con SQL (lo que la app solo produce con jobs o el proveedor) --

  /** La reserva (último `creada`) y `citas.creado_en`, movidas a `fecha`. */
  const fijarReserva = async (citaId: string, fecha: Date): Promise<void> => {
    await datos.query(
      `UPDATE cambios_cita SET ocurrido_en = $2 WHERE cita_id = $1 AND tipo::text = 'creada'`,
      [citaId, fecha],
    );
    await datos.query(`UPDATE citas SET creado_en = $2 WHERE id = $1`, [
      citaId,
      fecha,
    ]);
  };

  const fijarEstado = (citaId: string, estado: string): Promise<unknown> =>
    datos.query(`UPDATE citas SET estado = $2 WHERE id = $1`, [citaId, estado]);

  /** Un recordatorio de la HORA VIGENTE (`inicio_cita = citas.inicio`). */
  const insertarRecordatorio = (
    citaId: string,
    estado: string,
    motivo: string | null,
    entregadoEn: Date | null = null,
    antelacionMin = 1440,
  ): Promise<unknown> =>
    datos.query(
      `INSERT INTO recordatorios
         (tenant_id, cita_id, canal, antelacion_min, inicio_cita, programado_para,
          vence_en, estado, motivo, proximo_intento_en, enviado_en, entregado_en)
       SELECT c.tenant_id, c.id, 'email', $2, c.inicio,
              c.inicio - make_interval(mins => $2), c.inicio, $3, $4,
              c.inicio - make_interval(mins => $2), $5, $5
         FROM citas c WHERE c.id = $1`,
      [citaId, antelacionMin, estado, motivo, entregadoEn],
    );

  const insertarReagendada = (
    citaId: string,
    ocurridoEn: Date,
    pedidoPor: string | null,
  ): Promise<unknown> =>
    datos.query(
      `INSERT INTO cambios_cita (cita_id, tenant_id, tipo, actor_tipo, pedido_por, ocurrido_en)
       SELECT c.id, c.tenant_id, 'reagendada', 'profesional', $2, $3
         FROM citas c WHERE c.id = $1`,
      [citaId, pedidoPor, ocurridoEn],
    );

  let versionEnlace = 0;
  const insertarEnlace = (
    citaId: string,
    primeraApertura: Date | null,
  ): Promise<unknown> => {
    versionEnlace += 1;
    return datos.query(
      `INSERT INTO enlaces_cita (cita_id, tenant_id, version, token_hash, primera_apertura_en)
       SELECT c.id, c.tenant_id, 1, $2, $3 FROM citas c WHERE c.id = $1`,
      [citaId, versionEnlace.toString(16).padStart(64, 'a'), primeraApertura],
    );
  };

  beforeAll(async () => {
    // Esquema de las migraciones, sobre la base de test (TEST_DB_NAME).
    const migrador = new DataSource({
      ...(typeOrmTestConfig as DataSourceOptions),
      entities: [],
      migrations: [MIGRACIONES],
      synchronize: false,
      dropSchema: true,
    });
    await migrador.initialize();
    await migrador.runMigrations({ transaction: 'all' });
    await migrador.destroy();

    const modulo = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    // Igual que src/main.ts.
    app = modulo.createNestApplication({ rawBody: true });
    app.setGlobalPrefix('api');
    app.useGlobalPipes(
      new ValidationPipe({ whitelist: true, transform: true }),
    );
    await app.init();
    datos = app.get(DataSource);

    a = await registrarYEntrar('a');
    b = await registrarYEntrar('b');
    t0 = Date.now();

    // --- alto ---------------------------------------------------------------
    // Reserva de 20 días + 2 reagendamientos del paciente + rebote + faltan
    // 1 h, pendiente: 1 + 1 + 3 + 1 = 6 (el máximo).
    ids.altoMaximo = (await crearCita(a.token, en(HORA))).id;
    await fijarReserva(ids.altoMaximo, en(-20 * DIA));
    await insertarReagendada(ids.altoMaximo, en(-19 * DIA), 'paciente');
    await insertarReagendada(ids.altoMaximo, en(-18 * DIA), 'paciente');
    await insertarRecordatorio(ids.altoMaximo, 'fallido', 'rebote');

    // Rebote y faltan 2 h 30 min, pendiente: 3 + 1 = 4.
    ids.alto = (await crearCita(a.token, en(2 * HORA + 30 * MINUTO))).id;
    await insertarRecordatorio(ids.alto, 'fallido', 'rebote');

    // --- medio --------------------------------------------------------------
    // Pendiente a 2 h, sin recordatorio entregado: sin_confirmar (+1).
    ids.medioSinConfirmar = (await crearCita(a.token, en(2 * HORA))).id;

    // Recordatorio entregado hace 13 h y el enlace sin abrir (+1).
    ids.medioEnlace = (await crearCita(a.token, en(DIA + 2 * HORA))).id;
    await fijarReserva(ids.medioEnlace, en(-3 * DIA));
    await insertarRecordatorio(
      ids.medioEnlace,
      'entregado',
      null,
      en(-13 * HORA),
    );
    // Una apertura ANTERIOR a la reserva cuenta como no abierto.
    await insertarEnlace(ids.medioEnlace, en(-4 * DIA));

    // Un recordatorio fallido (rebote) y ninguno enviado (+3).
    ids.medioRebote = (await crearCita(a.token, en(DIA + 3 * HORA))).id;
    await insertarRecordatorio(ids.medioRebote, 'fallido', 'rebote');

    // Dos reagendamientos del paciente (+1); los del profesional y el vacío
    // no cuentan.
    ids.medioReagendada = (await crearCita(a.token, en(DIA + 4 * HORA))).id;
    await insertarReagendada(ids.medioReagendada, en(-2 * DIA), 'paciente');
    await insertarReagendada(ids.medioReagendada, en(-DIA), 'paciente');
    await insertarReagendada(ids.medioReagendada, en(-HORA), 'profesional');
    await insertarReagendada(ids.medioReagendada, en(-MINUTO), null);

    // --- bajo ---------------------------------------------------------------
    // Confirmada y nada más: −4.
    ids.bajoConfirmada = (await crearCita(a.token, en(DIA + HORA))).id;
    await fijarEstado(ids.bajoConfirmada, 'confirmada');

    // Pendiente, reserva reciente, recordatorio entregado hace 2 h: 0.
    ids.bajoPendiente = (await crearCita(a.token, en(2 * DIA))).id;
    await insertarRecordatorio(
      ids.bajoPendiente,
      'entregado',
      null,
      en(-2 * HORA),
    );

    // Entregado hace 13 h pero el enlace se abrió DESPUÉS de la reserva: 0.
    ids.bajoEnlaceAbierto = (await crearCita(a.token, en(2 * DIA + HORA))).id;
    await fijarReserva(ids.bajoEnlaceAbierto, en(-3 * DIA));
    await insertarRecordatorio(
      ids.bajoEnlaceAbierto,
      'entregado',
      null,
      en(-13 * HORA),
    );
    await insertarEnlace(ids.bajoEnlaceAbierto, en(-HORA));

    // --- no aplican (no aparecen) --------------------------------------------
    // Ya empezó (dentro del rango pedido): sin riesgo.
    ids.empezada = (await crearCita(a.token, en(-10 * MINUTO))).id;
    await insertarRecordatorio(ids.empezada, 'fallido', 'rebote');
    // Cancelada y cerrada, futuras.
    ids.cancelada = (await crearCita(a.token, en(3 * DIA))).id;
    await fijarEstado(ids.cancelada, 'cancelada');
    ids.asistio = (await crearCita(a.token, en(3 * DIA + HORA))).id;
    await fijarEstado(ids.asistio, 'asistio');
    // Fuera del rango [desde, hasta).
    ids.fueraDeRango = (await crearCita(a.token, en(7 * DIA + 2 * HORA))).id;

    // Otro profesional del MISMO tenant (alta con SQL: no hay ruta para eso).
    const [{ id: otroProfesional }] = await datos.query<{ id: string }[]>(
      `INSERT INTO usuarios (email, password_hash, nombre_completo, tenant_id)
       VALUES ('otro@riesgo-a.cl', 'x', 'Dr. Otro', $1) RETURNING id::text AS id`,
      [a.tenantId],
    );
    const [{ id: citaOtroProfesional }] = await datos.query<{ id: string }[]>(
      `INSERT INTO citas (inicio, duracion_min, tipo_consulta, estado, tenant_id, paciente_id, usuario_id)
       VALUES ($1, 45, 'Control', 'pendiente', $2, $3, $4) RETURNING id::text AS id`,
      [en(2 * HORA + 15 * MINUTO), a.tenantId, pacientes[0], otroProfesional],
    );
    ids.otroProfesional = citaOtroProfesional;

    // Otro tenant: una cita en riesgo (pendiente a 2 h).
    ids.otroTenant = (await crearCita(b.token, en(2 * HORA + 10 * MINUTO))).id;
  });

  afterAll(async () => {
    await app?.close();
    jest.restoreAllMocks();
  });

  it('debería usar la base de test indicada en TEST_DB_NAME con el esquema de las migraciones', async () => {
    expect(datos.options.database).toBe(
      process.env.TEST_DB_NAME ?? 'citia_test',
    );
    // Que esté aplicada, no que sea la última: después vienen otras.
    const aplicadas = await datos.query<{ name: string }[]>(
      'SELECT name FROM migrations',
    );
    expect(aplicadas.map((m) => m.name)).toContain(
      'CreateEvaluacionesRiesgo1750000024000',
    );
  });

  describe('niveles, motivos y sugerencia', () => {
    let body: RiesgoCitasBody;

    beforeAll(async () => {
      body = await riesgoDe(a);
    });

    it('debería responder activo con evaluadoEn = el ahora del cálculo', () => {
      expect(body.activo).toBe(true);
      const evaluadoEn = new Date(body.evaluadoEn).getTime();
      expect(evaluadoEn).toBeGreaterThanOrEqual(t0);
      expect(evaluadoEn).toBeLessThanOrEqual(Date.now());
    });

    it.each([
      [
        'altoMaximo',
        'alto',
        [
          'reserva_lejana',
          'reagendada_por_paciente',
          'recordatorio_no_entregado',
          'sin_confirmar',
        ],
        'llamar_o_sobrecupo',
      ],
      [
        'alto',
        'alto',
        ['recordatorio_no_entregado', 'sin_confirmar'],
        'llamar_o_sobrecupo',
      ],
      ['medioSinConfirmar', 'medio', ['sin_confirmar'], 'pedir_confirmacion'],
      ['medioEnlace', 'medio', ['enlace_sin_abrir'], 'pedir_confirmacion'],
      [
        'medioRebote',
        'medio',
        ['recordatorio_no_entregado'],
        'contactar_por_otro_medio',
      ],
      [
        'medioReagendada',
        'medio',
        ['reagendada_por_paciente'],
        'pedir_confirmacion',
      ],
      ['bajoConfirmada', 'bajo', ['confirmada'], null],
      ['bajoPendiente', 'bajo', [], null],
      ['bajoEnlaceAbierto', 'bajo', [], null],
    ])(
      'debería calificar la cita %s como %s con sus motivos y sugerencia',
      (clave, nivel, motivos, sugerencia) => {
        const cita = porId(body, ids[clave]);

        expect(cita.nivel).toBe(nivel);
        expect(cita.motivos).toEqual(motivos);
        expect(cita.sugerencia).toBe(sugerencia);
      },
    );

    it('debería ordenar alto → medio → bajo y, dentro de cada nivel, por inicio', () => {
      expect(body.citas.map((c) => c.citaId)).toEqual([
        ids.altoMaximo,
        ids.alto,
        ids.medioSinConfirmar,
        ids.medioEnlace,
        ids.medioRebote,
        ids.medioReagendada,
        ids.bajoConfirmada,
        ids.bajoPendiente,
        ids.bajoEnlaceAbierto,
      ]);
    });

    it('no debería incluir citas ya empezadas, canceladas, cerradas ni fuera del rango', () => {
      const listadas = body.citas.map((c) => c.citaId);

      expect(listadas).not.toContain(ids.empezada);
      expect(listadas).not.toContain(ids.cancelada);
      expect(listadas).not.toContain(ids.asistio);
      expect(listadas).not.toContain(ids.fueraDeRango);
    });

    it('debería devolver el inicio de cada cita como instante ISO', async () => {
      const [{ inicio }] = await datos.query<{ inicio: Date }[]>(
        'SELECT inicio FROM citas WHERE id = $1',
        [ids.alto],
      );

      expect(porId(body, ids.alto).inicio).toBe(inicio.toISOString());
    });
  });

  describe('forma de la respuesta (sin datos del paciente ni puntos)', () => {
    it('debería traer solo activo, evaluadoEn y citas; cada cita solo citaId, inicio, nivel, motivos y sugerencia', async () => {
      const body = await riesgoDe(a);

      expect(Object.keys(body).sort()).toEqual([
        'activo',
        'citas',
        'evaluadoEn',
      ]);
      expect(body.citas.length).toBeGreaterThan(0);
      for (const cita of body.citas) {
        expect(Object.keys(cita).sort()).toEqual([
          'citaId',
          'inicio',
          'motivos',
          'nivel',
          'sugerencia',
        ]);
      }
    });

    it('no debería contener pacienteId, nombre, puntos ni ningún dato de la persona o del tipo de consulta', async () => {
      const { desde, hasta } = rango();
      const res = await consultar(a.token, desde, hasta).expect(200);
      const texto = res.text;

      for (const prohibido of [
        'pacienteId',
        'nombre',
        'puntos',
        'telefono',
        'correo',
        'tipoConsulta',
        'tenantId',
        'usuarioId',
        NOMBRE_PACIENTE,
        TELEFONO_PACIENTE,
        TIPO_CONSULTA,
        ...pacientes,
      ]) {
        expect(texto).not.toContain(prohibido);
      }
    });
  });

  describe('aislamiento (tenant y profesional del token, DT-64)', () => {
    it('no debería mostrar a A la cita de otro profesional de su tenant ni la de otro tenant', async () => {
      const listadas = (await riesgoDe(a)).citas.map((c) => c.citaId);

      expect(listadas).not.toContain(ids.otroProfesional);
      expect(listadas).not.toContain(ids.otroTenant);
    });

    it('debería mostrar a B solo su cita, calificada como las de A', async () => {
      const body = await riesgoDe(b);

      expect(body.citas.map((c) => c.citaId)).toEqual([ids.otroTenant]);
      expect(body.citas[0]).toMatchObject({
        nivel: 'medio',
        motivos: ['sin_confirmar'],
        sugerencia: 'pedir_confirmacion',
      });
    });
  });

  describe('validación del rango (400)', () => {
    it('debería aceptar un rango de 8 días exactos (el máximo)', async () => {
      const desde = en(-HORA);
      await consultar(
        a.token,
        desde.toISOString(),
        new Date(desde.getTime() + 8 * DIA).toISOString(),
      ).expect(200);
    });

    it('debería aceptar instantes con desfase explícito (-03:00)', async () => {
      await consultar(
        a.token,
        '2026-12-02T00:00:00-03:00',
        '2026-12-04T00:00:00-03:00',
      ).expect(200);
    });

    it.each([
      ['un rango de 9 días', 0, 9 * DIA],
      ['un rango de 8 días + 1 ms', 0, 8 * DIA + 1],
      ['hasta igual a desde', 0, 0],
      ['hasta anterior a desde', 0, -HORA],
    ])('debería responder 400 con %s', async (_caso, inicio, duracion) => {
      const desde = en(inicio);
      const res = await consultar(
        a.token,
        desde.toISOString(),
        new Date(desde.getTime() + duracion).toISOString(),
      ).expect(400);

      expect(JSON.stringify(res.body)).toMatch(/desde|hasta|8 días/);
    });

    it.each([
      ['desde sin zona', '2026-12-02T00:00:00', '2026-12-04T00:00:00-03:00'],
      ['hasta sin zona', '2026-12-02T00:00:00-03:00', '2026-12-04T00:00:00'],
      ['una fecha sin hora', '2026-12-02', '2026-12-04T00:00:00-03:00'],
      ['un texto', 'hoy', 'mañana'],
    ])('debería responder 400 con %s', async (_caso, desde, hasta) => {
      await consultar(a.token, desde, hasta).expect(400);
    });

    it('debería responder 400 sin desde ni hasta', async () => {
      await request(server())
        .get('/api/riesgo/citas')
        .set('Authorization', `Bearer ${a.token}`)
        .expect(400);
    });
  });

  describe('autenticación (401)', () => {
    it('debería responder 401 sin token', async () => {
      const { desde, hasta } = rango();
      await consultar(null, desde, hasta).expect(401);
    });

    it('debería responder 401 con un token corrupto', async () => {
      const { desde, hasta } = rango();
      await request(server())
        .get('/api/riesgo/citas')
        .query({ desde, hasta })
        .set('Authorization', 'Bearer token.corrupto.invalido')
        .expect(401);
    });
  });

  describe('GET /api/citas/hoy no cambia (el dashboard no muestra riesgo)', () => {
    it('debería mantener exactamente los campos del dashboard de US-06', async () => {
      const res = await request(server())
        .get('/api/citas/hoy')
        .set('Authorization', `Bearer ${a.token}`)
        .expect(200);
      const items = res.body as Record<string, unknown>[];

      expect(items.length).toBeGreaterThan(0);
      for (const item of items) {
        expect(Object.keys(item).sort()).toEqual([
          'duracionMin',
          'estado',
          'fecha',
          'hora',
          'id',
          'inicio',
          'pacienteNombre',
          'tipoConsulta',
        ]);
      }
    });
  });

  describe('la foto de riesgo.evaluacion coincide con la ruta', () => {
    let logs: jest.SpyInstance;

    beforeAll(() => {
      logs = jest.spyOn(Logger.prototype, 'log');
    });

    afterAll(() => {
      logs.mockRestore();
    });

    const fotos = (): Promise<
      { cita_id: string; nivel: string; motivos: string[]; version: string }[]
    > =>
      datos.query(
        `SELECT cita_id::text AS cita_id, nivel, motivos, version_parametros AS version
           FROM evaluaciones_riesgo ORDER BY evaluada_en, cita_id`,
      );

    const tick = async (): Promise<void> => {
      const enCurso = app.get(PlanificadorRiesgo).ejecutarEvaluacion();
      expect(enCurso).not.toBeNull();
      await enCurso;
    };

    it('debería guardar una foto por cita vigente y futura con el mismo nivel y motivos que la ruta', async () => {
      // Act
      await tick();
      const ruta = await riesgoDe(a);
      const guardadas = await fotos();

      // Assert: cada cita de A tiene su foto, igual a la ruta.
      for (const cita of ruta.citas) {
        const foto = guardadas.filter((f) => f.cita_id === cita.citaId);
        expect(foto).toHaveLength(1);
        expect(foto[0]).toMatchObject({
          nivel: cita.nivel,
          motivos: cita.motivos,
          version: PARAMETROS_RIESGO.version,
        });
      }
      // El barrido es global (todos los tenants y profesionales).
      const conFoto = guardadas.map((f) => f.cita_id);
      expect(conFoto).toContain(ids.otroTenant);
      expect(conFoto).toContain(ids.otroProfesional);
      // Las que no aplican no tienen foto.
      for (const clave of ['empezada', 'cancelada', 'asistio']) {
        expect(conFoto).not.toContain(ids[clave]);
      }
    });

    it('no debería guardar otra foto si ningún nivel cambió', async () => {
      const antes = (await fotos()).length;

      await tick();

      expect(await fotos()).toHaveLength(antes);
    });

    it('debería pasar a bajo una cita al confirmarla y guardar solo esa foto nueva', async () => {
      // Arrange
      const antes = (await fotos()).length;
      await fijarEstado(ids.medioSinConfirmar, 'confirmada');

      // Act
      const ruta = await riesgoDe(a);
      await tick();

      // Assert
      expect(porId(ruta, ids.medioSinConfirmar)).toMatchObject({
        nivel: 'bajo',
        motivos: ['confirmada'],
        sugerencia: null,
      });
      const guardadas = await fotos();
      expect(guardadas).toHaveLength(antes + 1);
      expect(guardadas[guardadas.length - 1]).toMatchObject({
        cita_id: ids.medioSinConfirmar,
        nivel: 'bajo',
        motivos: ['confirmada'],
      });
    });

    it('debería registrar el tick solo con conteos, sin ids de citas ni de pacientes ni niveles', () => {
      const eventos = logs.mock.calls
        .map(([mensaje]) => mensaje as unknown)
        .filter(
          (m): m is Record<string, unknown> =>
            typeof m === 'object' &&
            m !== null &&
            (m as { evento?: unknown }).evento === 'riesgo.evaluacion',
        );

      expect(eventos.length).toBeGreaterThanOrEqual(3);
      for (const evento of eventos) {
        expect(Object.keys(evento).sort()).toEqual([
          'evaluadas',
          'evento',
          'fotos',
          'msg',
          'truncado',
        ]);
      }
      const texto = JSON.stringify(logs.mock.calls);
      for (const id of [...Object.values(ids), ...pacientes]) {
        expect(texto).not.toContain(id);
      }
      expect(texto).not.toMatch(/"(alto|medio|bajo)"/);
      expect(texto).not.toContain(NOMBRE_PACIENTE);
    });
  });

  describe('con RIESGO_CITA_ACTIVO=false', () => {
    let apagada: INestApplication;
    let avisos: jest.SpyInstance;
    const anterior = process.env.RIESGO_CITA_ACTIVO;

    beforeAll(async () => {
      // El ConfigModule de AppModule valida el entorno AL IMPORTARSE: para
      // leer `false` hace falta una copia nueva de AppModule (y de Nest).
      // `require` y no `import()`: sin --experimental-vm-modules, Jest no
      // admite el import dinámico nativo que emite `module: nodenext`.
      process.env.RIESGO_CITA_ACTIVO = 'false';
      let comun!: typeof import('@nestjs/common');
      let TestAislado!: typeof Test;
      let AppModuleApagado!: typeof AppModule;
      jest.isolateModules(() => {
        /* eslint-disable @typescript-eslint/no-require-imports */
        comun = require('@nestjs/common') as typeof import('@nestjs/common');
        avisos = jest.spyOn(comun.Logger.prototype, 'warn');
        TestAislado = (
          require('@nestjs/testing') as typeof import('@nestjs/testing')
        ).Test;
        AppModuleApagado = (
          require('../src/app.module') as typeof import('../src/app.module')
        ).AppModule;
        /* eslint-enable @typescript-eslint/no-require-imports */
      });
      const modulo = await TestAislado.createTestingModule({
        imports: [AppModuleApagado],
      }).compile();
      apagada = modulo.createNestApplication();
      apagada.setGlobalPrefix('api');
      apagada.useGlobalPipes(
        new comun.ValidationPipe({ whitelist: true, transform: true }),
      );
      await apagada.init();
    });

    afterAll(async () => {
      await apagada?.close();
      avisos?.mockRestore();
      process.env.RIESGO_CITA_ACTIVO = anterior;
    });

    it('debería responder { activo: false, evaluadoEn, citas: [] } aunque A tenga citas en riesgo', async () => {
      const { desde, hasta } = rango();
      const res = await request(apagada.getHttpServer() as App)
        .get('/api/riesgo/citas')
        .query({ desde, hasta })
        .set('Authorization', `Bearer ${a.token}`)
        .expect(200);
      const body = res.body as RiesgoCitasBody;

      expect(Object.keys(body).sort()).toEqual([
        'activo',
        'citas',
        'evaluadoEn',
      ]);
      expect(body.activo).toBe(false);
      expect(body.citas).toEqual([]);
      expect(Number.isNaN(new Date(body.evaluadoEn).getTime())).toBe(false);
    });

    it('debería seguir exigiendo token (401)', async () => {
      const { desde, hasta } = rango();
      await request(apagada.getHttpServer() as App)
        .get('/api/riesgo/citas')
        .query({ desde, hasta })
        .expect(401);
    });

    it('debería avisar riesgo.desactivado al arrancar', () => {
      const eventos = avisos.mock.calls.map(
        ([m]) => (m as { evento?: unknown } | undefined)?.evento,
      );

      expect(eventos).toContain('riesgo.desactivado');
    });
  });
});
