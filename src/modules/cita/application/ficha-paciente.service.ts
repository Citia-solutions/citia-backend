import { AuthenticatedUser } from '../../auth/jwt-payload.interface';
import { PacienteNoEncontradoError } from '../../paciente/application/paciente-no-encontrado.error';
import { PacientesService } from '../../paciente/application/pacientes.service';
import { Paciente } from '../../paciente/domain/paciente.entity';
import { PacienteRepository } from '../../paciente/domain/paciente.repository';
import {
  formatearFechaEnZona,
  formatearHoraEnZona,
} from '../../../shared/domain/timezone';
import {
  LectorHistorialPaciente,
  VENTANA_HISTORIAL_MS,
} from '../domain/lector-historial-paciente';
import {
  CitaDePacienteDto,
  CitasDePacienteDto,
} from '../presentation/dto/citas-de-paciente.dto';
import {
  ContadoresFichaPacienteDto,
  FichaPacienteDto,
} from '../presentation/dto/ficha-paciente.dto';

/** Citas por página del historial del paciente (US-08, F4). */
export const CITAS_POR_PAGINA = 20;

/**
 * Ficha del paciente (US-08, RF-01; plan `context/US/08-ficha-paciente.md`).
 *
 * Vive en `cita` (F1): `cita` ya importa `paciente` (lee sus datos con
 * `PacienteRepository`) y los contadores y el historial son de tablas de
 * `cita` (`LectorHistorialPaciente`). Sin módulo nuevo y sin ciclo.
 *
 * Aislamiento por clínica (P6): todo filtra por el tenant del token. Un
 * paciente inexistente o de otra clínica → `PacienteNoEncontradoError` (404,
 * sin distinguir). Los contadores no califican a nadie ni alimentan ningún
 * cálculo (ADR-14 E10).
 */
export class FichaPacienteService {
  constructor(
    private readonly pacienteRepository: PacienteRepository,
    private readonly lector: LectorHistorialPaciente,
    // Zona de la clínica: `fecha` y `hora` de cada cita (ADR-07).
    private readonly tz: string,
    // "Últimos 12 meses" = `ahora − 365 días` con este reloj (F3).
    private readonly reloj: () => Date = () => new Date(),
  ) {}

  /**
   * `GET /pacientes/:id`: contacto (RUT formateado, como el voucher) y los dos
   * contadores de los últimos 365 días. Sin `consentimiento` ni `tenantId`.
   */
  async ficha(
    pacienteId: string,
    usuario: AuthenticatedUser,
  ): Promise<FichaPacienteDto> {
    const paciente = await this.exigirPaciente(pacienteId, usuario.tenantId);

    const ahora = this.reloj();
    const desde = new Date(ahora.getTime() - VENTANA_HISTORIAL_MS);
    const contadores = await this.lector.contadores(
      paciente.id,
      usuario.tenantId,
      desde,
      ahora,
    );

    // Reutiliza el formateo del módulo paciente (RUT para mostrar, correo null).
    const datos = PacientesService.aResponse(paciente);
    return new FichaPacienteDto({
      id: datos.id,
      nombre: datos.nombre,
      rut: datos.rut,
      telefono: datos.telefono,
      correo: datos.correo,
      contadores: new ContadoresFichaPacienteDto({
        desde,
        cambiosPedidosPorPaciente: contadores.cambiosPedidosPorPaciente,
        noConfirmoNiLlego: contadores.noConfirmoNiLlego,
      }),
    });
  }

  /**
   * `GET /pacientes/:id/citas?pagina`: todas las citas del paciente en la
   * clínica (pasadas y futuras, de cualquier estado), `inicio` desc, de a
   * `CITAS_POR_PAGINA`. `pagina` ausente → 1; fuera de rango → lista vacía
   * con el `total` (el DTO ya acota 1..10.000).
   */
  async citas(
    pacienteId: string,
    pagina: number | undefined,
    usuario: AuthenticatedUser,
  ): Promise<CitasDePacienteDto> {
    await this.exigirPaciente(pacienteId, usuario.tenantId);

    const numero = pagina ?? 1;
    const { items, total } = await this.lector.citas(
      pacienteId,
      usuario.tenantId,
      { offset: (numero - 1) * CITAS_POR_PAGINA, limite: CITAS_POR_PAGINA },
    );

    return new CitasDePacienteDto({
      citas: items.map(
        (cita) =>
          new CitaDePacienteDto({
            id: cita.id,
            inicio: cita.inicio,
            fecha: formatearFechaEnZona(cita.inicio, this.tz),
            hora: formatearHoraEnZona(cita.inicio, this.tz),
            duracionMin: cita.duracionMin,
            tipoConsulta: cita.tipoConsulta,
            estado: cita.estado,
          }),
      ),
      pagina: numero,
      porPagina: CITAS_POR_PAGINA,
      total,
    });
  }

  // Inexistente u otro tenant → el mismo error (404 en el controller).
  private async exigirPaciente(
    pacienteId: string,
    tenantId: string,
  ): Promise<Paciente> {
    const paciente = await this.pacienteRepository.buscarPorId(
      pacienteId,
      tenantId,
    );
    if (!paciente) {
      throw new PacienteNoEncontradoError(pacienteId);
    }
    return paciente;
  }
}
