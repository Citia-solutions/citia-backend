// PRIMERO: entorno de test (planificador apagado, base de test en DB_*), antes
// de que se arme el ConfigModule.
import './support/entorno-app-e2e';

import { createECDH } from 'node:crypto';

import { INestApplication, ValidationPipe } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import { TypeOrmModule } from '@nestjs/typeorm';
import request from 'supertest';
import { App } from 'supertest/types';
import { DataSource } from 'typeorm';

import { AlertaModule } from '../src/modules/alerta/alerta.module';
import { EnviarPushService } from '../src/modules/alerta/application/enviar-push.service';
import {
  CanalPush,
  TipoResultadoPush,
} from '../src/modules/alerta/domain/canal-push';
import { AuthModule } from '../src/modules/auth/auth.module';
import { EnlacesCitaService } from '../src/modules/cita/application/enlaces-cita.service';
import { CitaModule } from '../src/modules/cita/cita.module';
import { PacienteModule } from '../src/modules/paciente/paciente.module';
import { PortalPacienteModule } from '../src/modules/portal-paciente/portal-paciente.module';
import { SolicitudModule } from '../src/modules/solicitud/solicitud.module';
import { TenantModule } from '../src/modules/tenant/tenant.module';
import { UsuariosModule } from '../src/modules/usuario/usuarios.module';
import { TransactionRunner } from '../src/shared/application/transaction-runner';
import { validarEntorno } from '../src/shared/infrastructure/config/entorno';
import { PlanificadorSalida } from '../src/shared/infrastructure/planificacion/planificador-salida';
import { ObservabilidadModule } from '../src/shared/observabilidad.module';
import { PlanificacionModule } from '../src/shared/planificacion.module';
import { CanalPushFalso } from './support/alertas-en-memoria';

/**
 * La campana y los avisos push de punta a punta (US-05, entregas 1a y 2) con
 * PostgreSQL real: el paciente actúa desde su enlace o el formulario público,
 * el outbox se despacha a mano y la alerta aparece en `/api/alertas`.
 *
 * Ninguna llamada a la red: `CanalPush` se reemplaza por uno falso, y el job
 * se corre a mano.
 *
 * ⚠️ REQUIERE PostgreSQL real (vars TEST_DB_*), con synchronize + dropSchema.
 */

const DIA = 24 * 60 * 60 * 1000;

const FORMULARIO = {
  rut: '15.678.901-1',
  nombrePaciente: 'Solicitante Uno',
  telefono: '+56 9 6666 6666',
  correo: 'solicitante@mail.com',
  motivo: 'Control',
  preferenciaHoraria: 'mañanas',
  consentimiento: true,
  terminosVersion: '1.0',
};

interface AlertaBody {
  id: string;
  tipo: string;
  ocurridaEn: string;
  leidaEn: string | null;
  citaId: string | null;
  solicitudId: string | null;
  inicioCita: string | null;
  pacienteNombre: string | null;
}
interface PaginaBody {
  alertas: AlertaBody[];
  siguienteCursor: string | null;
}
interface ResumenBody {
  noLeidas: number;
  ultimaEn: string | null;
  ultimoAvisoEn: string | null;
}
interface DispositivoBody {
  id: string;
  nombre: string;
  verificadoEn: string;
}
interface ContenidoBody {
  envioId: string;
  alertaId: string;
  titulo: string;
  cuerpo: string;
  url: string;
}
interface EnvioFila {
  id: string;
  estado: string;
  ultimo_error: string | null;
  recibido_en: Date | null;
}
interface CitaBody {
  id: string;
  inicio: string;
}
interface Organizacion {
  token: string;
  tenantId: string;
  tenantSlug: string;
}

