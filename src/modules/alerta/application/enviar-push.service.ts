import {
  agotoIntentos,
  calcularEsperaReintentoMs,
  PoliticaReintentoSalida,
} from '../../../shared/application/politica-reintento-salida';
import {
  TransactionContext,
  TransactionRunner,
} from '../../../shared/application/transaction-runner';
import {
  CanalPush,
  MensajePush,
  ResultadoPush,
  TipoResultadoPush,
} from '../domain/canal-push';
import { DispositivoRepository } from '../domain/dispositivo.repository';
import {
  EnvioPush,
  EstadoEnvioAlerta,
  MotivoOmision,
  POLITICA_REINTENTO_PUSH,
  VIGENCIA_PUSH_MS,
} from '../domain/envio-alerta';
import { EnvioAlertaRepository } from '../domain/envio-alerta.repository';
import { LectorAlertas } from '../domain/lector-alertas';
import { armarContenidoPush } from './contenido-push';

/**
 * Tope de una llamada al canal. El adaptador corta a los 10 s sin respuesta;
 * este es la defensa del caso de uso, porque la fila queda bloqueada mientras
 * dura la llamada.
 */
export const TIEMPO_MAXIMO_ENVIO_PUSH_MS = 11_000;

export interface ConfiguracionEnvioPush {
  /** `APP_TZ`: la fecha de la cita en el texto. */
  tz: string;
  tiempoMaximoEnvioMs?: number;
  /** En [0, 1): la variación de la espera de reintento. Para las pruebas. */
  aleatorio?: () => number;
}

export interface OpcionesEnvioPush {
  /** Envíos como mucho en este tick (entero ≥ 1). */
  lote: number;
  /** Se consulta antes de reclamar cada envío: `false` corta (apagado ordenado). */
  continuar?: () => boolean;
}

/** Un envío con problemas, para el log: solo ids y un código. */
export interface FalloEnvioPush {
  envioId: string;
  alertaId: string;
  tenantId: string;
  codigo: string;
}

export interface ResultadoEnvioPush {
  /** Envíos reclamados. */
  procesados: number;
  enviados: number;
  omitidos: number;
  /** Fallos que se reintentarán (transitorios o propios). */
  reintentos: number;
  /** Dispositivos que ya no existían (404 o 410), dados de baja. */
  vencidos: number;
  /** Quedaron `fallido` al quinto intento. */
  agotados: FalloEnvioPush[];
  /** El servicio los rechazó: es un problema nuestro, hay que mirarlo. */
  rechazados: FalloEnvioPush[];
  /**
   * Errores PROPIOS: se revirtió la transacción del envío y el fallo se
   * registró aparte. También cuentan en `reintentos` o `agotados`.
   */
  erroresInternos: FalloEnvioPush[];
  /** `true` si `continuar()` cortó el lote (apagado). */
  interrumpido: boolean;
}

/** Cómo terminó un envío reclamado. */
type Desenlace =
  | { tipo: 'enviado' }
  | { tipo: 'omitido' }
  | { tipo: 'reintento' }
  | { tipo: 'vencido' }
  | { tipo: 'agotado'; codigo: string }
  | { tipo: 'rechazado'; codigo: string }
  | { tipo: 'sin_cambios' };

interface UnEnvio {
  envio: EnvioPush;
  desenlace: Desenlace;
  /** El error propio, si lo hubo (código). */
  errorInterno: string | null;
}

/**
 * Envío de los avisos push (US-05, ADR-19 §4), invocado por el job
 * `alertas.push` cada 5 s. BARRIDO GLOBAL (ADR-12 §6). Sigue el patrón de
 * `EnviarMensajesSoporteService`: hasta `lote` envíos, UNA transacción por
 * envío, abierta durante la llamada con la fila bloqueada.
 *
 * Antes de llamar, `omitido` con su motivo si la alerta ya se leyó, no hay
 * dispositivo, se verificó antes del último cambio de contraseña (A3), o el
 * hecho pasó hace más de 4 horas (A5).
 *
 * | Resultado del canal | Fila | Además |
 * |---|---|---|
 * | aceptado | `enviado` | |
 * | dispositivo vencido | `fallido` con el código | se borra el dispositivo |
 * | transitorio | reintento; `fallido` al 5.º | |
 * | rechazado | `fallido` con el código | se reporta para la alerta del log |
 * | error propio | se revierte y se registra el fallo en OTRA transacción | |
 *
 * Ninguno corta el lote. Si el servicio aceptó y el commit falla, el reintento
 * puede repetir el aviso: lleva el mismo `envioId`.
 *
 * Sin claves VAPID no reclama nada. No registra logs: devuelve el resultado.
 */
export class EnviarPushService {
  private readonly tiempoMaximoMs: number;
  private readonly aleatorio: () => number;
  private readonly politica: Readonly<PoliticaReintentoSalida> =
    POLITICA_REINTENTO_PUSH;

