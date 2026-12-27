import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config'; //Realiza la lectura de variables de entorno
import { TypeOrmModule } from '@nestjs/typeorm'; //Integra el orm para conexion con la base de datos

import { AlertaPlanificacionModule } from './modules/alerta/alerta-planificacion.module';
import { AlertaModule } from './modules/alerta/alerta.module';
import { AuthModule } from './modules/auth/auth.module';
import { CitaPlanificacionModule } from './modules/cita/cita-planificacion.module';
import { CitaModule } from './modules/cita/cita.module';
import { HorarioModule } from './modules/horario/horario.module';
import { PacienteModule } from './modules/paciente/paciente.module';
import { PortalPacienteModule } from './modules/portal-paciente/portal-paciente.module';
import { RecordatorioPlanificacionModule } from './modules/recordatorio/recordatorio-planificacion.module';
import { RecordatorioModule } from './modules/recordatorio/recordatorio.module';
import { RiesgoPlanificacionModule } from './modules/riesgo/riesgo-planificacion.module';
import { RiesgoModule } from './modules/riesgo/riesgo.module';
import { SolicitudModule } from './modules/solicitud/solicitud.module';
import { SoportePlanificacionModule } from './modules/soporte/soporte-planificacion.module';
import { SoporteModule } from './modules/soporte/soporte.module';
import { TenantModule } from './modules/tenant/tenant.module';
import { UsuariosModule } from './modules/usuario/usuarios.module';
import {
  Entorno,
  validarEntorno,
} from './shared/infrastructure/config/entorno';
import { LimiteTasaModule } from './shared/limite-tasa.module';
import { ObservabilidadModule } from './shared/observabilidad.module';
import { PlanificacionModule } from './shared/planificacion.module';

@Module({
  imports: [
    //Carga las variables de entorno y las VALIDA al arrancar: si falta o esta
    //mal alguna, la app no arranca y lista todos los errores juntos.
    //Tipos y defaults en shared/infrastructure/config/entorno.ts.
    ConfigModule.forRoot({
      isGlobal: true,
      validate: validarEntorno,
    }),
    //Logs JSON (pino) con id por peticion y redaccion, GET /api/health y
    //latidos de los jobs (ADR-13 §16). Global: se importa solo aqui.
    ObservabilidadModule,
    //Limite de tasa (Fase 3 §6): ThrottlerGuard GLOBAL, en memoria. Solo
    //limita las rutas marcadas con @LimitarTasa(...). Con
    //LIMITE_TASA_ACTIVO=false (default en tests) no limita nada.
    LimiteTasaModule,
    //Configura la confi con postgresql de manera asincrona
    //forRootAsync pq depende de ConfigService
    TypeOrmModule.forRootAsync({
      imports: [ConfigModule], //De donde viene la dependencia
      inject: [ConfigService], //Hacia donde se inyectta
      useFactory: (config: ConfigService<Entorno, true>) => ({
        type: 'postgres',
        host: config.get('DB_HOST', { infer: true }),
        port: config.get('DB_PORT', { infer: true }),
        username: config.get('DB_USER', { infer: true }),
        password: config.get('DB_PASS', { infer: true }),
        database: config.get('DB_NAME', { infer: true }),
        synchronize: false,
        autoLoadEntities: true,
      }),
    }),
    AuthModule, //Modulo de autentificacion
    TenantModule, //Modulo de los tenant
    UsuariosModule, //Modulos de los usuarios
    PacienteModule, //Modulo de pacientes
    //Horario de atencion (ADR-18): habitual por dia y semanas distintas. Lo
    //importan cita, solicitud y portal-paciente; el no importa ninguno.
    HorarioModule,
    CitaModule, //Modulo de citas (dashboard US-06)
    SolicitudModule, //Solicitudes de hora del paciente (via publica, US-02)
    //Portal del paciente (Fase 3, US-04): /api/publico/cita, sin JWT, por el
    //token del enlace. Composicion de cita + solicitud; nadie lo importa.
    PortalPacienteModule,
    //Recordatorios (ADR-13): persistencia y suscriptor del outbox que
    //reconcilia cada cita. Ningun otro modulo lo importa (ADR-13 §1).
    RecordatorioModule,
    //Mensajes a soporte (US-10, ADR-15 §7): POST /api/soporte/mensajes guarda
    //la fila pendiente; el correo lo envia el job de SoportePlanificacionModule.
    //Usa el canal de correo de recordatorio por archivo, sin importarlo (DT-59).
    SoporteModule,
    //Riesgo de la cita (US-07.02, ADR-14 E8): GET /api/riesgo/citas, calculado
    //al leer. Lee citas/cambios/recordatorios/enlaces con SQL propio (ADR-17);
    //no importa paciente y nadie lo importa. RIESGO_CITA_ACTIVO=false la apaga.
    RiesgoModule,
    //Alertas al profesional (US-05, ADR-19): suscriptor del outbox y
    //GET/POST /api/alertas (la campana). No importa modulos de negocio y nadie
    //lo importa; lee usuarios/citas/pacientes/solicitudes con SQL propio.
    AlertaModule,
    //Planificador en proceso (ADR-12 §5): despachador del outbox y purga.
    //Solo aqui, para que las e2e parciales no levanten jobs. Con
    //PLANIFICADOR_ACTIVO=false (default en tests) no programa nada.
    PlanificacionModule,
    //Jobs de recordatorios (envio, reconciliacion de respaldo y tasa de
    //fallo). Mismo criterio que PlanificacionModule.
    RecordatorioPlanificacionModule,
    //Job G1 de cierre de citas (US-07.01): cierra como ghosting las citas
    //pendiente que nadie marco. Mismo criterio que PlanificacionModule; ademas
    //CIERRE_GHOSTING_ACTIVO=false (default) solo cuenta y no escribe nada.
    CitaPlanificacionModule,
    //Job soporte.envio (US-10): cada minuto envia los mensajes a soporte
    //pendientes. Mismo criterio que PlanificacionModule; ademas, sin
    //SOPORTE_CORREO_DESTINO (opcional) no se registra y deja un warn.
    SoportePlanificacionModule,
    //Tarea riesgo.evaluacion (US-07.02, ADR-14 E5): cada 15 min guarda la foto
    //del riesgo de las citas de los proximos 7 dias, solo si cambio el nivel.
    //Mismo criterio que PlanificacionModule; ademas, con
    //RIESGO_CITA_ACTIVO=false (prendido por defecto) no se registra.
    RiesgoPlanificacionModule,
    //Job alertas.purga (US-05): a las 04:20 borra las alertas de mas de 90
    //dias. Mismo criterio que PlanificacionModule.
    AlertaPlanificacionModule,
  ],
})
export class AppModule {}
