import { EnvioAlertaRepository } from '../domain/envio-alerta.repository';

/**
 * El dispositivo avisa que recibió un push (ADR-19 §4, A1): es lo único que
 * prueba que llegó. Un id que no existe no hace nada.
 */
export class AcusePushService {
  constructor(
    private readonly envios: EnvioAlertaRepository,
    private readonly reloj: () => Date = () => new Date(),
  ) {}

  acusar(envioId: string): Promise<void> {
    return this.envios.acusar(envioId, this.reloj());
  }
}