  constructor(
    private readonly transacciones: TransactionRunner,
    private readonly envios: EnvioAlertaRepository,
    private readonly dispositivos: DispositivoRepository,
    private readonly lector: LectorAlertas,
    private readonly canal: CanalPush,
    private readonly configuracion: ConfiguracionEnvioPush,
    private readonly reloj: () => Date = () => new Date(),
  ) {
    this.tiempoMaximoMs =
      configuracion.tiempoMaximoEnvioMs ?? TIEMPO_MAXIMO_ENVIO_PUSH_MS;
    this.aleatorio = configuracion.aleatorio ?? Math.random;
  }

  /**
   * Un tick. Lanza SOLO si falla la infraestructura: no se pudo reclamar, ni
   * registrar un error propio.
   */
  async ejecutar({
    lote,
    continuar = () => true,
  }: OpcionesEnvioPush): Promise<ResultadoEnvioPush> {
    if (!Number.isInteger(lote) || lote < 1) {
      throw new RangeError(
        `EnviarPushService: el lote debe ser un entero ≥ 1 (llegó ${String(lote)})`,
      );
    }
    const resultado: ResultadoEnvioPush = {
      procesados: 0,
      enviados: 0,
      omitidos: 0,
      reintentos: 0,
      vencidos: 0,
      agotados: [],
      rechazados: [],
      erroresInternos: [],
      interrumpido: false,
    };
    if (this.canal.clavePublica === null) return resultado;

    for (let i = 0; i < lote; i++) {
      if (!continuar()) {
        resultado.interrumpido = true;
        break;
      }
      const uno = await this.procesarSiguiente();
      if (uno === null) break;
      contar(resultado, uno);
    }
    return resultado;
  }

  /** Reclama y procesa UN envío; `null` si no queda ninguno listo y libre. */
  private async procesarSiguiente(): Promise<UnEnvio | null> {
    // Fuera del callback: si la transacción falla, hay que saber qué reclamó.
    const tomado: { envio: EnvioPush | null } = { envio: null };
    try {
      return await this.transacciones.run(async (tx) => {
        const envio = await this.envios.reclamarPush(this.reloj(), tx);
        if (!envio) return null;
        tomado.envio = envio;
        const desenlace = await this.procesar(envio, tx);
        return { envio, desenlace, errorInterno: null };
      });
    } catch (error: unknown) {
      if (!tomado.envio) throw error; // ni siquiera se pudo reclamar
      return this.registrarErrorPropio(tomado.envio, error);
    }
  }

  private async procesar(
    envio: EnvioPush,
    tx: TransactionContext,
  ): Promise<Desenlace> {
    const { alerta, dispositivo } = envio;
    if (alerta.leidaEn !== null) {
      return this.omitir(envio, MotivoOmision.LEIDA, tx);
    }
    if (dispositivo === null) {
      return this.omitir(envio, MotivoOmision.SIN_DISPOSITIVO, tx);
    }
    const corte = await this.lector.sesionesValidasDesde(
      alerta.tenantId,
      alerta.usuarioId,
      tx,
    );
    if (corte !== null && dispositivo.verificadoEn < corte) {
      return this.omitir(envio, MotivoOmision.SESION_CORTADA, tx);
    }
    const ahora = this.reloj();
    const quedanMs =
      alerta.ocurridaEn.getTime() + VIGENCIA_PUSH_MS - ahora.getTime();
    if (quedanMs < 0) {
      return this.omitir(envio, MotivoOmision.VENCIDO, tx);
    }

    const respuesta = await this.llamarCanal({
      destino: {
        endpoint: dispositivo.endpoint,
        claveP256dh: dispositivo.claveP256dh,
        claveAuth: dispositivo.claveAuth,
      },
      contenido: JSON.stringify(
        armarContenidoPush(envio.id, alerta, ahora, this.configuracion.tz),
      ),
      // Con el reloj de otra réplica atrasado no puede pasar de la vigencia.
      vigenciaSeg: Math.floor(Math.min(quedanMs, VIGENCIA_PUSH_MS) / 1000),
    });
    return this.aplicar(envio, dispositivo.id, respuesta, tx);
  }

  private async omitir(
    { id, intentos }: EnvioPush,
    motivo: MotivoOmision,
    tx: TransactionContext,
  ): Promise<Desenlace> {
    await this.envios.guardar(
      id,
      {
        estado: EstadoEnvioAlerta.OMITIDO,
        intentos,
        proximoIntentoEn: null,
        ultimoError: motivo,
      },
      tx,
    );
    return { tipo: 'omitido' };
  }

