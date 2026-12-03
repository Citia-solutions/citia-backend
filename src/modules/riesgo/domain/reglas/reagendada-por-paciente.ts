import type { ParametrosRiesgo } from '../parametros-riesgo';
import type { AporteRegla, ReglaRiesgo } from '../regla-riesgo';
import type { SenalesCita } from '../senales-cita';

/**
 * `reagendada_por_paciente` (ADR-14 E4): la cita tiene
 * `reagendamientosMinimos` (2) o más cambios `reagendada` con
 * `pedido_por = paciente`. Los del profesional (o con `pedido_por` vacío) no
 * cuentan: el lector ya los deja fuera.
 */
export class ReagendadaPorPaciente implements ReglaRiesgo {
  readonly motivo = 'reagendada_por_paciente' as const;

  aporte(
    s: SenalesCita,
    _ahora: Date,
    p: ParametrosRiesgo,
  ): AporteRegla | null {
    return s.reagendamientosPedidosPorPaciente >= p.reagendamientosMinimos
      ? { motivo: this.motivo, puntos: p.pesos[this.motivo] }
      : null;
  }
}
