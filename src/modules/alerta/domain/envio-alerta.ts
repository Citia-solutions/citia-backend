import type { PoliticaReintentoSalida } from '../../../shared/application/politica-reintento-salida';
import { TipoAlerta } from './alerta';
import { SuscripcionPush } from './dispositivo';

/** Por dónde sale el aviso. `correo` entra en la entrega 3b; la tabla ya lo admite. */
export enum CanalAlerta {
  PUSH = 'push',
  CORREO = 'correo',
}

export enum EstadoEnvioAlerta {
  PENDIENTE = 'pendiente',
  /** El servicio push lo aceptó. Que llegó lo dice `recibido_en` (acuse). */
  ENVIADO = 'enviado',
  FALLIDO = 'fallido',
  /** No hacía falta o ya no tenía sentido; el porqué queda en `ultimo_error`. */
  OMITIDO = 'omitido',
}

/** Por qué se omitió un envío push. */
export enum MotivoOmision {
  LEIDA = 'leida',
  SIN_DISPOSITIVO = 'sin_dispositivo',
  /** Dispositivo verificado antes del último cambio de contraseña (A3). */
  SESION_CORTADA = 'sesion_cortada',
  VENCIDO = 'vencido',
}

/** Horas en que un aviso sigue sirviendo, también con el dispositivo apagado (A5). */
export const VIGENCIA_PUSH_MS = 4 * 60 * 60 * 1000;

/** 40, 80, 160 y 320 s entre intentos: `fallido` al quinto, a los 10 minutos. */
export const POLITICA_REINTENTO_PUSH: Readonly<PoliticaReintentoSalida> =
  Object.freeze({
    maxIntentos: 5,
    esperaBaseMs: 40_000,
    esperaMaximaMs: 320_000,
    variacion: 0.2,
  });

/** Un envío push reclamado, con lo necesario para decidir y armar el aviso. */
export interface EnvioPush {
  id: string;
  intentos: number;
  alerta: {
    id: string;
    tenantId: string;
    usuarioId: string;
    tipo: TipoAlerta;
    citaId: string | null;
    inicioCita: Date | null;
    ocurridaEn: Date;
    leidaEn: Date | null;
  };
  /** `null` si se dio de baja, o si hoy es de otro usuario. */
  dispositivo: (SuscripcionPush & { id: string; verificadoEn: Date }) | null;
}

/** Cómo queda la fila después de un intento. */
export interface CambioEnvio {
  estado: EstadoEnvioAlerta;
  intentos: number;
  /** Solo si sigue `pendiente`. */
  proximoIntentoEn: Date | null;
  /** Código corto; nunca un mensaje ni el `endpoint`. */
  ultimoError: string | null;
}
