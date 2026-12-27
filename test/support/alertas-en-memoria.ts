import { randomUUID } from 'node:crypto';

import {
  Alerta,
  NuevaAlerta,
  TipoAlerta,
  TIPOS_CON_AVISO,
} from '../../src/modules/alerta/domain/alerta';
import {
  AlertaRepository,
  Destinatario,
  FiltroAlertas,
  ResumenAlertas,
} from '../../src/modules/alerta/domain/alerta.repository';
import {
  CanalPush,
  MensajePush,
  ResultadoPush,
  TipoResultadoPush,
} from '../../src/modules/alerta/domain/canal-push';
import {
  Dispositivo,
  DispositivoAVerificar,
  MAXIMO_DISPOSITIVOS_POR_USUARIO,
} from '../../src/modules/alerta/domain/dispositivo';
import { DispositivoRepository } from '../../src/modules/alerta/domain/dispositivo.repository';
import {
  CambioEnvio,
  EnvioPush,
  EstadoEnvioAlerta,
} from '../../src/modules/alerta/domain/envio-alerta';
import { EnvioAlertaRepository } from '../../src/modules/alerta/domain/envio-alerta.repository';
import { LectorAlertas } from '../../src/modules/alerta/domain/lector-alertas';
import { TransactionContext } from '../../src/shared/application/transaction-runner';
import { TxSoporteEnMemoria } from './soporte-en-memoria';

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
  ): Promise<string[]> {
    exigirTx(tx);
    const creadas: string[] = [];
    for (const nueva of alertas) {
      if (this.filas.some((fila) => chocan(fila, nueva))) continue;
      const id = randomUUID();
      this.filas.push({ ...nueva, id, creadaEn: this.reloj() });
      creadas.push(id);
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
      ultimoAvisoEn:
        mias.find((a) => a.leidaEn === null && TIPOS_CON_AVISO.includes(a.tipo))
          ?.ocurridaEn ?? null,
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
  /** Corte de sesiones, como `tenantId/usuarioId`. */
  readonly cortes = new Map<string, Date>();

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

  sesionesValidasDesde(
    tenantId: string,
    usuarioId: string,
  ): Promise<Date | null> {
    return Promise.resolve(this.cortes.get(`${tenantId}/${usuarioId}`) ?? null);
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

/**
 * Con el `tx` de `TransaccionesSoporteEnMemoria`, la escritura se aplica al
 * confirmar y se pierde al revertir; con cualquier otro, en el momento.
 */
function escribir(tx: TransactionContext, aplicar: () => void): void {
  exigirTx(tx);
  if (tx instanceof TxSoporteEnMemoria) tx.alConfirmar.push(aplicar);
  else aplicar();
}

/** `DispositivoRepository` fiel al contrato del puerto, sin la concurrencia. */
export class DispositivoRepositoryEnMemoria extends DispositivoRepository {
  filas: (DispositivoAVerificar & Dispositivo)[] = [];

  // eslint-disable-next-line @typescript-eslint/require-await
  async verificar(
    dispositivo: DispositivoAVerificar,
    en: Date,
    tx: TransactionContext,
  ): Promise<Dispositivo> {
    const actual = this.filas.find((d) => d.endpoint === dispositivo.endpoint);
    const id = actual && esDe(dispositivo)(actual) ? actual.id : randomUUID();
    const fila = { ...dispositivo, id, verificadoEn: en };
    escribir(tx, () => {
      const otros = this.filas.filter(
        (d) => d.endpoint !== dispositivo.endpoint,
      );
      const sobran = otros
        .filter(esDe(dispositivo))
        .sort(recientePrimero)
        .slice(MAXIMO_DISPOSITIVOS_POR_USUARIO - 1);
      this.filas = [...otros.filter((d) => !sobran.includes(d)), fila];
    });
    return publico(fila);
  }

  listar(de: Destinatario, desde: Date | null): Promise<Dispositivo[]> {
    return Promise.resolve(
      this.filas
        .filter(esDe(de))
        .filter((d) => desde === null || d.verificadoEn >= desde)
        .sort(recientePrimero)
        .map(publico),
    );
  }

  borrar(de: Destinatario, id: string): Promise<void> {
    this.filas = this.filas.filter((d) => d.id !== id || !esDe(de)(d));
    return Promise.resolve();
  }

  // eslint-disable-next-line @typescript-eslint/require-await
  async borrarVencido(id: string, tx: TransactionContext): Promise<void> {
    escribir(tx, () => {
      this.filas = this.filas.filter((d) => d.id !== id);
    });
  }
}

export interface FilaEnvioEnMemoria extends CambioEnvio {
  id: string;
  alertaId: string;
  dispositivoId: string;
  recibidoEn: Date | null;
}

/**
 * `EnvioAlertaRepository` sobre las alertas y los dispositivos en memoria. Lo
 * que NO reproduce: los bloqueos entre transacciones (van contra Postgres).
 */
export class EnvioAlertaRepositoryEnMemoria extends EnvioAlertaRepository {
  readonly filas: FilaEnvioEnMemoria[] = [];

  constructor(
    private readonly alertas: AlertaRepositoryEnMemoria,
    private readonly dispositivos: DispositivoRepositoryEnMemoria,
  ) {
    super();
  }

  // eslint-disable-next-line @typescript-eslint/require-await
  async crearPush(
    alertaIds: readonly string[],
    en: Date,
    tx: TransactionContext,
  ): Promise<number> {
    const nuevas = this.alertas.filas
      .filter((a) => alertaIds.includes(a.id))
      .flatMap((a) =>
        this.dispositivos.filas
          .filter(esDe(a))
          .map((d) => ({ alertaId: a.id, dispositivoId: d.id })),
      )
      .filter(
        (n) =>
          !this.filas.some(
            (e) =>
              e.alertaId === n.alertaId && e.dispositivoId === n.dispositivoId,
          ),
      );
    escribir(tx, () =>
      this.filas.push(
        ...nuevas.map((n) => ({
          ...n,
          id: randomUUID(),
          estado: EstadoEnvioAlerta.PENDIENTE,
          intentos: 0,
          proximoIntentoEn: en,
          ultimoError: null,
          recibidoEn: null,
        })),
      ),
    );
    return nuevas.length;
  }

  // eslint-disable-next-line @typescript-eslint/require-await
  async reclamarPush(
    ahora: Date,
    tx: TransactionContext,
  ): Promise<EnvioPush | null> {
    exigirTx(tx);
    const [fila] = this.filas
      .filter(
        (e) =>
          e.estado === EstadoEnvioAlerta.PENDIENTE &&
          e.proximoIntentoEn !== null &&
          e.proximoIntentoEn <= ahora,
      )
      .sort(
        (a, b) => a.proximoIntentoEn!.getTime() - b.proximoIntentoEn!.getTime(),
      );
    if (!fila) return null;
    const alerta = this.alertas.filas.find((a) => a.id === fila.alertaId)!;
    const dispositivo = this.dispositivos.filas
      .filter(esDe(alerta))
      .find((d) => d.id === fila.dispositivoId);
    return {
      id: fila.id,
      intentos: fila.intentos,
      alerta: { ...alerta },
      dispositivo: dispositivo ? { ...dispositivo } : null,
    };
  }

  // eslint-disable-next-line @typescript-eslint/require-await
  async bloquearPendiente(
    id: string,
    tx: TransactionContext,
  ): Promise<number | null> {
    exigirTx(tx);
    const fila = this.filas.find((e) => e.id === id);
    return fila?.estado === EstadoEnvioAlerta.PENDIENTE ? fila.intentos : null;
  }

  // eslint-disable-next-line @typescript-eslint/require-await
  async guardar(
    id: string,
    cambio: CambioEnvio,
    tx: TransactionContext,
  ): Promise<void> {
    const fila = this.filas.find((e) => e.id === id);
    if (fila?.estado !== EstadoEnvioAlerta.PENDIENTE) {
      throw new Error(`guardar: el envío ${id} no está pendiente`);
    }
    escribir(tx, () => Object.assign(fila, cambio));
  }

  acusar(envioId: string, en: Date): Promise<void> {
    const fila = this.filas.find((e) => e.id === envioId);
    if (fila) fila.recibidoEn ??= en;
    return Promise.resolve();
  }
}

/** `CanalPush` sin red: responde lo que haya en `respuestas` o `aceptado`. */
export class CanalPushFalso extends CanalPush {
  readonly enviados: MensajePush[] = [];
  /** En orden; un `Error` se lanza (el puerto promete no hacerlo). */
  readonly respuestas: (ResultadoPush | Error)[] = [];

  /** `null`: push apagado, como sin claves VAPID. */
  constructor(public clavePublica: string | null = 'clave-publica-de-prueba') {
    super();
  }

  enviar(mensaje: MensajePush): Promise<ResultadoPush> {
    this.enviados.push(mensaje);
    const respuesta = this.respuestas.shift() ?? {
      tipo: TipoResultadoPush.ACEPTADO,
      codigo: 'http_201',
    };
    return respuesta instanceof Error
      ? Promise.reject(respuesta)
      : Promise.resolve(respuesta);
  }
}

function esDe({ tenantId, usuarioId }: Destinatario) {
  return (fila: Destinatario): boolean =>
    fila.tenantId === tenantId && fila.usuarioId === usuarioId;
}

function recientePrimero(a: Dispositivo, b: Dispositivo): number {
  return b.verificadoEn.getTime() - a.verificadoEn.getTime();
}

function publico({ id, nombre, verificadoEn }: Dispositivo): Dispositivo {
  return { id, nombre, verificadoEn };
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
