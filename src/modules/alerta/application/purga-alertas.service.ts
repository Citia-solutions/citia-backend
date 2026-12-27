import { TransactionRunner } from '../../../shared/application/transaction-runner';
import { RETENCION_ALERTAS_DIAS } from '../domain/alerta';
import { AlertaRepository } from '../domain/alerta.repository';

const DIA_MS = 24 * 60 * 60 * 1000;

export interface ResultadoPurgaAlertas {
  /** `false` si otra réplica tenía el candado: no es un error. */
  ejecutada: boolean;
  borradas: number;
}

/**
 * Borra las alertas de más de `RETENCION_ALERTAS_DIAS` días, leídas o no
 * (ADR-19 §6). BARRIDO GLOBAL (ADR-12 §6): solo lo invoca `alertas.purga`.
 */
export class PurgaAlertasService {
  constructor(
    private readonly transacciones: TransactionRunner,
    private readonly alertas: AlertaRepository,
    private readonly reloj: () => Date = () => new Date(),
  ) {}

  /** Lanza si falla la base. */
  ejecutar(): Promise<ResultadoPurgaAlertas> {
    const limite = new Date(
      this.reloj().getTime() - RETENCION_ALERTAS_DIAS * DIA_MS,
    );
    return this.transacciones.run((tx) => this.alertas.purgar(limite, tx));
  }
}
