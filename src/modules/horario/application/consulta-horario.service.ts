import { TransactionContext } from '../../../shared/application/transaction-runner';
import { formatearFechaEnZona } from '../../../shared/domain/timezone';
import { ITenantRepository } from '../../tenant/domain/tenant.repository';
import {
  HorarioAtencion,
  horasOfrecidas,
  JORNADA,
  SemanaHabitual,
} from '../domain/horario-atencion';
import {
  HorarioAtencionRepository,
  RangoFechas,
} from '../domain/horario-atencion.repository';
import { fechasDelRango, SIN_FECHAS } from './rango-horario';

export interface HorasDeFecha {
  fecha: string;
  /** Horas de inicio `HH:mm`, ordenadas y sin repetir. Vacío = no se atiende. */
  horas: string[];
}

/**
 * Lo que otros módulos y la vía pública preguntan sobre el horario (ADR-18).
 * Solo lectura. Quien no configuró nada queda como antes de esta función.
 */
export class ConsultaHorarioService {
  constructor(
    private readonly horarios: HorarioAtencionRepository,
    private readonly tenants: ITenantRepository,
    // `APP_TZ`: el día de una cita es el de la clínica.
    private readonly tz: string,
  ) {}

  /** ¿La cita queda fuera del horario del profesional? Informa, no valida. */
  async fueraDeHorario(
    tenantId: string,
    usuarioId: string,
    inicio: Date,
    duracionMin: number,
    tx?: TransactionContext,
  ): Promise<boolean> {
    const fecha = formatearFechaEnZona(inicio, this.tz);
    const horario = await this.horarios.obtener(
      tenantId,
      usuarioId,
      { desde: fecha, hasta: fecha },
      tx,
    );
    return horario.dejaFuera(inicio, duracionMin, this.tz);
  }

  /** La semana habitual guardada, o `null` si el profesional no configuró. */
  async habitual(
    tenantId: string,
    usuarioId: string,
    tx?: TransactionContext,
  ): Promise<SemanaHabitual | null> {
    const horario = await this.horarios.obtener(
      tenantId,
      usuarioId,
      SIN_FECHAS,
      tx,
    );
    return horario.habitual;
  }

  /**
   * Horas que ve el paciente en el formulario público. Una organización que no
   * existe responde lo mismo que una sin configurar: nunca un 404, que
   * permitiría enumerar clientes probando slugs.
   *
   * @throws RangoHorarioInvalidoError (→ 400), antes de buscar la organización.
   */
  async horasPublicas(
    tenantSlug: string,
    desde: string,
    hasta: string,
  ): Promise<HorasDeFecha[]> {
    const fechas = fechasDelRango(desde, hasta);
    const horarios = await this.deOrganizacion(tenantSlug, { desde, hasta });
    return fechas.map((fecha) => ({
      fecha,
      horas: ConsultaHorarioService.horasDelDia(horarios, fecha),
    }));
  }

  /** ¿`horasPublicas` ofrece esa hora ese día? */
  async ofrece(
    tenantSlug: string,
    fecha: string,
    hora: string,
  ): Promise<boolean> {
    const horarios = await this.deOrganizacion(tenantSlug, {
      desde: fecha,
      hasta: fecha,
    });
    return ConsultaHorarioService.horasDelDia(horarios, fecha).includes(hora);
  }

  private async deOrganizacion(
    tenantSlug: string,
    rango: RangoFechas,
  ): Promise<HorarioAtencion[]> {
    const tenant = await this.tenants.findBySlug(tenantSlug);
    return tenant ? this.horarios.obtenerDeOrganizacion(tenant.id, rango) : [];
  }

  /**
   * Unión de los profesionales que definieron ESE día. Se decide por día y no
   * por profesional: quien solo guardó otra fecha del rango no aporta la
   * jornada predeterminada, y así `horasPublicas` y `ofrece` (que consulta un
   * solo día) siempre dicen lo mismo.
   */
  private static horasDelDia(
    horarios: readonly HorarioAtencion[],
    fecha: string,
  ): string[] {
    const definidos = horarios
      .map((h) => h.dia(fecha))
      .filter((d) => d.origen !== 'predeterminado');
    const horas =
      definidos.length > 0
        ? definidos.flatMap((d) => horasOfrecidas(d.tramos))
        : horasOfrecidas([JORNADA]);
    return [...new Set(horas)].sort();
  }
}
