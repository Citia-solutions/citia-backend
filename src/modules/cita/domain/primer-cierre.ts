import { TipoCambio } from './cambio-cita.entity';
import { EstadoCita } from './cita.entity';

/**
 * El PRIMER cierre de una cita (US-08, plan `context/US/08-ficha-paciente.md`;
 * ADR-14 E9, DT-48): el cambio más antiguo de su bitácora cuyo tipo es uno de
 * `TIPOS_CIERRE` (orden `ocurrido_en, id`).
 *
 * - `ocurridoEn`: desde aquí se mide el plazo para corregir el cierre (una
 *   corrección posterior no lo alarga).
 * - `estadoAnterior`: el estado de la cita ANTES de ese primer cierre. Decide
 *   el destino de una corrección a "No asistió": `confirmada` → `no_asistio`;
 *   si no, `ghosting`.
 *
 * Lo lee `CambioCitaRepository.primerCierre`.
 */
export interface PrimerCierre {
  ocurridoEn: Date;
  estadoAnterior: EstadoCita;
}

/** Los tipos de cambio de la bitácora que cierran una cita (su desenlace). */
export const TIPOS_CIERRE: readonly TipoCambio[] = [
  TipoCambio.ASISTIO,
  TipoCambio.NO_ASISTIO,
  TipoCambio.GHOSTING,
];