describe('Alertas /api/alertas (e2e con Postgres)', () => {
  let app: INestApplication;
  let datos: DataSource;
  let a: Organizacion;
  let b: Organizacion;
  let siguiente = 0;
  const canal = new CanalPushFalso();

  const server = (): App => app.getHttpServer() as App;

  const despacharOutbox = async (): Promise<void> => {
    await app.get(PlanificadorSalida).ejecutarDespacho();
  };

  const registrar = async (n: string): Promise<Organizacion> => {
    const cred = {
      nombreTenant: `Clinica Alertas ${n}`,
      email: `admin@alertas-${n}.com`,
      password: 'password1234',
      nombreCompleto: `Dra. Alertas ${n}`,
    };
    const reg = await request(server())
      .post('/api/usuarios')
      .send(cred)
      .expect(201);
    const { tenantSlug, tenantId } = reg.body as Organizacion;
    const login = await request(server())
      .post('/api/auth/login')
      .send({ tenantSlug, email: cred.email, password: cred.password })
      .expect(200);
    const { accessToken } = login.body as { accessToken: string };
    return { token: accessToken, tenantId, tenantSlug };
  };

  /** Una cita futura de la organización y el token del enlace del paciente. */
  const crearCita = async (
    org: Organizacion,
    nombre: string,
  ): Promise<{ cita: CitaBody; enlace: string }> => {
    siguiente++;
    const inicio = new Date(Date.now() + (2 + siguiente) * DIA);
    inicio.setUTCSeconds(0, 0);
    const res = await request(server())
      .post('/api/citas')
      .set('Authorization', `Bearer ${org.token}`)
      .send({
        inicio: inicio.toISOString(),
        duracionMin: 45,
        tipoConsulta: 'Control',
        paciente: {
          nombre,
          telefono: '+56 9 8765 4321',
          correo: `paciente${siguiente}@correo.cl`,
          consentimiento: true,
          terminosVersion: '1.0',
        },
      })
      .expect(201);
    const cita = res.body as CitaBody;
    const enlace = await app
      .get(TransactionRunner)
      .run((tx) =>
        app.get(EnlacesCitaService).asegurarActivo(cita.id, org.tenantId, tx),
      );
    return { cita, enlace };
  };

  const comoPaciente = (ruta: string, enlace: string, cuerpo: object = {}) =>
    request(server())
      .post(`/api/publico/cita/${ruta}`)
      .set('X-Enlace-Cita', enlace)
      .send(cuerpo);

  const solicitar = (slug: string, cuerpo: object = FORMULARIO) =>
    request(server()).post(`/api/publico/${slug}/solicitudes`).send(cuerpo);

  const listar = async (org: Organizacion, query = ''): Promise<PaginaBody> =>
    (
      await request(server())
        .get(`/api/alertas${query}`)
        .set('Authorization', `Bearer ${org.token}`)
        .expect(200)
    ).body as PaginaBody;

  const resumen = async (org: Organizacion): Promise<ResumenBody> =>
    (
      await request(server())
        .get('/api/alertas/resumen')
        .set('Authorization', `Bearer ${org.token}`)
        .expect(200)
    ).body as ResumenBody;

  const marcar = (org: Organizacion, cuerpo: object) =>
    request(server())
      .post('/api/alertas/leidas')
      .set('Authorization', `Bearer ${org.token}`)
      .send(cuerpo);

  beforeAll(async () => {
    const moduleFixture = await Test.createTestingModule({
      imports: [
        ConfigModule.forRoot({ isGlobal: true, validate: validarEntorno }),
        TypeOrmModule.forRoot({
          type: 'postgres',
          host: process.env.DB_HOST,
          port: Number(process.env.DB_PORT),
          username: process.env.DB_USER,
          password: process.env.DB_PASS,
          database: process.env.DB_NAME,
          autoLoadEntities: true,
          synchronize: true, // SOLO aquí: BD efímera de test
          dropSchema: true,
        }),
        ObservabilidadModule,
        AuthModule,
        TenantModule,
        UsuariosModule,
        PacienteModule,
        CitaModule,
        SolicitudModule,
        PortalPacienteModule,
        AlertaModule,
        PlanificacionModule,
      ],
    })
      .overrideProvider(CanalPush)
      .useValue(canal)
      .compile();

    // Igual que src/main.ts.
    app = moduleFixture.createNestApplication();
    app.setGlobalPrefix('api');
    app.useGlobalPipes(
      new ValidationPipe({ whitelist: true, transform: true }),
    );
    await app.init();
    datos = app.get(DataSource);

    a = await registrar('a');
    b = await registrar('b');
  }, 60_000);

  // Cada caso parte con la campana vacía y sin hechos pendientes.
  beforeEach(async () => {
    await despacharOutbox();
    // CASCADE: los envíos cuelgan de su alerta.
    await datos.query('TRUNCATE alertas CASCADE');
    await datos.query('DELETE FROM alertas_dispositivos');
    canal.enviados.length = 0;
    canal.respuestas.length = 0;
    await datos.query('DELETE FROM solicitudes_cita');
  });

  afterAll(async () => {
    await app?.close();
  });

  it('se conecta a la base de test', () => {
    expect(datos.options.database).toBe(
      process.env.TEST_DB_NAME ?? 'citia_test',
    );
  });

  it('sin alertas: lista vacía y resumen en cero', async () => {
    expect(await listar(a)).toEqual({ alertas: [], siguienteCursor: null });
    expect(await resumen(a)).toEqual({
      noLeidas: 0,
      ultimaEn: null,
      ultimoAvisoEn: null,
    });
  });

  describe('el paciente actúa desde su enlace', () => {
    it('cancela: la alerta aparece al despachar el outbox, solo en su organización', async () => {
      // Arrange
      const { cita, enlace } = await crearCita(a, 'Ana Cancela');

      // Act
      await comoPaciente('cancelar', enlace).expect(200);
      const antes = await listar(a);
      await despacharOutbox();
      // Un segundo despacho no la duplica
      await despacharOutbox();

      // Assert
      expect(antes.alertas).toEqual([]);
      const { alertas } = await listar(a);
      expect(alertas).toHaveLength(1);
      expect(alertas[0]).toMatchObject({
        tipo: 'cita_cancelada',
        leidaEn: null,
        citaId: cita.id,
        solicitudId: null,
        inicioCita: cita.inicio,
        pacienteNombre: 'Ana Cancela',
      });
      expect(Object.keys(alertas[0]).sort()).toEqual([
        'citaId',
        'id',
        'inicioCita',
        'leidaEn',
        'ocurridaEn',
        'pacienteNombre',
        'solicitudId',
        'tipo',
      ]);
      expect(await resumen(a)).toEqual({
        noLeidas: 1,
        ultimaEn: alertas[0].ocurridaEn,
        ultimoAvisoEn: alertas[0].ocurridaEn,
      });
      expect(await listar(b)).toEqual({ alertas: [], siguienteCursor: null });
      expect(await resumen(b)).toEqual({
        noLeidas: 0,
        ultimaEn: null,
        ultimoAvisoEn: null,
      });
    });

    it('pide otra hora: la alerta trae la cita, la solicitud y la hora', async () => {
      // Arrange
      const { cita, enlace } = await crearCita(a, 'Olga Otra Hora');

      // Act
      await comoPaciente('otra-hora', enlace, {
        preferencia: 'tardes',
      }).expect(201);
      await despacharOutbox();

      // Assert
      const { alertas } = await listar(a);
      expect(alertas).toHaveLength(1);
      expect(alertas[0]).toMatchObject({
        tipo: 'otra_hora_solicitada',
        citaId: cita.id,
        inicioCita: cita.inicio,
        pacienteNombre: 'Olga Otra Hora',
        leidaEn: null,
      });
      expect(alertas[0].solicitudId).not.toBeNull();
    });

    // La petición se cierra sin pasar por la bandeja (ADR-19 §3, DT-32).
    const leidasPorTipo = async (): Promise<Record<string, boolean>> =>
      Object.fromEntries(
        (await listar(a)).alertas.map((x) => [x.tipo, x.leidaEn !== null]),
      );

    it('pide otra hora y después cancela: solo queda sin leer la cancelación', async () => {
      // Arrange
      const { enlace } = await crearCita(a, 'Elena Se Arrepiente');
      await comoPaciente('otra-hora', enlace, {
        preferencia: 'tardes',
      }).expect(201);
      await despacharOutbox();
      expect(await leidasPorTipo()).toEqual({ otra_hora_solicitada: false });

      // Act — el segundo despacho entrega el hecho que publicó el primero
      await comoPaciente('cancelar', enlace).expect(200);
      await despacharOutbox();
      await despacharOutbox();

      // Assert
      expect(await leidasPorTipo()).toEqual({
        otra_hora_solicitada: true,
        cita_cancelada: false,
      });
    });

    it('pide otra hora y el profesional mueve la cita desde el voucher: queda leída', async () => {
      // Arrange
      const { cita, enlace } = await crearCita(a, 'Mario Movido');
      await comoPaciente('otra-hora', enlace, {
        preferencia: 'tardes',
      }).expect(201);
      await despacharOutbox();

      // Act
      const nueva = new Date(new Date(cita.inicio).getTime() + 30 * DIA);
      await request(server())
        .patch(`/api/citas/${cita.id}/reagendar`)
        .set('Authorization', `Bearer ${a.token}`)
        .send({ inicio: nueva.toISOString() })
        .expect(200);
      await despacharOutbox();
      await despacharOutbox();

      // Assert
      expect(await leidasPorTipo()).toEqual({ otra_hora_solicitada: true });
    });
  });

  it('lo que hace el profesional no genera alerta', async () => {
    // Arrange
    const { cita } = await crearCita(a, 'Pedro Sin Aviso');

    // Act
    for (const accion of ['confirmar', 'cancelar']) {
      await request(server())
        .patch(`/api/citas/${cita.id}/${accion}`)
        .set('Authorization', `Bearer ${a.token}`)
        .send({})
        .expect(200);
    }
    await despacharOutbox();

    // Assert
    expect((await listar(a)).alertas).toEqual([]);
  });

  describe('formulario público', () => {
    it('una solicitud nueva genera la alerta y rechazarla la deja leída', async () => {
      // Act
      await solicitar(a.tenantSlug).expect(202);
      await despacharOutbox();

      // Assert
      const [alerta] = (await listar(a)).alertas;
      expect(alerta).toMatchObject({
        tipo: 'solicitud_recibida',
        citaId: null,
        inicioCita: null,
        pacienteNombre: 'Solicitante Uno',
        leidaEn: null,
      });
      expect((await listar(b)).alertas).toEqual([]);

      // Act
      await request(server())
        .post(`/api/solicitudes/${alerta.solicitudId}/rechazar`)
        .set('Authorization', `Bearer ${a.token}`)
        .expect(200);
      await despacharOutbox();

      // Assert
      expect((await resumen(a)).noLeidas).toBe(0);
      expect((await listar(a)).alertas[0].leidaEn).not.toBeNull();
    });

    it('el 202 es idéntico se guarde o no la solicitud, y solo la guardada publica', async () => {
      // Arrange
      const contarHechos = async (): Promise<number> => {
        const [{ n }] = await datos.query<{ n: number }[]>(
          `SELECT count(*)::int AS n FROM eventos_salida
            WHERE nombre = 'SolicitudCitaRecibida'`,
        );
        return n;
      };
      const antes = await contarHechos();
      // Todo lo que podría delatar la diferencia. La fecha y el id de la
      // petición cambian siempre.
      const visible = (res: request.Response) => {
        const cabeceras = { ...(res.headers as Record<string, string>) };
        delete cabeceras.date;
        delete cabeceras['x-request-id'];
        return { status: res.status, texto: res.text, cabeceras };
      };

      // Act
      const guardada = await solicitar(a.tenantSlug).expect(202);
      const yaAbierta = await solicitar(a.tenantSlug).expect(202);
      const sinOrganizacion = await solicitar('no-existe').expect(202);

      // Assert
      expect(visible(yaAbierta)).toEqual(visible(guardada));
      expect(visible(sinOrganizacion)).toEqual(visible(guardada));
      expect(await contarHechos()).toBe(antes + 1);
    });
  });

  describe('marcar leídas y paginar', () => {
    it('por ids, sin tocar las de otra organización; con hasta, el resto', async () => {
      // Arrange — dos alertas en a y una en b
      for (const [org, nombre] of [
        [a, 'Uno'],
        [a, 'Dos'],
        [b, 'Ajeno'],
      ] as const) {
        const { enlace } = await crearCita(org, nombre);
        await comoPaciente('cancelar', enlace).expect(200);
      }
      await despacharOutbox();
      const [reciente, antigua] = (await listar(a)).alertas;
      const [ajena] = (await listar(b)).alertas;

      // Act & Assert — un id ajeno se ignora sin decirlo
      const porIds = await marcar(a, {
        ids: [antigua.id, ajena.id],
      }).expect(200);
      expect(porIds.body).toEqual({ noLeidas: 1 });
      expect((await resumen(b)).noLeidas).toBe(1);
      expect(
        (await listar(a, '?estado=no_leidas')).alertas.map((x) => x.id),
      ).toEqual([reciente.id]);

      const conHasta = await marcar(a, { hasta: reciente.ocurridaEn }).expect(
        200,
      );
      expect(conHasta.body).toEqual({ noLeidas: 0 });
      expect((await resumen(b)).noLeidas).toBe(1);

      // El historial sigue completo, por páginas
      const primera = await listar(a, '?limite=1');
      expect(primera.alertas.map((x) => x.id)).toEqual([reciente.id]);
      expect(primera.siguienteCursor).not.toBeNull();
      const segunda = await listar(
        a,
        `?limite=1&cursor=${primera.siguienteCursor}`,
      );
      expect(segunda.alertas.map((x) => x.id)).toEqual([antigua.id]);
      expect(segunda.siguienteCursor).toBeNull();
    });
  });

  describe('web push (entrega 2)', () => {
    const P256DH = createECDH('prime256v1').generateKeys('base64url');
    const AUTH = Buffer.alloc(16, 7).toString('base64url');
    const NO_EXISTE = '5f0c0000-0000-4000-8000-00000000000a';
    const suscripcion = (n: string, extra: object = {}) => ({
      endpoint: `https://fcm.googleapis.com/fcm/send/e2e-${n}`,
      claves: { p256dh: P256DH, auth: AUTH },
      nombre: 'Chrome en Windows',
      ...extra,
    });

    const verificar = (org: Organizacion, cuerpo: object) =>
      request(server())
        .post('/api/alertas/dispositivos')
        .set('Authorization', `Bearer ${org.token}`)
        .send(cuerpo);

    const activar = async (
      org: Organizacion,
      n: string,
    ): Promise<DispositivoBody> =>
      (await verificar(org, suscripcion(n)).expect(200))
        .body as DispositivoBody;

    const dispositivos = async (
      org: Organizacion,
    ): Promise<DispositivoBody[]> =>
      (
        (
          await request(server())
            .get('/api/alertas/dispositivos')
            .set('Authorization', `Bearer ${org.token}`)
            .expect(200)
        ).body as { dispositivos: DispositivoBody[] }
      ).dispositivos;

    const darDeBaja = (org: Organizacion, id: string) =>
      request(server())
        .delete(`/api/alertas/dispositivos/${id}`)
        .set('Authorization', `Bearer ${org.token}`);

    const acusar = (cuerpo?: object) =>
      request(server()).post('/api/publico/push/acuse').send(cuerpo);

    const envios = (): Promise<EnvioFila[]> =>
      datos.query<EnvioFila[]>(
        `SELECT id, estado, ultimo_error, recibido_en
           FROM alertas_envios ORDER BY creado_en, id`,
      );

    const correrJob = () => app.get(EnviarPushService).ejecutar({ lote: 50 });

    /** El paciente de una cita nueva cancela, y el outbox se despacha. */
    const cancelarUna = async (
      org: Organizacion,
      nombre: string,
    ): Promise<CitaBody> => {
      const { cita, enlace } = await crearCita(org, nombre);
      await comoPaciente('cancelar', enlace).expect(200);
      await despacharOutbox();
      return cita;
    };

    it('alta, verificación, lista y baja', async () => {
      // Act — la segunda es una verificación: el mismo dispositivo
      const alta = await activar(a, 'uno');
      const otraVez = await activar(a, 'uno');

      // Assert
      expect(Object.keys(alta).sort()).toEqual([
        'id',
        'nombre',
        'verificadoEn',
      ]);
      expect(otraVez.id).toBe(alta.id);
      expect(await dispositivos(a)).toEqual([otraVez]);
      expect(await dispositivos(b)).toEqual([]);

      // Una baja ajena no hace nada, y responde igual que una propia
      await darDeBaja(b, alta.id).expect(204);
      expect(await dispositivos(a)).toHaveLength(1);
      await darDeBaja(a, alta.id).expect(204);
      await darDeBaja(a, alta.id).expect(204);
      expect(await dispositivos(a)).toEqual([]);
    });

    it('un navegador que cambia de usuario pasa al nuevo, y el aviso pendiente del anterior no le llega', async () => {
      // Arrange
      const deA = await activar(a, 'compartido');
      await cancelarUna(a, 'Paciente De A');
      expect(await envios()).toHaveLength(1);

      // Act
      const deB = await activar(b, 'compartido');
      const resultado = await correrJob();

      // Assert
      expect(deB.id).not.toBe(deA.id);
      expect(await dispositivos(a)).toEqual([]);
      expect(await dispositivos(b)).toHaveLength(1);
      expect(resultado).toMatchObject({ omitidos: 1, enviados: 0 });
      expect(canal.enviados).toEqual([]);
      expect(await envios()).toMatchObject([
        { estado: 'omitido', ultimo_error: 'sin_dispositivo' },
      ]);
    });

    it('cancelación → un aviso por dispositivo, sin el nombre, y el acuse lo marca recibido', async () => {
      // Arrange
      await activar(a, 'pc');
      await activar(a, 'celular');

      // Act
      const cita = await cancelarUna(a, 'Nombre Reservado');
      const resultado = await correrJob();

      // Assert
      expect(resultado).toMatchObject({ procesados: 2, enviados: 2 });
      expect(canal.enviados).toHaveLength(2);
      const [primero, segundo] = canal.enviados.map(
        (m) => JSON.parse(m.contenido) as ContenidoBody,
      );
      expect(primero).toMatchObject({
        titulo: 'Cita cancelada',
        url: `/agenda?cita=${cita.id}`,
      });
      expect(JSON.stringify(canal.enviados)).not.toMatch(/Nombre|Reservado/);
      expect(segundo.alertaId).toBe(primero.alertaId);
      expect(segundo.envioId).not.toBe(primero.envioId);
      // Otro tick no repite nada
      expect((await correrJob()).procesados).toBe(0);

      // Act
      const acuse = await acusar({ envioId: primero.envioId }).expect(204);

      // Assert
      expect(acuse.text).toBe('');
      const recibidos = (await envios()).filter((e) => e.recibido_en !== null);
      expect(recibidos.map((e) => e.id)).toEqual([primero.envioId]);
    });

    it('leerla antes del envío lo omite', async () => {
      await activar(a, 'pc');
      await cancelarUna(a, 'Leída A Tiempo');
      const [{ id }] = (await listar(a)).alertas;
      await marcar(a, { ids: [id] }).expect(200);
      expect(await correrJob()).toMatchObject({ omitidos: 1, enviados: 0 });
      expect(canal.enviados).toEqual([]);
    });

    it('un 410 del servicio da de baja el dispositivo', async () => {
      await activar(a, 'viejo');
      await cancelarUna(a, 'Aviso Perdido');
      canal.respuestas.push({
        tipo: TipoResultadoPush.DISPOSITIVO_VENCIDO,
        codigo: 'http_410',
      });
      expect(await correrJob()).toMatchObject({ vencidos: 1 });
      expect(await dispositivos(a)).toEqual([]);
      expect(await envios()).toMatchObject([
        { estado: 'fallido', ultimo_error: 'http_410' },
      ]);
    });

    it('una confirmación aparece en la campana y no crea envío', async () => {
      await activar(a, 'pc');
      const { enlace } = await crearCita(a, 'Carla Confirma');
      await comoPaciente('confirmar', enlace).expect(200);
      await despacharOutbox();
      expect(await resumen(a)).toMatchObject({
        noLeidas: 1,
        ultimoAvisoEn: null,
      });
      expect(await envios()).toEqual([]);
    });

    it('sin claves VAPID: activo false, el alta responde 409 y la campana funciona', async () => {
      // Arrange
      await activar(a, 'pc');
      const clave = canal.clavePublica;
      canal.clavePublica = null;
      try {
        // Act & Assert
        const res = await request(server())
          .get('/api/alertas/dispositivos/clave')
          .set('Authorization', `Bearer ${a.token}`)
          .expect(200);
        expect(res.body).toEqual({ activo: false, clavePublica: null });
        await verificar(a, suscripcion('otro')).expect(409);
        await cancelarUna(a, 'Solo Campana');
        expect((await resumen(a)).noLeidas).toBe(1);
        expect(await envios()).toEqual([]);
      } finally {
        canal.clavePublica = clave;
      }
    });

    it.each<[string, object]>([
      ['endpoint desconocido', { endpoint: 'https://evil.cl/x' }],
      ['sin claves', { claves: undefined }],
      ['auth corta', { claves: { p256dh: P256DH, auth: 'abc' } }],
      [
        'p256dh fuera de la curva',
        {
          claves: {
            p256dh: Buffer.alloc(65, 4).toString('base64url'),
            auth: AUTH,
          },
        },
      ],
      ['nombre vacío', { nombre: '  ' }],
    ])('400: %s', async (_caso, extra) => {
      await verificar(a, suscripcion('malo', extra)).expect(400);
      expect(await dispositivos(a)).toEqual([]);
    });

    it.each<[string, object | undefined]>([
      ['un id que no existe', { envioId: NO_EXISTE }],
      ['un id que no es uuid', { envioId: 'x' }],
      ['sin id', {}],
      ['sin cuerpo', undefined],
    ])('acuse con %s: 204 sin cuerpo', async (_caso, cuerpo) => {
      const res = await acusar(cuerpo).expect(204);
      expect(res.text).toBe('');
    });
  });

  it.each([
    ['get', '/api/alertas'],
    ['get', '/api/alertas/resumen'],
    ['post', '/api/alertas/leidas'],
    ['get', '/api/alertas/dispositivos'],
    ['get', '/api/alertas/dispositivos/clave'],
    ['post', '/api/alertas/dispositivos'],
    [
      'delete',
      '/api/alertas/dispositivos/5f0c0000-0000-4000-8000-00000000000a',
    ],
  ] as const)('401 sin token: %s %s', async (metodo, ruta) => {
    await request(server())[metodo](ruta).expect(401);
  });

  describe('400', () => {
    it.each([
      'estado=leidas',
      'limite=0',
      'limite=101',
      'limite=x',
      'cursor=hola',
    ])('GET /api/alertas?%s', async (query) => {
      await request(server())
        .get(`/api/alertas?${query}`)
        .set('Authorization', `Bearer ${a.token}`)
        .expect(400);
    });

    const ID = '5f0c0000-0000-4000-8000-00000000000a';
    it.each<[string, object]>([
      ['sin ids ni hasta', {}],
      ['con los dos', { ids: [ID], hasta: '2026-12-27T12:00:00Z' }],
      ['ids vacío', { ids: [] }],
      ['101 ids', { ids: Array.from({ length: 101 }, () => ID) }],
      ['un id que no es uuid', { ids: ['1'] }],
      ['hasta sin zona', { hasta: '2026-12-27T12:00:00' }],
    ])('POST /api/alertas/leidas %s', async (_caso, cuerpo) => {
      await marcar(a, cuerpo).expect(400);
    });
  });
});
