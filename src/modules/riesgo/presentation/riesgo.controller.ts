import {
  BadRequestException,
  Controller,
  Get,
  Query,
  UseGuards,
} from '@nestjs/common';

import { CurrentUser } from '../../auth/current-user.decorator';
import { JwtAuthGuard } from '../../auth/jwt-auth.guard';
import type { AuthenticatedUser } from '../../auth/jwt-payload.interface';
import { ConsultarRiesgoService } from '../application/consultar-riesgo.service';
import { RangoRiesgoInvalidoError } from '../application/rango-riesgo-invalido.error';
import { ListarRiesgoQueryDto } from './dto/listar-riesgo-query.dto';
import { RiesgoCitasDto } from './dto/riesgo-citas.dto';

/**
 * `GET /api/riesgo/citas?desde&hasta` (US-07.02) → 200 `RiesgoCitasDto` ·
 * 400 (instantes sin zona, `hasta ≤ desde` o más de 8 días) · 401.
 *
 * Las citas en riesgo del profesional del TOKEN (tenant y usuario salen del
 * JWT, nunca de la petición). Solo muestra: ninguna acción automática.
 *
 * `JwtAuthGuard` no tiene dependencias: `RiesgoModule` no importa
 * `AuthModule` (como `tenant`); la estrategia `jwt` la registra `AuthModule`.
 * Sin límite de tasa: exige sesión.
 */
@Controller('riesgo')
@UseGuards(JwtAuthGuard)
export class RiesgoController {
  constructor(private readonly riesgo: ConsultarRiesgoService) {}

  @Get('citas')
  async listar(
    @Query() query: ListarRiesgoQueryDto,
    @CurrentUser() usuario: AuthenticatedUser,
  ): Promise<RiesgoCitasDto> {
    try {
      const resultado = await this.riesgo.listar(
        { tenantId: usuario.tenantId, usuarioId: usuario.userId },
        new Date(query.desde),
        new Date(query.hasta),
      );
      return RiesgoCitasDto.desde(resultado);
    } catch (error: unknown) {
      if (error instanceof RangoRiesgoInvalidoError) {
        throw new BadRequestException(error.message);
      }
      throw error;
    }
  }
}
