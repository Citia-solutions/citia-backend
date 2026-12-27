/**
 * Seed idempotente de datos demo para desarrollo.
 *
 * Puebla la BD con lo mínimo para probar US-06 (dashboard de citas del día,
 * GET /api/citas/hoy):
 *   - 1 Tenant CLINICA + 1 Usuario ADMIN con credenciales FIJAS.
 *   - 3 Pacientes del tenant: dos con su aceptación de los términos (canal
 *     `profesional`, US-11) y una ficha vieja sin aceptación (Camila).
 *   - 6 Citas para HOY con estados variados y horas repartidas.
 *
 * Diseño:
 *   - Reutiliza el dominio y los servicios/repositorios YA wired
 *     (NestFactory.createApplicationContext), heredando bcrypt, generación de
 *     slug, la fábrica Cita.crear() y la máquina de estados. No hace INSERTs
 *     crudos que salten invariantes.
 *   - Idempotente: si el tenant demo ya existe (por slug), borra SOLO sus datos
 *     demo (citas, pacientes, usuarios y el propio tenant) y los recrea. Así se
 *     puede correr N veces sin duplicar por UNIQUE ni acumular basura, y las
 *     citas siempre quedan referidas al "hoy" de la corrida.
 *   - Las horas de inicio se generan como offsets relativos a `new Date()`
 *     (ahora ± minutos), NO con horas absolutas: así caen dentro del "hoy" de
 *     la clínica tanto si el seed corre en el host (hora local) como dentro del
 *     contenedor (UTC).
 *
 * Correr:  npm run seed
 */
import { NestFactory } from '@nestjs/core';
import { DataSource } from 'typeorm';

import { AppModule } from '../app.module';
import {
  Cita,
  EstadoCita,
  OrigenCita,
} from '../modules/cita/domain/cita.entity';
import { CitaRepository } from '../modules/cita/domain/cita.repository';
import { CambioCitaOrmEntity } from '../modules/cita/infrastructure/persistence/cambio-cita.orm-entity';
import { CitaOrmEntity } from '../modules/cita/infrastructure/persistence/cita.orm-entity';
import { EnlaceCitaOrmEntity } from '../modules/cita/infrastructure/persistence/enlace-cita.orm-entity';
import { HorarioAtencionFechaOrmEntity } from '../modules/horario/infrastructure/persistence/horario-atencion-fecha.orm-entity';
import { HorarioAtencionOrmEntity } from '../modules/horario/infrastructure/persistence/horario-atencion.orm-entity';
import { PacientesService } from '../modules/paciente/application/pacientes.service';
import { CATALOGO_TERMINOS_PACIENTE } from '../modules/paciente/domain/terminos-paciente';
import { AceptacionTerminosOrmEntity } from '../modules/paciente/infrastructure/persistence/aceptacion-terminos.orm-entity';
import { PacienteOrmEntity } from '../modules/paciente/infrastructure/persistence/paciente.orm-entity';
import { PacienteResponseDto } from '../modules/paciente/presentation/dto/paciente-response.dto';
import { ConfiguracionRecordatorioOrmEntity } from '../modules/recordatorio/infrastructure/persistence/configuracion-recordatorio.orm-entity';
import { RecordatorioOrmEntity } from '../modules/recordatorio/infrastructure/persistence/recordatorio.orm-entity';
import { SolicitudCitaOrmEntity } from '../modules/solicitud/infrastructure/persistence/solicitud-cita.orm-entity';
import { TipoTenant } from '../modules/tenant/domain/tenant.entity';
import { ITenantRepository } from '../modules/tenant/domain/tenant.repository';
import { TenantOrmEntity } from '../modules/tenant/infrastructure/persistence/tenant.orm-entity';
import { UsuariosService } from '../modules/usuario/application/usuarios.service';
import { UsuarioOrmEntity } from '../modules/usuario/infrastructure/persistence/usuario.orm-entity';

// --- Credenciales demo FIJAS y conocidas ---------------------------------
const DEMO = {
  nombreTenant: 'Clínica Demo',
  // slugify('Clínica Demo') === 'clinica-demo' (se usa para la idempotencia).
  tenantSlug: 'clinica-demo',
  email: 'admin@clinicademo.cl',
  password: 'Demo1234',
  nombreCompleto: 'Admin Demo',
} as const;

// --- Definición de las citas del día (offsets relativos a AHORA) ----------
// Se usan métodos de transición del dominio para materializar estados no
// PENDIENTE, respetando la máquina de estados (nadie asigna `estado` a mano).
type EstadoObjetivo =
  | EstadoCita.PENDIENTE
  | EstadoCita.CONFIRMADA
  | EstadoCita.ASISTIO
  | EstadoCita.CANCELADA
  | EstadoCita.NO_ASISTIO;

interface PlanCita {
  offsetMin: number; // minutos respecto de "ahora" (negativo = en el pasado)
  duracionMin: number;
  tipoConsulta: string;
  pacienteIdx: number; // índice dentro del array de pacientes creados
  estado: EstadoObjetivo;
}

