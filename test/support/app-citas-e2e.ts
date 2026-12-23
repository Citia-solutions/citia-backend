import { INestApplication, ValidationPipe } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import { TypeOrmModule, TypeOrmModuleOptions } from '@nestjs/typeorm';
import request from 'supertest';
import { App } from 'supertest/types';
import { DataSource } from 'typeorm';

import { AuthModule } from '../../src/modules/auth/auth.module';
import { CitaModule } from '../../src/modules/cita/cita.module';
import { CambioCitaOrmEntity } from '../../src/modules/cita/infrastructure/persistence/cambio-cita.orm-entity';
import { CitaOrmEntity } from '../../src/modules/cita/infrastructure/persistence/cita.orm-entity';
import { EnlaceCitaOrmEntity } from '../../src/modules/cita/infrastructure/persistence/enlace-cita.orm-entity';
import { HorarioAtencionFechaOrmEntity } from '../../src/modules/horario/infrastructure/persistence/horario-atencion-fecha.orm-entity';
import { HorarioAtencionOrmEntity } from '../../src/modules/horario/infrastructure/persistence/horario-atencion.orm-entity';
import { AceptacionTerminosOrmEntity } from '../../src/modules/paciente/infrastructure/persistence/aceptacion-terminos.orm-entity';
import { PacienteOrmEntity } from '../../src/modules/paciente/infrastructure/persistence/paciente.orm-entity';
import { PacienteModule } from '../../src/modules/paciente/paciente.module';
import { TenantOrmEntity } from '../../src/modules/tenant/infrastructure/persistence/tenant.orm-entity';
import { UsuarioOrmEntity } from '../../src/modules/usuario/infrastructure/persistence/usuario.orm-entity';
import { UsuariosModule } from '../../src/modules/usuario/usuarios.module';
import { EventoSalidaOrmEntity } from '../../src/shared/infrastructure/salida/evento-salida.orm-entity';

/**
 * Arnés de las e2e de US-08 (ficha del paciente, corrección de un cierre y
 * citas sin cerrar): la misma pila que `test/pacientes.e2e-spec.ts`
 * (`UsuariosModule`, `AuthModule`, `PacienteModule`, `CitaModule`, prefijo
 * `api` y el `ValidationPipe` de `main.ts`) contra la base de test
 * (`TEST_DB_*`, `synchronize` + `dropSchema`). Registro y login por HTTP:
 * tenant y usuario salen del token.
 */

process.env.JWT_SECRET = process.env.JWT_SECRET ?? 'test-secret-e2e';
process.env.JWT_EXPIRES_IN = process.env.JWT_EXPIRES_IN ?? '1d';

const configuracion: TypeOrmModuleOptions = {
  type: 'postgres',
  host: process.env.TEST_DB_HOST ?? 'localhost',
  port: parseInt(process.env.TEST_DB_PORT ?? '5432'),
  username: process.env.TEST_DB_USER ?? 'postgres',
  password: process.env.TEST_DB_PASS ?? 'postgres',
  database: process.env.TEST_DB_NAME ?? 'citia_test',
  entities: [
    TenantOrmEntity,
    UsuarioOrmEntity,
    PacienteOrmEntity,
    AceptacionTerminosOrmEntity,
    CitaOrmEntity,
    CambioCitaOrmEntity,
    EnlaceCitaOrmEntity,
    // CitaModule importa HorarioModule (ADR-18).
    HorarioAtencionOrmEntity,
    HorarioAtencionFechaOrmEntity,
    EventoSalidaOrmEntity,
  ],
  synchronize: true, // SOLO aquí: BD efímera de test, nunca dev/prod
  dropSchema: true,
};

export interface Credenciales {
  nombreTenant: string;
  email: string;
  password: string;
  nombreCompleto: string;
}

export interface Profesional {
  token: string;
  tenantId: string;
  usuarioId: string;
}

export interface AppCitasE2e {
  app: INestApplication;
  datos: DataSource;
  server: () => App;
  /** Registra la clínica y su profesional, y entra: el token y sus ids. */
  registrarYEntrar: (cred: Credenciales) => Promise<Profesional>;
  /** Crea una cita por HTTP (con un paciente nuevo o uno existente) y devuelve su id y el del paciente. */
  crearCita: (
    token: string,
    opciones?: { inicio?: Date; pacienteId?: string; correo?: string },
  ) => Promise<{ id: string; pacienteId: string }>;
}

export async function levantarAppCitas(): Promise<AppCitasE2e> {
  const modulo = await Test.createTestingModule({
    imports: [
      ConfigModule.forRoot({ isGlobal: true }),
      TypeOrmModule.forRoot(configuracion),
      UsuariosModule,
      AuthModule,
      PacienteModule,
      CitaModule,
    ],
  }).compile();

  const app = modulo.createNestApplication();
  app.setGlobalPrefix('api');
  app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
  await app.init();

  const server = (): App => app.getHttpServer() as App;
  const datos = app.get(DataSource);

  const registrarYEntrar = async (cred: Credenciales): Promise<Profesional> => {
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
  const crearCita: AppCitasE2e['crearCita'] = async (token, opciones = {}) => {
    correlativo += 1;
    const inicio =
      opciones.inicio ?? new Date(Date.now() + (1 + correlativo) * 86_400_000);
    const res = await request(server())
      .post('/api/citas')
      .set('Authorization', `Bearer ${token}`)
      .send({
        inicio: inicio.toISOString(),
        duracionMin: 45,
        tipoConsulta: 'Control',
        ...(opciones.pacienteId
          ? { pacienteId: opciones.pacienteId }
          : {
              paciente: {
                nombre: `Paciente ${correlativo}`,
                telefono: '+56 9 1234 5678',
                correo: opciones.correo ?? `paciente${correlativo}@correo.cl`,
                consentimiento: true,
                terminosVersion: '1.0',
              },
            }),
      })
      .expect(201);
    const body = res.body as { id: string; pacienteId: string };
    return { id: body.id, pacienteId: body.pacienteId };
  };

  return { app, datos, server, registrarYEntrar, crearCita };
}
