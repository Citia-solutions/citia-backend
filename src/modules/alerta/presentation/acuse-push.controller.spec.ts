import { INestApplication, ValidationPipe } from '@nestjs/common';
import { GUARDS_METADATA } from '@nestjs/common/constants';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { App } from 'supertest/types';

import { METADATA_LIMITES_TASA } from '../../../shared/presentation/limitar-tasa.decorator';
import { HorarioPublicoController } from '../../horario/presentation/horario-publico.controller';
import { PortalPacienteController } from '../../portal-paciente/presentation/portal-paciente.controller';
import { SolicitudesPublicasController } from '../../solicitud/presentation/solicitudes-publicas.controller';
import { AcusePushService } from '../application/acuse-push.service';
import { AcusePushController } from './acuse-push.controller';

const ENVIO = '5f0c0000-0000-4000-8000-00000000000a';
const RUTA = '/api/publico/push/acuse';

describe('AcusePushController (US-05, ADR-19 §4)', () => {
  let app: INestApplication;
  let acusar: jest.Mock;

  const http = () => request(app.getHttpServer() as App);

  beforeAll(async () => {
    acusar = jest.fn().mockResolvedValue(undefined);
    const modulo = await Test.createTestingModule({
      // Las otras rutas públicas van ANTES: si una capturara el acuse, ganaría.
      controllers: [
        SolicitudesPublicasController,
        HorarioPublicoController,
        PortalPacienteController,
        AcusePushController,
      ],
    })
      .useMocker((token) => (token === AcusePushService ? { acusar } : {}))
      .compile();
    app = modulo.createNestApplication({ logger: false });
    app.setGlobalPrefix('api');
    app.useGlobalPipes(
      new ValidationPipe({ whitelist: true, transform: true }),
    );
    await app.init();
  });

  beforeEach(() => acusar.mockClear());
  afterAll(() => app.close());

  it('es anónimo y lleva el cubo acusePush', () => {
    const metodo = Object.getOwnPropertyDescriptor(
      AcusePushController.prototype,
      'acusar',
    )?.value as object;
    expect(Reflect.getMetadata(METADATA_LIMITES_TASA, metodo)).toEqual([
      'acusePush',
    ]);
    expect(
      Reflect.getMetadata(GUARDS_METADATA, AcusePushController),
    ).toBeUndefined();
  });

  it('acusa el envío: 204 sin cuerpo, y ninguna otra ruta pública lo captura', async () => {
    const res = await http().post(RUTA).send({ envioId: ENVIO }).expect(204);
    expect(res.text).toBe('');
    expect(acusar).toHaveBeenCalledWith(ENVIO);
  });

  it.each<[string, object | string | undefined]>([
    ['sin cuerpo', undefined],
    ['vacío', {}],
    ['que no es uuid', { envioId: '1' }],
    ['null', { envioId: null }],
    ['una lista', { envioId: [ENVIO] }],
    ['un objeto', { envioId: { $ne: 1 } }],
    ['el cuerpo es una lista', [ENVIO]],
  ])('%s: la misma respuesta, sin tocar nada', async (_caso, cuerpo) => {
    const res = await http().post(RUTA).send(cuerpo).expect(204);
    expect(res.text).toBe('');
    expect(acusar).not.toHaveBeenCalled();
  });
});
