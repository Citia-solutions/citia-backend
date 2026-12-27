import { PublicadorEventos } from '../../../shared/application/publicador-eventos';
import { TransactionRunner } from '../../../shared/application/transaction-runner';
import { esRutValido, normalizarRut } from '../../../shared/domain/rut';
import { RutInvalidoError } from '../../../shared/domain/rut-invalido.error';
import { ConsultaHorarioService } from '../../horario/application/consulta-horario.service';
import { ITenantRepository } from '../../tenant/domain/tenant.repository';
import { SolicitudCita } from '../domain/solicitud-cita.entity';
import { SolicitudCitaRepository } from '../domain/solicitud-cita.repository';
import { CrearSolicitudDto } from '../presentation/dto/crear-solicitud.dto';
import { HoraNoOfrecidaError } from './hora-no-ofrecida.error';
import { aPreferenciaHoraria } from './preferencia-horaria';

/** Nombre del hecho que publica `recibir` (ADR-19 §1; lo escucha `alerta`). */
export const SOLICITUD_CITA_RECIBIDA = 'SolicitudCitaRecibida';

export class SolicitudesService {
  constructor(
    private readonly solicitudRepository: SolicitudCitaRepository,
    private readonly tenantRepository: ITenantRepository,
    // Ventana de la regla "una solicitud abierta a la vez", en horas.
    private readonly ventanaHoras: number,
    // Las horas que ofrece la organización (ADR-18).
    private readonly horario: Pick<ConsultaHorarioService, 'ofrece'>,
    // Solo para guardar la solicitud y su hecho juntos (ADR-19).
    private readonly tx: TransactionRunner,
    private readonly eventos: PublicadorEventos,
  ) {}

  /**
   * Recibe una solicitud desde el enlace público (ADR-09 §1, §8).
   *
   * Devuelve `void` a propósito: quien llama responde SIEMPRE lo mismo. Que la
   * solicitud se haya guardado o se haya descartado en silencio no debe ser
   * observable desde fuera, porque revelarlo permitiría sondear organizaciones
   * y pacientes.
   *
   * Lo único que sí se rechaza visiblemente es un RUT mal formado: eso habla
   * del dato que el propio usuario escribió, no de qué existe en el sistema.
   *
   * También una hora que no se ofrece (ADR-18): se revisa ANTES de buscar la
   * organización y de la regla de la solicitud abierta, y dice lo mismo que ya
   * responde `GET /publico/:tenantSlug/horario`, que es público.
   *
   * La solicitud y `SolicitudCitaRecibida` se guardan en UNA transacción: o
   * quedan las dos o ninguna (ADR-12 §2, ADR-19). Las lecturas van antes, y un
   * descarte silencioso no abre transacción ni publica nada.
   *
   * @throws RutInvalidoError (→ 400), HoraNoOfrecidaError (→ 409).
   */
  async recibir(tenantSlug: string, dto: CrearSolicitudDto): Promise<void> {
    if (!esRutValido(dto.rut)) {
      throw new RutInvalidoError(dto.rut);
    }
    const rut = normalizarRut(dto.rut);

    const preferenciaHoraria = await this.preferencia(tenantSlug, dto);

    // Organización inexistente: se descarta en silencio. Un 404 aquí
    // permitiría enumerar clientes probando slugs.
    const tenant = await this.tenantRepository.findBySlug(tenantSlug);
    if (!tenant) return;

    // Una solicitud abierta a la vez, acotada a una ventana de tiempo. Con la
    // ventana, una bandeja desatendida deja de bloquear al paciente sin que
    // nadie tenga que hacer nada (ver DT-28).
    const desde = new Date(Date.now() - this.ventanaHoras * 60 * 60 * 1000);
    const abierta = await this.solicitudRepository.buscarAbiertaPorRut(
      rut,
      tenant.id,
      desde,
    );
    if (abierta) return;

    const solicitud = SolicitudCita.recibir({
      tenantId: tenant.id,
      rut,
      nombrePaciente: dto.nombrePaciente.trim(),
      telefono: dto.telefono.trim(),
      correo: dto.correo.trim(),
      motivo: dto.motivo.trim(),
      preferenciaHoraria,
      consentimiento: dto.consentimiento,
      terminosVersion: dto.terminosVersion,
    });

    await this.tx.run(async (tx) => {
      const guardada = await this.solicitudRepository.guardar(solicitud, tx);
      // Solo el id: nada de lo que escribió el paciente (ADR-09 §3 regla 5).
      await this.eventos.publicar(
        {
          nombre: SOLICITUD_CITA_RECIBIDA,
          ocurridoEn: guardada.recibidaEn,
          tenantId: guardada.tenantId,
          payload: { solicitudId: guardada.id },
        },
        tx,
      );
    });
  }

  /**
   * Con `fecha` y `hora`, el texto se arma aquí para que lo guardado sea lo
   * validado. Sin ellas (pestaña abierta con el frontend anterior), el texto
   * que llegó, como siempre.
   */
  private async preferencia(
    tenantSlug: string,
    { fecha, hora, preferenciaHoraria }: CrearSolicitudDto,
  ): Promise<string> {
    if (!fecha || !hora) return preferenciaHoraria.trim();
    if (!(await this.horario.ofrece(tenantSlug, fecha, hora))) {
      throw new HoraNoOfrecidaError();
    }
    return aPreferenciaHoraria(fecha, hora);
  }
}
