import type { ParametrosRiesgo } from '../parametros-riesgo';
import type { AporteRegla, ReglaRiesgo } from '../regla-riesgo';
import type { SenalesCita } from '../senales-cita';

/**
 * `reserva_lejana` (ADR-14 E4): `inicio − reservadaEn` MAYOR que
 * `reservaLejanaMs` (14 × 24 h; 14 días exactos no suma). Medido en ms entre
 * instantes, así que un cambio de hora no mueve el borde. `reservadaEn` es el
 * último cambio `creada` o `reagendada` (o `citas.creado_en`).
 */
export class ReservaLejana implements ReglaRiesgo {
  readonly motivo = 'reserva_lejana' as const;

  aporte(
    s: SenalesCita,
    _ahora: Date,
    p: ParametrosRiesgo,
  ): AporteRegla | null {
    const anticipacion = s.inicio.getTime() - s.reservadaEn.getTime();
    return anticipacion > p.reservaLejanaMs
      ? { motivo: this.motivo, puntos: p.pesos[this.motivo] }
      : null;
  }
}
