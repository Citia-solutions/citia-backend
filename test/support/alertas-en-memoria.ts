import { randomUUID } from 'node:crypto';

import {
  Alerta,
  NuevaAlerta,
  TipoAlerta,
} from '../../src/modules/alerta/domain/alerta';
import {
  AlertaRepository,
  Destinatario,
  FiltroAlertas,
  ResumenAlertas,
} from '../../src/modules/alerta/domain/alerta.repository';
import { LectorAlertas } from '../../src/modules/alerta/domain/lector-alertas';
import { TransactionContext } from '../../src/shared/application/transaction-runner';

function exigirTx(tx: TransactionContext): void {
  if (!tx) throw new Error('requiere una transacción');
}

/**
 * `AlertaRepository` fiel al contrato del puerto: las dos claves únicas, el
 * orden del historial, el aislamiento por destinatario y no tocar la fecha de
 * las ya leídas. Lo que NO reproduce: la reversión de la transacción y el
 * candado de la purga.
 */
export class AlertaRepositoryEnMemoria extends AlertaRepository {
  readonly filas: (Alerta & { creadaEn: Date })[] = [];

  constructor(private readonly reloj: () => Date = () => new Date()) {
    super();
  }

  // Las funciones son `async` para rechazar, no lanzar, sin `tx`.
  // eslint-disable-next-line @typescript-eslint/require-await
  async crear(
    alertas: readonly NuevaAlerta[],
    tx: TransactionContext,
  ): Promise<number> {
    exigirTx(tx);
    let creadas = 0;
    for (const nueva of alertas) {
      if (this.filas.some((fila) => chocan(fila, nueva))) continue;
      this.filas.push({ ...nueva, id: randomUUID(), creadaEn: this.reloj() });
      creadas++;
    }
    return creadas;
  }

  listar(
    de: Destinatario,
    { soloNoLeidas, despuesDe, limite }: FiltroAlertas,
  ): Promise<Alerta[]> {
    return Promise.resolve(
      this.de(de)
        .filter((a) => !soloNoLeidas || a.leidaEn === null)
        .filter((a) => despuesDe === null || comparar(despuesDe, a) < 0)
        .sort(comparar)
        .slice(0, limite)
        .map((a) => ({ ...a })),
    );
  }

  resumen(de: Destinatario): Promise<ResumenAlertas> {
    const mias = this.de(de).sort(comparar);
    return Promise.resolve({
      noLeidas: mias.filter((a) => a.leidaEn === null).length,
      ultimaEn: mias[0]?.ocurridaEn ?? null,
    });
  }

  marcarLeidas(
    de: Destinatario,
    ids: readonly string[],
    en: Date,
  ): Promise<void> {
    marcar(
      this.de(de).filter((a) => ids.includes(a.id)),
      en,
    );
    return Promise.resolve();
  }

  marcarLeidasHasta(de: Destinatario, hasta: Date, en: Date): Promise<void> {
    marcar(
      this.de(de).filter((a) => a.ocurridaEn <= hasta),
      en,
    );
    return Promise.resolve();
  }

  // eslint-disable-next-line @typescript-eslint/require-await
  async marcarLeidasPorSolicitud(
    tenantId: string,
    solicitudId: string,
    en: Date,
    tx: TransactionContext,
  ): Promise<void> {
    exigirTx(tx);
    marcar(
      this.filas.filter(
        (a) => a.tenantId === tenantId && a.solicitudId === solicitudId,
      ),
      en,
    );
  }

  // eslint-disable-next-line @typescript-eslint/require-await
  async purgar(
    limite: Date,
    tx: TransactionContext,
  ): Promise<{ ejecutada: boolean; borradas: number }> {
    exigirTx(tx);
    const quedan = this.filas.filter((a) => a.creadaEn >= limite);
    const borradas = this.filas.length - quedan.length;
    this.filas.splice(0, this.filas.length, ...quedan);
    return { ejecutada: true, borradas };
  }

  private de({ tenantId, usuarioId }: Destinatario) {
    return this.filas.filter(
      (a) => a.tenantId === tenantId && a.usuarioId === usuarioId,
    );
  }
}

/** `LectorAlertas` sobre una "base" que la prueba cambia a mano. */
export class LectorAlertasEnMemoria extends LectorAlertas {
  /** Usuarios por organización. */
  readonly usuarios = new Map<string, string[]>();
  /** Solicitudes en `recibida`, como `tenantId/solicitudId`. */
  readonly porResponder = new Set<string>();
  /** Nombres por cita y por solicitud, como `tenantId/id`. */
  readonly citas = new Map<string, string>();
  readonly solicitudes = new Map<string, string>();

  // eslint-disable-next-line @typescript-eslint/require-await
  async usuariosDe(
    tenantId: string,
    tx: TransactionContext,
  ): Promise<string[]> {
    exigirTx(tx);
    return [...(this.usuarios.get(tenantId) ?? [])];
  }

  // eslint-disable-next-line @typescript-eslint/require-await
  async solicitudPorResponder(
    tenantId: string,
    solicitudId: string,
    tx: TransactionContext,
  ): Promise<boolean> {
    exigirTx(tx);
    return this.porResponder.has(`${tenantId}/${solicitudId}`);
  }

  nombresPorCita(
    tenantId: string,
    ids: readonly string[],
  ): Promise<Map<string, string>> {
    return Promise.resolve(buscar(this.citas, tenantId, ids));
  }

  nombresPorSolicitud(
    tenantId: string,
    ids: readonly string[],
  ): Promise<Map<string, string>> {
    return Promise.resolve(buscar(this.solicitudes, tenantId, ids));
  }
}

function buscar(
  nombres: ReadonlyMap<string, string>,
  tenantId: string,
  ids: readonly string[],
): Map<string, string> {
  const encontrados = new Map<string, string>();
  for (const id of ids) {
    const nombre = nombres.get(`${tenantId}/${id}`);
    if (nombre !== undefined) encontrados.set(id, nombre);
  }
  return encontrados;
}

function chocan(fila: Alerta, nueva: NuevaAlerta): boolean {
  if (fila.usuarioId !== nueva.usuarioId) return false;
  if (fila.eventoId === nueva.eventoId) return true;
  return (
    fila.tipo === TipoAlerta.CITA_RIESGO_ALTO &&
    nueva.tipo === TipoAlerta.CITA_RIESGO_ALTO &&
    fila.citaId === nueva.citaId &&
    fila.inicioCita?.getTime() === nueva.inicioCita?.getTime()
  );
}

/** Orden del historial: `ocurridaEn` y `id` descendentes. */
function comparar(
  a: Pick<Alerta, 'ocurridaEn' | 'id'>,
  b: Pick<Alerta, 'ocurridaEn' | 'id'>,
): number {
  const porFecha = b.ocurridaEn.getTime() - a.ocurridaEn.getTime();
  if (porFecha !== 0) return porFecha;
  if (a.id === b.id) return 0;
  return a.id < b.id ? 1 : -1;
}

function marcar(filas: readonly Alerta[], en: Date): void {
  for (const fila of filas) fila.leidaEn ??= en;
}
