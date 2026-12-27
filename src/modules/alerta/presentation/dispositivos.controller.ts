import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
  UseGuards,
} from '@nestjs/common';

import { CurrentUser } from '../../auth/current-user.decorator';
import { JwtAuthGuard } from '../../auth/jwt-auth.guard';
import type { AuthenticatedUser } from '../../auth/jwt-payload.interface';
import { ClavesPushInvalidasError } from '../application/claves-push-invalidas.error';
import { DestinoPushNoPermitidoError } from '../application/destino-push-no-permitido.error';
import { DispositivosService } from '../application/dispositivos.service';
import { PushApagadoError } from '../application/push-apagado.error';
import { destinatario } from './destinatario';
import {
  ClavePushDto,
  DispositivoDto,
  DispositivosDto,
} from './dto/dispositivos.dto';
import { VerificarDispositivoDto } from './dto/verificar-dispositivo.dto';

/**
 * Los dispositivos que reciben push del usuario del TOKEN (US-05, ADR-19 §4).
 * `AlertasController` no tiene rutas con parámetros: no captura ninguna de estas.
 */
@Controller('alertas/dispositivos')
@UseGuards(JwtAuthGuard)
export class DispositivosController {
  constructor(private readonly dispositivos: DispositivosService) {}

  @Get('clave')
  clave(): ClavePushDto {
    return ClavePushDto.desde(this.dispositivos.clave());
  }

  @Get()
  async listar(
    @CurrentUser() usuario: AuthenticatedUser,
  ): Promise<DispositivosDto> {
    return DispositivosDto.desde(
      await this.dispositivos.listar(destinatario(usuario)),
    );
  }

  /** Alta o verificación: 200 en los dos casos. */
  @Post()
  @HttpCode(200)
  async verificar(
    @Body() { endpoint, claves, nombre }: VerificarDispositivoDto,
    @CurrentUser() usuario: AuthenticatedUser,
  ): Promise<DispositivoDto> {
    try {
      return DispositivoDto.desde(
        await this.dispositivos.verificar(destinatario(usuario), {
          endpoint,
          claveP256dh: claves.p256dh,
          claveAuth: claves.auth,
          nombre,
        }),
      );
    } catch (error: unknown) {
      if (error instanceof PushApagadoError) {
        throw new ConflictException(error.message);
      }
      if (
        error instanceof DestinoPushNoPermitidoError ||
        error instanceof ClavesPushInvalidasError
      ) {
        throw new BadRequestException(error.message);
      }
      throw error;
    }
  }

  /** 204 también con un id ajeno o inexistente. */
  @Delete(':id')
  @HttpCode(204)
  async borrar(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() usuario: AuthenticatedUser,
  ): Promise<void> {
    await this.dispositivos.borrar(destinatario(usuario), id);
  }
}
