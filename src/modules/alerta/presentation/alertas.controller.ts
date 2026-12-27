import {
  BadRequestException,
  Body,
  Controller,
  Get,
  HttpCode,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';

import { CurrentUser } from '../../auth/current-user.decorator';
import { JwtAuthGuard } from '../../auth/jwt-auth.guard';
import type { AuthenticatedUser } from '../../auth/jwt-payload.interface';
import { AlertasService } from '../application/alertas.service';
import { CursorAlertasInvalidoError } from '../application/cursor-alertas';
import type { Destinatario } from '../domain/alerta.repository';
import {
  AlertasLeidasDto,
  PaginaAlertasDto,
  ResumenAlertasDto,
} from './dto/alertas.dto';
import { ListarAlertasQueryDto } from './dto/listar-alertas-query.dto';
import { MarcarAlertasLeidasDto } from './dto/marcar-alertas-leidas.dto';

/**
 * La campana (US-05, entrega 1a). Siempre las alertas del usuario del TOKEN:
 * tenant y usuario nunca vienen de la petición.
 *
 * `JwtAuthGuard` no tiene dependencias: `AlertaModule` no importa
 * `AuthModule` (como `riesgo`). Sin límite de tasa: exige sesión, y el
 * resumen se consulta cada 30 s.
 */
@Controller('alertas')
@UseGuards(JwtAuthGuard)
export class AlertasController {
  constructor(private readonly alertas: AlertasService) {}

  @Get()
  async listar(
    @Query() { estado, cursor, limite }: ListarAlertasQueryDto,
    @CurrentUser() usuario: AuthenticatedUser,
  ): Promise<PaginaAlertasDto> {
    try {
      return PaginaAlertasDto.desde(
        await this.alertas.listar(destinatario(usuario), {
          soloNoLeidas: estado === 'no_leidas',
          cursor,
          limite,
        }),
      );
    } catch (error: unknown) {
      if (error instanceof CursorAlertasInvalidoError) {
        throw new BadRequestException(error.message);
      }
      throw error;
    }
  }

  @Get('resumen')
  async resumen(
    @CurrentUser() usuario: AuthenticatedUser,
  ): Promise<ResumenAlertasDto> {
    return ResumenAlertasDto.desde(
      await this.alertas.resumen(destinatario(usuario)),
    );
  }

  /** `{ ids }` o `{ hasta }`: el DTO garantiza que viene exactamente uno. */
  @Post('leidas')
  @HttpCode(200)
  async marcarLeidas(
    @Body() { ids, hasta }: MarcarAlertasLeidasDto,
    @CurrentUser() usuario: AuthenticatedUser,
  ): Promise<AlertasLeidasDto> {
    const de = destinatario(usuario);
    return AlertasLeidasDto.desde(
      hasta === undefined
        ? await this.alertas.marcarLeidas(de, ids ?? [])
        : await this.alertas.marcarHasta(de, new Date(hasta)),
    );
  }
}

function destinatario(usuario: AuthenticatedUser): Destinatario {
  return { tenantId: usuario.tenantId, usuarioId: usuario.userId };
}