const PLAN_CITAS: PlanCita[] = [
  {
    offsetMin: -60,
    duracionMin: 30,
    tipoConsulta: 'Control',
    pacienteIdx: 0,
    estado: EstadoCita.CONFIRMADA,
  },
  {
    offsetMin: -30,
    duracionMin: 45,
    tipoConsulta: 'Primera consulta',
    pacienteIdx: 1,
    estado: EstadoCita.ASISTIO,
  },
  {
    offsetMin: 30,
    duracionMin: 30,
    tipoConsulta: 'Control',
    pacienteIdx: 2,
    estado: EstadoCita.PENDIENTE,
  },
  {
    offsetMin: 90,
    duracionMin: 60,
    tipoConsulta: 'Evaluación',
    pacienteIdx: 0,
    estado: EstadoCita.CONFIRMADA,
  },
  {
    // En el pasado: desde US-07.01 la inasistencia solo se marca desde la
    // hora de inicio (el dominio lo exige).
    offsetMin: -120,
    duracionMin: 30,
    tipoConsulta: 'Seguimiento',
    pacienteIdx: 1,
    estado: EstadoCita.NO_ASISTIO,
  },
  {
    offsetMin: 210,
    duracionMin: 45,
    tipoConsulta: 'Control',
    pacienteIdx: 2,
    estado: EstadoCita.CANCELADA,
  },
];

// Versión de los términos con la que el admin demo "registra" a los pacientes
// que autorizaron (US-11): la del catálogo.
const TERMINOS_VERSION_DEMO = CATALOGO_TERMINOS_PACIENTE[0].version;

// El correo es obligatorio al crear (ADR-13 §14). Siempre en `example.com`
// (reservado, RFC 2606): con los recordatorios activos, un seed corrido con el
// adaptador de Resend no debe escribirle a un buzón real.
//
// US-11: los de `consentimiento: true` se crean por el alta manual
// (`crearPaciente`), que deja su aceptación de canal `profesional` a nombre
// del admin demo. Camila (`false`) NO: ver el paso 3 del seed.
const PACIENTES = [
  {
    rut: '11.111.111-1',
    nombre: 'María Fernández',
    telefono: '+56 9 1111 1111',
    correo: 'maria.fernandez@example.com',
    consentimiento: true,
  },
  {
    rut: '12.345.678-5',
    nombre: 'Juan Pérez',
    telefono: '+56 9 2222 2222',
    correo: 'juan.perez@example.com',
    consentimiento: true,
  },
  {
    rut: '18.765.432-7',
    nombre: 'Camila Rojas',
    telefono: '+56 9 3333 3333',
    correo: 'camila.rojas@example.com',
    consentimiento: false,
  },
];

// Aplica las transiciones necesarias para llevar una cita nueva (PENDIENTE) al
// estado objetivo, usando SOLO los métodos de dominio. `ahora` es el reloj de
// las marcas de asistencia e inasistencia (solo desde la hora de inicio).
function llevarAEstado(
  cita: Cita,
  objetivo: EstadoObjetivo,
  ahora: Date,
): void {
  switch (objetivo) {
    case EstadoCita.PENDIENTE:
      break;
    case EstadoCita.CONFIRMADA:
      cita.confirmar();
      break;
    case EstadoCita.ASISTIO:
      cita.confirmar();
      cita.marcarAsistencia(ahora);
      break;
    case EstadoCita.NO_ASISTIO:
      cita.confirmar();
      cita.marcarInasistencia(ahora);
      break;
    case EstadoCita.CANCELADA:
      cita.cancelar();
      break;
  }
}

// Borra SOLO los datos del tenant demo, en orden de dependencia de FKs.
async function limpiarDatosDemo(
  dataSource: DataSource,
  tenantId: string,
): Promise<void> {
  await dataSource.transaction(async (m) => {
    // cambios_cita → citas y solicitudes_cita → usuarios/tenants tienen FK.
    // recordatorios → citas y configuraciones_recordatorio → usuarios/tenants
    // también (ADR-13). enlaces_cita → citas (Fase 3). `supresiones_correo`
    // es global: no se toca.
    // alertas → citas, solicitudes_cita, usuarios y tenants (ADR-19, FK
    // RESTRICT): antes que todas. SQL directo, como mensajes_soporte.
    await m.query('DELETE FROM "alertas" WHERE "tenant_id" = $1', [tenantId]);
    await m.delete(RecordatorioOrmEntity, { tenantId });
    await m.delete(ConfiguracionRecordatorioOrmEntity, { tenantId });
    await m.delete(CambioCitaOrmEntity, { tenantId });
    await m.delete(EnlaceCitaOrmEntity, { tenantId });
    await m.delete(SolicitudCitaOrmEntity, { tenantId });
    await m.delete(CitaOrmEntity, { tenantId });
    // aceptaciones_terminos → pacientes/usuarios/tenants (US-11, FK RESTRICT):
    // antes que los pacientes y los usuarios.
    await m.delete(AceptacionTerminosOrmEntity, { tenantId });
    await m.delete(PacienteOrmEntity, { tenantId });
    // mensajes_soporte → usuarios/tenants (US-10, migración 1750000020000).
    // SQL directo: no depende de que la entidad esté registrada en AppModule.
    await m.query('DELETE FROM "mensajes_soporte" WHERE "tenant_id" = $1', [
      tenantId,
    ]);
    // horarios_atencion* → usuarios/tenants (ADR-18, FK RESTRICT).
    await m.delete(HorarioAtencionFechaOrmEntity, { tenantId });
    await m.delete(HorarioAtencionOrmEntity, { tenantId });
    await m.delete(UsuarioOrmEntity, { tenantId });
    await m.delete(TenantOrmEntity, { id: tenantId });
  });
}

