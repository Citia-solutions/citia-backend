import { Body, Controller, HttpCode, Post } from '@nestjs/common';
import { isUUID } from 'class-validator';

import { LimitarTasa } from '../../../shared/presentation/limitar-tasa.decorator';
import { AcusePushService } from '../application/acuse-push.service';

/**
 * Acuse de recibo de un push (US-05, ADR-19 §4). Sin sesión a propósito: lo
 * llama el service worker con la app cerrada. El id del envío es un UUID
 * aleatorio, y solo sirve para marcar ESE envío como recibido.
 *
 * Siempre 204: por eso el cuerpo se lee a mano, sin un DTO que responda 400.
 */
@Controller('publico/push/acuse')
export class AcusePushController {
  constructor(private readonly acuses: AcusePushService) {}

  @Post()
  @HttpCode(204)
  @LimitarTasa('acusePush')
  async acusar(@Body() cuerpo: unknown): Promise<void> {
    const envioId = (cuerpo as { envioId?: unknown } | null | undefined)
      ?.envioId;
    if (isUUID(envioId)) await this.acuses.acusar(envioId as string);
  }
}
