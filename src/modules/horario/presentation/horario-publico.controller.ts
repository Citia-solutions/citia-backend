import {
  BadRequestException,
  Controller,
  Get,
  Param,
  Query,
} from '@nestjs/common';

import { LimitarTasa } from '../../../shared/presentation/limitar-tasa.decorator';
import { ConsultaHorarioService } from '../application/consulta-horario.service';
import { RangoHorarioInvalidoError } from '../application/rango-horario-invalido.error';
import { HorarioPublicoDto } from './dto/horario.dto';
import { RangoHorarioQueryDto } from './dto/rango-horario-query.dto';

/**
 * Horas que ofrece la organización, para el formulario público del paciente.
 * Sin JWT a propósito. Un slug que no existe responde 200 con la jornada
 * predeterminada, igual que una organización sin configurar: nunca un 404.
 */
@Controller('publico/:tenantSlug/horario')
export class HorarioPublicoController {
  constructor(private readonly consulta: ConsultaHorarioService) {}

  @Get()
  @LimitarTasa('horarioPublico')
  async horas(
    @Param('tenantSlug') tenantSlug: string,
    @Query() { desde, hasta }: RangoHorarioQueryDto,
  ): Promise<HorarioPublicoDto> {
    try {
      return {
        dias: await this.consulta.horasPublicas(tenantSlug, desde, hasta),
      };
    } catch (error: unknown) {
      if (error instanceof RangoHorarioInvalidoError) {
        throw new BadRequestException(error.message);
      }
      throw error;
    }
  }
}
