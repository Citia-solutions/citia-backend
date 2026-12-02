import type { ParametrosRiesgo } from '../parametros-riesgo';
import type { AporteRegla, ReglaRiesgo } from '../regla-riesgo';
import type { RecordatorioLeido, SenalesCita } from '../senales-cita';

/**
 * `recordatorio_no_entregado` (ADR-14 E4, plan US-07.02 R2): entre los
 * recordatorios de la HORA VIGENTE hay al menos una falla y NINGUNO está
 * `enviado` o `entregado`. Las fallas son las de `p.motivosFalla`; todo lo
 * demás (`creada_tarde`, `fusionado`, `sin_consentimiento`, cualquier
 * `cancelado`, `programado`) no es falla.
 *
 * Los recordatorios de una hora anterior (antes de reagendar) no llegan aquí.
 * Nunca suma junto con `enlace_sin_abrir`, que exige una entrega.
 */
export class RecordatorioNoEntregado implements ReglaRiesgo {
  readonly motivo = 'recordatorio_no_entregado' as const;

  aporte(
    s: SenalesCita,
    _ahora: Date,
    p: ParametrosRiesgo,
  ): AporteRegla | null {
    const recordatorios = s.recordatoriosHoraVigente;
    const salioAlguno = recordatorios.some(
      (r) => r.estado === 'enviado' || r.estado === 'entregado',
    );
    if (salioAlguno) return null;
    return recordatorios.some((r) => esFalla(r, p))
      ? { motivo: this.motivo, puntos: p.pesos[this.motivo] }
      : null;
  }
}

function esFalla(r: RecordatorioLeido, p: ParametrosRiesgo): boolean {
  if (r.motivo === null) return false;
  const lista: readonly string[] =
    r.estado === 'fallido'
      ? p.motivosFalla.fallido
      : r.estado === 'omitido'
        ? p.motivosFalla.omitido
        : [];
  return lista.includes(r.motivo);
}
