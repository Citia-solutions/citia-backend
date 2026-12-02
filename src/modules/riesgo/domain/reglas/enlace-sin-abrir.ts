import type { ParametrosRiesgo } from '../parametros-riesgo';
import type { AporteRegla, ReglaRiesgo } from '../regla-riesgo';
import type { SenalesCita } from '../senales-cita';

/**
 * `enlace_sin_abrir` (ADR-14 E4): algún recordatorio de la hora vigente está
 * `entregado`, ya pasaron `sinAbrirTrasEntregaMs` (12 h) desde el PRIMER
 * `entregadoEn` de esos (a las 12 h exactas suma) y ninguna versión del enlace
 * se abrió desde la reserva (`ultimaAperturaEn` nula o anterior a
 * `reservadaEn`: una apertura de la hora anterior no cuenta).
 *
 * Sin umbral para aperturas pegadas a la entrega (DT-49, plan R3): un escáner
 * que abre el enlace le quita el +1 a la cita; se acepta.
 */
export class EnlaceSinAbrir implements ReglaRiesgo {
  readonly motivo = 'enlace_sin_abrir' as const;

  aporte(s: SenalesCita, ahora: Date, p: ParametrosRiesgo): AporteRegla | null {
    const entregas = s.recordatoriosHoraVigente.flatMap((r) =>
      r.estado === 'entregado' && r.entregadoEn !== null
        ? [r.entregadoEn.getTime()]
        : [],
    );
    if (entregas.length === 0) return null;

    const primeraEntrega = Math.min(...entregas);
    if (primeraEntrega + p.sinAbrirTrasEntregaMs > ahora.getTime()) return null;

    const abierto =
      s.ultimaAperturaEn !== null &&
      s.ultimaAperturaEn.getTime() >= s.reservadaEn.getTime();
    return abierto
      ? null
      : { motivo: this.motivo, puntos: p.pesos[this.motivo] };
  }
}
