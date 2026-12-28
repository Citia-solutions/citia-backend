import { createECDH } from 'node:crypto';

import {
  ExecutionContext,
  INestApplication,
  ValidationPipe,
} from '@nestjs/common';
import { GUARDS_METADATA } from '@nestjs/common/constants';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { App } from 'supertest/types';

import {
  CanalPushFalso,
  DispositivoRepositoryEnMemoria,
  LectorAlertasEnMemoria,
} from '../../../../test/support/alertas-en-memoria';
import { TransaccionesSoporteEnMemoria } from '../../../../test/support/soporte-en-memoria';
import { JwtAuthGuard } from '../../auth/jwt-auth.guard';
import { AlertasService } from '../application/alertas.service';
import { DispositivosService } from '../application/dispositivos.service';
import { AlertasController } from './alertas.controller';
import { DispositivosController } from './dispositivos.controller';

const AHORA = new Date('2026-12-28T12:00:00.000Z');
const RUTA = '/api/alertas/dispositivos';
const P256DH = createECDH('prime256v1').generateKeys('base64url');
const AUTH = Buffer.alloc(16, 7).toString('base64url');
const ENDPOINT = 'https://fcm.googleapis.com/fcm/send/endpoint-secreto';
const CUERPO = {
  endpoint: ENDPOINT,
  claves: { p256dh: P256DH, auth: AUTH },
  nombre: 'Chrome en Windows',
};

/** Con HTTP de verdad, sin base: rutas, validación y códigos. */
describe('DispositivosController (US-05)', () => {
  let app: INestApplication;
  let repo: DispositivoRepositoryEnMemoria;
  let canal: CanalPushFalso;

  const http = () => request(app.getHttpServer() as App);

  beforeEach(async () => {
    repo = new DispositivoRepositoryEnMemoria();
    canal = new CanalPushFalso('la-publica');
    const modulo = await Test.createTestingModule({
      // Con `AlertasController` registrado antes, como en el módulo.
      controllers: [AlertasController, DispositivosController],
      providers: [
        { provide: AlertasService, useValue: {} },
        {
          provide: DispositivosService,
          useValue: new DispositivosService(
            new TransaccionesSoporteEnMemoria(),
            repo,
            new LectorAlertasEnMemoria(),
            canal,
            () => AHORA,
          ),
        },
      ],
    })
      .overrideGuard(JwtAuthGuard)
      .useValue({
        canActivate: (contexto: ExecutionContext) => {
          contexto.switchToHttp().getRequest<{ user: object }>().user = {
            userId: 'yo',
            tenantId: 'tenant-1',
          };
          return true;
        },
      })
      .compile();
    app = modulo.createNestApplication({ logger: false });
    app.setGlobalPrefix('api');
    app.useGlobalPipes(
      new ValidationPipe({ whitelist: true, transform: true }),
    );
    await app.init();
  });

  afterEach(() => app.close());

  it('exige sesión', () => {
    expect(
      Reflect.getMetadata(GUARDS_METADATA, DispositivosController),
    ).toEqual([JwtAuthGuard]);
  });

  it('GET clave, con push y sin él', async () => {
    const con = await http().get(`${RUTA}/clave`).expect(200);
    expect(con.body).toEqual({ activo: true, clavePublica: 'la-publica' });
    canal.clavePublica = null;
    const sin = await http().get(`${RUTA}/clave`).expect(200);
    expect(sin.body).toEqual({ activo: false, clavePublica: null });
  });

  it('alta, lista y baja: nunca salen el endpoint ni las claves', async () => {
    // Act
    const alta = await http()
      .post(RUTA)
      .send({ ...CUERPO, nombre: '  Chrome en Windows ', usuarioId: 'otro' })
      .expect(200);
    const lista = await http().get(RUTA).expect(200);

    // Assert
    const { id } = alta.body as { id: string };
    const esperado = {
      id,
      nombre: 'Chrome en Windows',
      verificadoEn: AHORA.toISOString(),
    };
    expect(alta.body).toEqual(esperado);
    expect(lista.body).toEqual({ dispositivos: [esperado] });
    expect(repo.filas).toEqual([
      expect.objectContaining({
        tenantId: 'tenant-1',
        usuarioId: 'yo',
        endpoint: ENDPOINT,
        claveP256dh: P256DH,
        claveAuth: AUTH,
      }),
    ]);

    // Act & Assert — la segunda baja ya no encuentra nada: igual 204
    for (let i = 0; i < 2; i++) {
      const baja = await http().delete(`${RUTA}/${id}`).expect(204);
      expect(baja.text).toBe('');
    }
    expect(repo.filas).toEqual([]);
  });

  it('DELETE con un id que no es uuid → 400', async () => {
    await http().delete(`${RUTA}/1`).expect(400);
  });

  it('push apagado → 409', async () => {
    canal.clavePublica = null;
    await http().post(RUTA).send(CUERPO).expect(409);
    expect(repo.filas).toEqual([]);
  });

  it.each<[string, object]>([
    ['sin cuerpo', {}],
    ['sin claves', { ...CUERPO, claves: undefined }],
    ['claves que no son un objeto', { ...CUERPO, claves: 'x' }],
    ['claves en una lista', { ...CUERPO, claves: [CUERPO.claves] }],
    ['p256dh corta', { ...CUERPO, claves: { p256dh: AUTH, auth: AUTH } }],
    [
      'p256dh fuera de la curva',
      {
        ...CUERPO,
        claves: {
          p256dh: Buffer.alloc(65, 4).toString('base64url'),
          auth: AUTH,
        },
      },
    ],
    [
      'auth larga',
      { ...CUERPO, claves: { p256dh: P256DH, auth: `${AUTH}AA` } },
    ],
    [
      'auth en base64 común',
      { ...CUERPO, claves: { p256dh: P256DH, auth: `+/${AUTH.slice(2)}` } },
    ],
    ['nombre vacío', { ...CUERPO, nombre: '   ' }],
    ['nombre de 61', { ...CUERPO, nombre: 'x'.repeat(61) }],
    ['endpoint que no es texto', { ...CUERPO, endpoint: 7 }],
    [
      'endpoint fuera de la lista',
      { ...CUERPO, endpoint: 'https://evil.cl/endpoint-secreto' },
    ],
  ])('%s → 400, sin repetir el valor', async (_caso, cuerpo) => {
    const res = await http().post(RUTA).send(cuerpo).expect(400);
    expect(res.text).not.toContain('secreto');
    expect(repo.filas).toEqual([]);
  });

  it('nombre de 60, después de recortar → 200', async () => {
    await http()
      .post(RUTA)
      .send({ ...CUERPO, nombre: ` ${'x'.repeat(60)} ` })
      .expect(200);
  });
});
