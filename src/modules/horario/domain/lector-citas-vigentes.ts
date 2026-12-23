import { TransactionContext } from '../../../shared/application/transaction-runner';

/** Lo único que el horario necesita de una cita. Sin ids ni datos del paciente. */
export interface VentanaCita {
  inicio: Date;
  duracionMin: number;
}

/**
 * Lectura de `citas` (módulo `cita`) para decirle al profesional cuántas citas
 * ya agendadas quedan fuera del horario que acaba de guardar. Con SQL propio
 * (ADR-17) y no importando `cita`, porque `cita` depende de `horario`.
 */
export abstract class LectorCitasVigentes {
  /**
   * Citas `pendiente` o `confirmada` del profesional con `inicio` en
   * `[desde, hasta)`; `hasta: null` = sin tope.
   */
  abstract entre(
    tenantId: string,
    usuarioId: string,
    desde: Date,
    hasta: Date | null,
    tx?: TransactionContext,
  ): Promise<VentanaCita[]>;
}