  private async aplicar(
    { id, intentos }: EnvioPush,
    dispositivoId: string,
    { tipo, codigo }: ResultadoPush,
    tx: TransactionContext,
  ): Promise<Desenlace> {
    const terminar = (estado: EstadoEnvioAlerta, ultimoError: string | null) =>
      this.envios.guardar(
        id,
        { estado, intentos: intentos + 1, proximoIntentoEn: null, ultimoError },
        tx,
      );
    switch (tipo) {
      case TipoResultadoPush.ACEPTADO:
        await terminar(EstadoEnvioAlerta.ENVIADO, null);
        return { tipo: 'enviado' };
      case TipoResultadoPush.DISPOSITIVO_VENCIDO:
        await this.dispositivos.borrarVencido(dispositivoId, tx);
        await terminar(EstadoEnvioAlerta.FALLIDO, codigo);
        return { tipo: 'vencido' };
      case TipoResultadoPush.TRANSITORIO:
        return this.registrarFallo(id, intentos, codigo, tx);
      case TipoResultadoPush.RECHAZADO:
        await terminar(EstadoEnvioAlerta.FALLIDO, codigo);
        return { tipo: 'rechazado', codigo };
    }
  }

  /** Suma un intento: vuelve a la cola con espera, o `fallido` si los agotó. */
  private async registrarFallo(
    id: string,
    intentosPrevios: number,
    codigo: string,
    tx: TransactionContext,
  ): Promise<Desenlace> {
    const intentos = intentosPrevios + 1;
    const agotado = agotoIntentos(intentos, this.politica);
    await this.envios.guardar(
      id,
      {
        estado: agotado
          ? EstadoEnvioAlerta.FALLIDO
          : EstadoEnvioAlerta.PENDIENTE,
        intentos,
        proximoIntentoEn: agotado
          ? null
          : new Date(
              this.reloj().getTime() +
                calcularEsperaReintentoMs(
                  intentosPrevios,
                  this.politica,
                  this.aleatorio,
                ),
            ),
        ultimoError: codigo,
      },
      tx,
    );
    return agotado ? { tipo: 'agotado', codigo } : { tipo: 'reintento' };
  }

  /** El puerto promete no lanzar: si lanza o se pasa del tope, es error propio. */
  private llamarCanal(mensaje: MensajePush): Promise<ResultadoPush> {
    return conTiempoLimite(this.canal.enviar(mensaje), this.tiempoMaximoMs);
  }

  /**
   * Algo propio lanzó y revirtió la transacción del envío. En OTRA se registra
   * el fallo, para que una fila rota no vuelva a la cabeza de la cola en el
   * mismo tick ni la trabe para siempre. Si esto también falla, es
   * infraestructura y sube el error ORIGINAL.
   */
  private async registrarErrorPropio(
    envio: EnvioPush,
    error: unknown,
  ): Promise<UnEnvio> {
    const codigo = nombreDeError(error);
    let desenlace: Desenlace;
    try {
      desenlace = await this.transacciones.run(async (tx) => {
        const intentos = await this.envios.bloquearPendiente(envio.id, tx);
        return intentos === null
          ? { tipo: 'sin_cambios' }
          : this.registrarFallo(envio.id, intentos, codigo, tx);
      });
    } catch {
      throw error;
    }
    return { envio, desenlace, errorInterno: codigo };
  }
}

function contar(
  resultado: ResultadoEnvioPush,
  { envio, desenlace, errorInterno }: UnEnvio,
): void {
  resultado.procesados++;
  if (errorInterno !== null) {
    resultado.erroresInternos.push(fallo(envio, errorInterno));
  }
  switch (desenlace.tipo) {
    case 'enviado':
      resultado.enviados++;
      break;
    case 'omitido':
      resultado.omitidos++;
      break;
    case 'reintento':
      resultado.reintentos++;
      break;
    case 'vencido':
      resultado.vencidos++;
      break;
    case 'agotado':
      resultado.agotados.push(fallo(envio, desenlace.codigo));
      break;
    case 'rechazado':
      resultado.rechazados.push(fallo(envio, desenlace.codigo));
      break;
    case 'sin_cambios':
      break;
  }
}

function fallo({ id, alerta }: EnvioPush, codigo: string): FalloEnvioPush {
  return {
    envioId: id,
    alertaId: alerta.id,
    tenantId: alerta.tenantId,
    codigo,
  };
}

/** El nombre del error, nunca su mensaje: puede traer datos. */
function nombreDeError(error: unknown): string {
  const nombre = error instanceof Error ? error.name : '';
  return /^\w{1,64}$/.test(nombre) ? nombre : 'Error';
}

class TiempoAgotadoEnvioPushError extends Error {
  constructor() {
    super('tiempo_agotado');
    this.name = 'TiempoAgotadoEnvioPushError';
  }
}

function conTiempoLimite<T>(promesa: Promise<T>, ms: number): Promise<T> {
  let temporizador: ReturnType<typeof setTimeout> | undefined;
  const limite = new Promise<never>((_, rechazar) => {
    temporizador = setTimeout(
      () => rechazar(new TiempoAgotadoEnvioPushError()),
      ms,
    );
  });
  return Promise.race([promesa, limite]).finally(() =>
    clearTimeout(temporizador),
  );
}
