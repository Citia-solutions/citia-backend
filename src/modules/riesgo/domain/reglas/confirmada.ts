import { EstadoCita } from '../../../cita/domain/cita.entity';
import type { ParametrosRiesgo } from '../parametros-riesgo';
import type { AporteRegla, ReglaRiesgo } from '../regla-riesgo';
import type { SenalesCita } from '../senales-cita';

/**
 * `confirmada` (ADR-14 E4, §5.b): la cita está `confirmada`, por el paciente o
 * por el profesional (pesan igual, ADR-10 G2). Resta.
 */
export class Confirmada implements ReglaRiesgo {
  readonly motivo = 'confirmada' as const;

  aporte(
    s: SenalesCita,
    _ahora: Date,
    p: ParametrosRiesgo,
  ): AporteRegla | null {
    return s.estado === (EstadoCita.CONFIRMADA as string)
      ? { motivo: this.motivo, puntos: p.pesos[this.motivo] }
      : null;
  }
}
