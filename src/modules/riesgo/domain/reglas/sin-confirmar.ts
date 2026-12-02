import { EstadoCita } from '../../../cita/domain/cita.entity';
import type { ParametrosRiesgo } from '../parametros-riesgo';
import type { AporteRegla, ReglaRiesgo } from '../regla-riesgo';
import type { SenalesCita } from '../senales-cita';

/**
 * `sin_confirmar` (ADR-14 E4): la cita sigue `pendiente` y
 * `inicio − ahora ≤ sinConfirmarAntesMs` (a las 3 h exactas suma). Que la
 * cita no haya empezado lo garantiza el motor.
 */
export class SinConfirmar implements ReglaRiesgo {
  readonly motivo = 'sin_confirmar' as const;

  aporte(s: SenalesCita, ahora: Date, p: ParametrosRiesgo): AporteRegla | null {
    const faltan = s.inicio.getTime() - ahora.getTime();
    return s.estado === (EstadoCita.PENDIENTE as string) &&
      faltan <= p.sinConfirmarAntesMs
      ? { motivo: this.motivo, puntos: p.pesos[this.motivo] }
      : null;
  }
}