async function seed(): Promise<void> {
  const app = await NestFactory.createApplicationContext(AppModule, {
    logger: ['error', 'warn'],
  });

  try {
    const dataSource = app.get(DataSource);
    const tenantRepository = app.get(ITenantRepository, { strict: false });
    const usuariosService = app.get(UsuariosService, { strict: false });
    const pacientesService = app.get(PacientesService, { strict: false });
    const citaRepository = app.get(CitaRepository, { strict: false });

    // 1) Idempotencia: si el tenant demo ya existe, se limpian sus datos para
    //    recrearlos frescos (y liberar el slug para el registro).
    const existente = await tenantRepository.findBySlug(DEMO.tenantSlug);
    if (existente) {
      console.log(
        `[seed] Tenant demo "${DEMO.tenantSlug}" ya existe (${existente.id}); limpiando datos demo...`,
      );
      await limpiarDatosDemo(dataSource, existente.id);
    }

    // 2) Tenant CLINICA + Usuario ADMIN (atómico, con bcrypt y slug via service).
    const registro = await usuariosService.registrar({
      nombreTenant: DEMO.nombreTenant,
      tipoTenant: TipoTenant.CLINICA,
      email: DEMO.email,
      password: DEMO.password,
      nombreCompleto: DEMO.nombreCompleto,
    });
    console.log(
      `[seed] Tenant "${registro.nombreTenant}" (${registro.tenantSlug}) + admin creados.`,
    );

    // 3) Pacientes del tenant.
    //    - Con `consentimiento: true`: por el alta manual (`POST /pacientes`),
    //      que en una transacción crea el paciente y su aceptación de los
    //      términos de canal `profesional` a nombre del admin demo.
    //    - Camila (`consentimiento: false`) representa una ficha VIEJA, de
    //      antes de US-11: sin aceptación y con la bandera en `false`, para
    //      probar `PoliticaConsentimiento` (DT-16) y la tarjeta de `/cita`.
    //      El alta manual ya no admite `false` (D6), así que se crea con
    //      `resolverOCrear`, que no registra ninguna aceptación (ADR-16 T3).
    const pacientes: PacienteResponseDto[] = [];
    for (const p of PACIENTES) {
      const creado = p.consentimiento
        ? await pacientesService.crearPaciente(
            { ...p, terminosVersion: TERMINOS_VERSION_DEMO },
            { userId: registro.id, tenantId: registro.tenantId },
          )
        : PacientesService.aResponse(
            await pacientesService.resolverOCrear(p, registro.tenantId),
          );
      pacientes.push(creado);
    }
    console.log(
      `[seed] ${pacientes.length} pacientes creados (${
        PACIENTES.filter((p) => p.consentimiento).length
      } con su aceptación de los términos v${TERMINOS_VERSION_DEMO}).`,
    );

    // 4) Citas de HOY, con horas relativas a "ahora" y estados variados.
    const ahora = Date.now();
    for (const plan of PLAN_CITAS) {
      const cita = Cita.crear({
        inicio: new Date(ahora + plan.offsetMin * 60_000),
        duracionMin: plan.duracionMin,
        tipoConsulta: plan.tipoConsulta,
        tenantId: registro.tenantId,
        pacienteId: pacientes[plan.pacienteIdx].id,
        usuarioId: registro.id,
        // Las citas demo las "crea a mano" el profesional (US-07.01).
        origen: OrigenCita.MANUAL,
      });
      llevarAEstado(cita, plan.estado, new Date(ahora));
      await citaRepository.guardar(cita);
    }
    console.log(`[seed] ${PLAN_CITAS.length} citas creadas para hoy.`);

    // 5) Resumen de credenciales demo.
    console.log('\n==================== SEED OK ====================');
    console.log('Credenciales demo para login (POST /api/auth/login):');
    console.log(`  tenantSlug : ${registro.tenantSlug}`);
    console.log(`  email      : ${DEMO.email}`);
    console.log(`  password   : ${DEMO.password}`);
    console.log('=================================================\n');
  } finally {
    await app.close();
  }
}

seed()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error('[seed] Error durante el seed:', err);
    process.exit(1);
  });
