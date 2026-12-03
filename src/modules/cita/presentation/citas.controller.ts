import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  NotFoundException,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';

import { RutInvalidoError } from '../../../shared/domain/rut-invalido.error';
import { CurrentUser } from '../../auth/current-user.decorator';
import { JwtAuthGuard } from '../../auth/jwt-auth.guard';
import type { AuthenticatedUser } from '../../auth/jwt-payload.interface';
import { PacienteNoEncontradoError } from '../../paciente/application/paciente-no-encontrado.error';
import { CorreoPacienteRequeridoError } from '../../paciente/domain/exceptions/correo-paciente-requerido.error';
import { VersionTerminosNoVigenteError } from '../../paciente/domain/exceptions/version-terminos-no-vigente.error';
import { MENSAJE_VERSION_TERMINOS_NO_VIGENTE } from '../../paciente/presentation/dto/version-terminos.decorator';
import { CitaNoEncontradaError } from '../application/cita-no-encontrada.error';
import { DatosPacienteRequeridosError } from '../application/datos-paciente-requeridos.error';
import { RangoFechasInvalidoError } from '../application/rango-fechas-invalido.error';
import { CitasService } from '../application/citas.service';
import { EnlacesCitaService } from '../application/enlaces-cita.service';
import { CitaAunNoComienzaError } from '../domain/exceptions/cita-aun-no-comienza.error';
import { PlazoCorreccionVencidoError } from '../domain/exceptions/plazo-correccion-vencido.error';
import { TransicionEstadoInvalidaError } from '../domain/exceptions/transicion-estado-invalida.error';
import { CambioCitaDto } from './dto/cambio-cita.dto';
import { CitaDashboardDto } from './dto/cita-dashboard.dto';
import { CitaDetalleDto } from './dto/cita-detalle.dto';
import { CitaResponseDto } from './dto/cita-response.dto';
import { CorregirCierreDto } from './dto/corregir-cierre.dto';
import { CrearCitaDto } from './dto/crear-cita.dto';
import { EditarCitaDto } from './dto/editar-cita.dto';
import { ListarCitasQueryDto } from './dto/listar-citas-query.dto';
import { MotivoCitaDto } from './dto/motivo-cita.dto';
import { ReagendarCitaDto } from './dto/reagendar-cita.dto';

@Controller('citas')
@UseGuards(JwtAuthGuard)
export class CitasController {
  constructor(
    private readonly citasService: CitasService,
    private readonly enlacesCita: EnlacesCitaService,
  ) {}

  // US-02: POST /api/citas. Con `paciente` exige `paciente.consentimiento:
  // true` y `paciente.terminosVersion` y registra la aceptación de canal
  // `profesional` (US-11); con `pacienteId`, sin cambios.
  @Post()
  @HttpCode(HttpStatus.CREATED)
  async crear(
    @Body() dto: CrearCitaDto,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<CitaResponseDto> {
    return this.ejecutar(() => this.citasService.crearCita(dto, user));
  }

  // Agenda por rango: GET /api/citas?desde=YYYY-MM-DD&hasta=YYYY-MM-DD.
  // Ruta sin segmento: no compite con `hoy` ni con `:id` (esas exigen un
  // segmento mas). Misma forma que `/hoy` (CitaDashboardDto[]).
  @Get()
  async listar(
    @Query() query: ListarCitasQueryDto,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<CitaDashboardDto[]> {
    return this.ejecutar(() =>
      this.citasService.listarEnRango(query.desde, query.hasta, user),
    );
  }

  // US-06 (RF-03): GET /api/citas/hoy -> dashboard del profesional logueado.
  @Get('hoy')
  async hoy(
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<CitaDashboardDto[]> {
    return this.citasService.citasDeHoy(user);
  }

  // US-08 (F6): GET /api/citas/sin-cerrar -> citas ya empezadas que siguen
  // `pendiente` o `confirmada`, del profesional del token, `inicio` desc,
  // hasta 100. Declarada ANTES de `:id`, como `hoy`.
  @Get('sin-cerrar')
  async sinCerrar(
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<CitaDashboardDto[]> {
    return this.citasService.sinCerrar(user);
  }

  // US-02.08: GET /api/citas/:id -> detalle para el voucher (cita + paciente +
  // acciones permitidas + `corregibleHasta`, US-08). Declarado DESPUES de
  // `hoy` y `sin-cerrar` a proposito: si fuera antes, se leerian como un :id
  // (hoy los frenaria el UUID pipe con un 400, pero no conviene depender de
  // eso).
  @Get(':id')
  async detalle(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<CitaDetalleDto> {
    return this.ejecutar(() => this.citasService.detalle(id, user));
  }

  // -------------------------------------------------------------------
  // Transiciones de estado (ADR-09 §4). Cada una expone un metodo de la
  // maquina de estados del dominio; la regla de que es legal vive alli.
  // -------------------------------------------------------------------

  @Patch(':id/confirmar')
  async confirmar(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<CitaResponseDto> {
    return this.ejecutar(() => this.citasService.confirmar(id, user));
  }

  // Cuerpo `{ motivo?, pedidoPor? }` (US-07.01: quién pidió la cancelación).
  @Patch(':id/cancelar')
  async cancelar(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: MotivoCitaDto,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<CitaResponseDto> {
    return this.ejecutar(() =>
      this.citasService.cancelar(id, user, dto.motivo, dto.pedidoPor),
    );
  }

  // Desde `pendiente` o `confirmada`, y solo desde la hora de inicio (antes,
  // 409 con el mensaje de `CitaAunNoComienzaError`). US-07.01.
  @Patch(':id/asistencia')
  async marcarAsistencia(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<CitaResponseDto> {
    return this.ejecutar(() => this.citasService.marcarAsistencia(id, user));
  }

  // `confirmada → no_asistio` o `pendiente → ghosting` (lo decide el dominio);
  // la respuesta trae el estado real de destino. Misma guarda de la hora.
  @Patch(':id/inasistencia')
  async marcarInasistencia(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<CitaResponseDto> {
    return this.ejecutar(() => this.citasService.marcarInasistencia(id, user));
  }

  // US-08 (DT-48): corrige el desenlace de una cita cerrada (`asistio`,
  // `no_asistio`, `ghosting`) dentro de 7 días desde su primer cierre. Cuerpo
  // `{ desenlace: 'asistio' | 'no_asistio', motivo? }`. 409 si es cancelada,
  // vigente, el mismo desenlace o ya vencido el plazo (mensaje fijo).
  @Patch(':id/corregir-cierre')
  async corregirCierre(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: CorregirCierreDto,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<CitaResponseDto> {
    return this.ejecutar(() => this.citasService.corregirCierre(id, dto, user));
  }

  // No hay ruta `ghosting` (US-07.01, ADR-14 §9): `…/inasistencia` sobre una
  // `pendiente` la deja en `ghosting` (lo decide el dominio) y el job G1 cierra,
  // como sistema, las que nadie marcó (DT-11).

  // -------------------------------------------------------------------
  // Reagendar y editar (ADR-09 §5)
  // -------------------------------------------------------------------

  // Cuerpo `{ inicio, motivo?, pedidoPor? }` (US-07.01: quién pidió el cambio).
  @Patch(':id/reagendar')
  async reagendar(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ReagendarCitaDto,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<CitaResponseDto> {
    return this.ejecutar(() => this.citasService.reagendar(id, dto, user));
  }

  @Patch(':id')
  async editar(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: EditarCitaDto,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<CitaResponseDto> {
    return this.ejecutar(() => this.citasService.editar(id, dto, user));
  }

  // -------------------------------------------------------------------
  // Enlace del paciente (Fase 3, S1): el profesional lo invalida desde el
  // voucher. 204 tambien si no habia enlace activo (idempotente); 404 si la
  // cita no es del tenant del token. El siguiente recordatorio lleva la
  // version siguiente. No hay ruta para ver ni copiar el enlace (E4).
  // -------------------------------------------------------------------

  @Post(':id/enlace/invalidar')
  @HttpCode(HttpStatus.NO_CONTENT)
  async invalidarEnlace(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<void> {
    await this.ejecutar(() => this.enlacesCita.invalidar(id, user));
  }

  // Bitácora de la cita (US-08, F7): `CambioCitaDto[]`, sin `tenantId`,
  // `actorId` ni `citaId`, con `correccion`.
  @Get(':id/historial')
  async historial(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<CambioCitaDto[]> {
    return this.ejecutar(() => this.citasService.historial(id, user));
  }

  /**
   * Traduccion unica de errores de dominio a HTTP. Estaba repetida en cada
   * handler; con siete rutas dejaba de tener sentido copiarla.
   */
  private async ejecutar<T>(operacion: () => Promise<T>): Promise<T> {
    try {
      return await operacion();
    } catch (error) {
      // La cita no existe o es de otro tenant -> 404 (no se distinguen).
      if (error instanceof CitaNoEncontradaError) {
        throw new NotFoundException(error.message);
      }
      // Transicion de estado ilegal -> 409 Conflict.
      if (error instanceof TransicionEstadoInvalidaError) {
        throw new ConflictException(error.message);
      }
      // Asistencia o inasistencia antes de la hora de inicio -> 409, con su
      // mensaje (US-07.01): la cita existe y la peticion esta bien formada,
      // pero en este momento no admite la operacion.
      if (error instanceof CitaAunNoComienzaError) {
        throw new ConflictException(error.message);
      }
      // Corrección de un cierre fuera de los 7 días -> 409 con su mensaje
      // fijo (US-08): lo muestra el voucher.
      if (error instanceof PlazoCorreccionVencidoError) {
        throw new ConflictException(error.message);
      }
      // Paciente inexistente o de otro tenant -> 400 Bad Request.
      if (error instanceof PacienteNoEncontradoError) {
        throw new BadRequestException(error.message);
      }
      // No se indico a quien se agenda -> 400.
      if (error instanceof DatosPacienteRequeridosError) {
        throw new BadRequestException(error.message);
      }
      // RUT con digito verificador incorrecto -> 400.
      if (error instanceof RutInvalidoError) {
        throw new BadRequestException(error.message);
      }
      // Paciente nuevo sin correo -> 400 (ADR-13 §14). El DTO ya lo rechaza;
      // esto cubre a quien llegue al caso de uso sin pasar por el.
      if (error instanceof CorreoPacienteRequeridoError) {
        throw new BadRequestException(error.message);
      }
      // Agenda por rango: `hasta` anterior a `desde` o mas de 42 dias -> 400.
      if (error instanceof RangoFechasInvalidoError) {
        throw new BadRequestException(error.message);
      }
      // Version de los terminos que no recibe aceptaciones -> 400 con el
      // mensaje FIJO del DTO (US-11): el frontend lo reconoce por su texto.
      // El DTO ya lo rechaza; esto cubre a quien llegue sin pasar por el.
      if (error instanceof VersionTerminosNoVigenteError) {
        throw new BadRequestException(MENSAJE_VERSION_TERMINOS_NO_VIGENTE);
      }
      throw error;
    }
  }
}
