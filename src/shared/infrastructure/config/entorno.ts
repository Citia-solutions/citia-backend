import { createECDH } from 'node:crypto';

import { OrigenCorsInvalidoError, normalizarOrigen } from './origenes-cors';

/**
 * Variables de entorno de la aplicación, validadas y con sus tipos y valores
 * por defecto. Es la ÚNICA fuente de verdad de la configuración: el resto del
 * código la lee con `ConfigService<Entorno, true>` (`get(..., { infer: true })`)
 * y no toca `process.env`.
 *
 * `validarEntorno` se pasa como `validate` a `ConfigModule.forRoot` (sin
 * librerías: ni Joi ni class-validator). Si algo no cuadra, el arranque falla
 * con TODOS los errores juntos y sin mostrar el valor de ningún secreto.
 *
 * Reglas generales:
 *  - Fuera de producción todo tiene un valor por defecto que deja arrancar la
 *    app y correr los tests sin configurar nada nuevo. Solo `JWT_SECRET` es
 *    obligatoria siempre, como ya lo era.
 *  - En producción (`NODE_ENV=production`) no hay defaults para la base de
 *    datos ni para `FRONTEND_URL`, y `JWT_SECRET` debe ser fuerte.
 *  - `ENLACE_CITA_CLAVE` tiene default solo fuera de producción; en producción
 *    es obligatoria, fuerte y distinta de `JWT_SECRET`.
 *  - En producción `MENSAJERIA_ADAPTADOR` es obligatoria (sin default), para
 *    que nunca quede en `registro` por omisión.
 *  - Las variables de Resend solo se exigen con `MENSAJERIA_ADAPTADOR=resend`.
 *  - Un valor vacío (`VAR=`) cuenta como no definido.
 *  - Una variable NUEVA entra opcional (o con default) también en producción,
 *    salvo decisión explícita: una obligatoria nueva tumbó production ~9
 *    minutos en el release de la Fase 3. Si viene mal escrita, sí detiene el
 *    arranque.
 *
 * Fuentes: ADR-13 §18 (recordatorios, Resend, Better Stack), ADR-12 §3 y §5
 * (outbox y planificador), US-03 paso 4 (CORS), ADR-07 (`APP_TZ`), contrato
 * de la Fase 3 §1 (E2) y §6 (enlace del paciente y límite de tasa), plan
 * US-07.01 (`CIERRE_GHOSTING_ACTIVO`, el job G1), ADR-15 §7 y plan US-10
 * (`SOPORTE_CORREO_DESTINO`), ADR-14 E11 y plan US-07.02
 * (`RIESGO_CITA_ACTIVO`), ADR-19 §4 y plan US-05 (`VAPID_*`).
 */

export const ENTORNOS_EJECUCION = [
  'development',
  'production',
  'test',
] as const;
export type EntornoEjecucion = (typeof ENTORNOS_EJECUCION)[number];

export const NIVELES_LOG = [
  'fatal',
  'error',
  'warn',
  'info',
  'debug',
  'trace',
  'silent',
] as const;
export type NivelLog = (typeof NIVELES_LOG)[number];

export const FORMATOS_LOG = ['json', 'pretty'] as const;
export type FormatoLog = (typeof FORMATOS_LOG)[number];

export const ADAPTADORES_MENSAJERIA = ['registro', 'resend'] as const;
export type AdaptadorMensajeria = (typeof ADAPTADORES_MENSAJERIA)[number];

export interface Entorno {
  NODE_ENV: EntornoEjecucion;
  PORT: number;

  DB_HOST: string;
  DB_PORT: number;
  DB_USER: string;
  DB_PASS: string;
  DB_NAME: string;

  JWT_SECRET: string;
  JWT_EXPIRES_IN: string;

  /**
   * Clave del HMAC que deriva el token del enlace del paciente (Fase 3, E2).
   * Secreto. Cambiarla invalida todos los enlaces ya enviados.
   */
  ENLACE_CITA_CLAVE: string;

  /** Origen canónico del frontend, normalizado (sin barra final). */
  FRONTEND_URL: string;
  /** Orígenes exactos y comodines de vistas previas, ya normalizados. */
  CORS_ORIGENES_EXTRA: readonly string[];

  APP_TZ: string;
  SOLICITUD_VENTANA_HORAS: number;

  /** Límite de tasa (Fase 3 §6). `false` lo apaga entero (default en test). */
  LIMITE_TASA_ACTIVO: boolean;

  // Observabilidad (ADR-13 §16)
  LOG_NIVEL: NivelLog;
  LOG_FORMATO: FormatoLog;
  BETTERSTACK_SOURCE_TOKEN?: string;
  BETTERSTACK_INGESTING_HOST?: string;
  BETTERSTACK_HEARTBEAT_SALIDA_URL?: string;
  BETTERSTACK_HEARTBEAT_RECORDATORIOS_URL?: string;

  // Outbox y planificador (ADR-12)
  PLANIFICADOR_ACTIVO: boolean;
  /**
   * Job G1 de cierre de citas (US-07.01, DT-11). `false` (defecto en TODOS los
   * entornos, también en producción): el job solo cuenta y lo deja en el log;
   * `true`: cierra como `ghosting` las citas `pendiente` que nadie marcó.
   */
  CIERRE_GHOSTING_ACTIVO: boolean;
  /**
   * Riesgo de la cita (US-07.02, ADR-14 E11, plan R8). `true` (defecto en
   * TODOS los entornos, también en producción y en test): es el interruptor
   * para APAGAR. `false`: `GET /api/riesgo/citas` responde `activo: false`
   * sin citas y la tarea `riesgo.evaluacion` no se programa. Se lee al
   * arrancar.
   */
  RIESGO_CITA_ACTIVO: boolean;
  EVENTOS_SALIDA_INTERVALO_SEG: number;
  EVENTOS_SALIDA_LOTE: number;
  EVENTOS_SALIDA_MAX_INTENTOS: number;
  EVENTOS_SALIDA_RETENCION_DIAS: number;

  // Mensajería (ADR-13 §8, §13, §18)
  MENSAJERIA_ADAPTADOR: AdaptadorMensajeria;
  RESEND_API_KEY?: string;
  RESEND_WEBHOOK_SECRET?: string;
  CORREO_DOMINIO?: string;
  CORREO_REMITENTE: string;
  RESEND_CUOTA_DIARIA: number;
  RESEND_CUOTA_MENSUAL: number;
  CUOTA_UMBRAL_AVISO: number;

  /**
   * Casilla que recibe los mensajes a soporte (US-10, ADR-15 §7): una
   * dirección simple (`soporte@dominio.tld`). OPCIONAL en todos los entornos,
   * también en producción: sin ella el job de envío no se registra y los
   * mensajes se guardan y esperan en `pendiente` (no se pierden).
   */
  SOPORTE_CORREO_DESTINO?: string;

  /**
   * Par de claves del web push (US-05, ADR-19 §4), en base64url, distinto por
   * entorno. OPCIONAL en todos: las dos o ninguna. Sin ellas el push queda
   * apagado y la campana funciona igual. La privada es un secreto.
   */
  VAPID_CLAVE_PUBLICA?: string;
  VAPID_CLAVE_PRIVADA?: string;
  /** Contacto que exige el protocolo: `mailto:` o una URL https. */
  VAPID_CONTACTO: string;

  // Recordatorios (ADR-13 §3, §5, §7, §11, §15, §16)
  RECORDATORIO_ANTELACIONES_MIN: readonly number[];
  RECORDATORIO_SILENCIO_DESDE: string;
  RECORDATORIO_SILENCIO_HASTA: string;
  RECORDATORIO_MARGEN_MINIMO_MIN: number;
  RECORDATORIO_ANTELACION_MINIMA_TARDIA_MIN: number;
  RECORDATORIO_MAX_INTENTOS: number;
  RECORDATORIO_LOTE: number;
  RECORDATORIO_INTERVALO_SEG: number;
  RECORDATORIO_MAX_DIARIO_POR_TENANT: number;
  RECORDATORIO_EXIGIR_CONSENTIMIENTO: boolean;
  RECORDATORIO_UMBRAL_TASA_FALLO: number;
  RECORDATORIO_UMBRAL_MUESTRA_MIN: number;
}

export class EntornoInvalidoError extends Error {
  constructor(readonly errores: readonly string[]) {
    super(
      `Variables de entorno inválidas (${errores.length}):\n` +
        errores.map((e) => `  - ${e}`).join('\n') +
        '\nRevisa .env (plantilla en .env.example) o las variables del servicio.',
    );
    this.name = 'EntornoInvalidoError';
  }
}

/**
 * Clave del enlace del paciente fuera de producción: deja arrancar la app y
 * correr los tests sin configurar nada. Está en `SECRETOS_DE_EJEMPLO`, así que
 * producción la rechaza. Exportada para las e2e que montan `CitaModule` con un
 * `ConfigModule` sin `validate` (ver `cita/infrastructure/seguridad`).
 */
export const ENLACE_CITA_CLAVE_DESARROLLO =
  'dev-only-enlace-cita-clave-no-usar-en-produccion';

/** Valores de ejemplo que nunca deben llegar a producción como secreto. */
const SECRETOS_DE_EJEMPLO = new Set([
  'dev-only-change-me-super-secret',
  ENLACE_CITA_CLAVE_DESARROLLO,
  'test-secret-e2e',
  'changeme',
  'secret',
]);
/** Largo mínimo en producción de `JWT_SECRET` y `ENLACE_CITA_CLAVE`. */
const LARGO_MINIMO_SECRETO_PRODUCCION = 32;

const HORA_HH_MM = /^([01]\d|2[0-3]):[0-5]\d$/;
const DOMINIO =
  /^(?=.{1,253}$)([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/i;
const CORREO = '[^\\s@<>]+@[^\\s@<>]+\\.[^\\s@<>]+';
const REMITENTE = new RegExp(`^(?:[^<>]+ <${CORREO}>|${CORREO})$`);
// Una sola dirección, sin nombre visible, `<>` ni listas (`,` o `;`).
const CORREO_SIMPLE = /^[^\s@<>,;]+@[^\s@<>,;]+\.[^\s@<>,;]+$/;
/** `VAPID_CONTACTO` si no está y `FRONTEND_URL` no es https. */
const VAPID_CONTACTO_POR_DEFECTO = 'https://citiahealth.cl';
// Formato de `ms`/jsonwebtoken: "3600", "15m", "12h", "1d", "7 days"…
const DURACION_JWT =
  /^\d+(\.\d+)?\s*(ms|msecs?|milliseconds?|s|secs?|seconds?|m|mins?|minutes?|h|hrs?|hours?|d|days?|w|weeks?|y|yrs?|years?)?$/i;

interface OpcionesEntero {
  defecto: number;
  min: number;
  max?: number;
}

interface OpcionesDecimal {
  defecto: number;
  /** Excluyente. */
  mayorQue: number;
  /** Incluyente. */
  max: number;
}

/**
 * Lee y convierte variables acumulando errores, para mostrarlos todos de una
 * vez en lugar de hacer arrancar la app N veces.
 */
class LectorEntorno {
  readonly errores: string[] = [];

  constructor(private readonly crudo: Record<string, unknown>) {}

  error(nombre: string, mensaje: string): void {
    this.errores.push(`${nombre}: ${mensaje}`);
  }

  /** Valor recortado, o `undefined` si no está o está vacío. */
  valor(nombre: string): string | undefined {
    const v = this.crudo[nombre];
    if (v === undefined || v === null) {
      return undefined;
    }
    if (
      typeof v !== 'string' &&
      typeof v !== 'number' &&
      typeof v !== 'boolean'
    ) {
      return undefined;
    }
    const texto = String(v).trim();
    return texto === '' ? undefined : texto;
  }

  texto(nombre: string, defecto: string): string {
    return this.valor(nombre) ?? defecto;
  }

  /** Obligatoria: registra el error y devuelve '' si falta. */
  obligatoria(nombre: string, motivo = 'es obligatoria'): string {
    const v = this.valor(nombre);
    if (v === undefined) {
      this.error(nombre, `${motivo}.`);
      return '';
    }
    return v;
  }

  entero(nombre: string, { defecto, min, max }: OpcionesEntero): number {
    const v = this.valor(nombre);
    if (v === undefined) {
      return defecto;
    }
    const n = /^-?\d+$/.test(v) ? Number(v) : NaN;
    const fueraDeRango =
      !Number.isSafeInteger(n) || n < min || (max !== undefined && n > max);
    if (fueraDeRango) {
      const rango = max === undefined ? `>= ${min}` : `entre ${min} y ${max}`;
      this.error(nombre, `debe ser un entero ${rango} (recibido "${v}").`);
      return defecto;
    }
    return n;
  }

  decimal(nombre: string, { defecto, mayorQue, max }: OpcionesDecimal): number {
    const v = this.valor(nombre);
    if (v === undefined) {
      return defecto;
    }
    const n = /^\d+(\.\d+)?$/.test(v) ? Number(v) : NaN;
    if (!Number.isFinite(n) || n <= mayorQue || n > max) {
      this.error(
        nombre,
        `debe ser un número mayor que ${mayorQue} y como mucho ${max} (recibido "${v}").`,
      );
      return defecto;
    }
    return n;
  }

  booleano(nombre: string, defecto: boolean): boolean {
    const v = this.valor(nombre)?.toLowerCase();
    if (v === undefined) {
      return defecto;
    }
    if (v === 'true' || v === '1') {
      return true;
    }
    if (v === 'false' || v === '0') {
      return false;
    }
    this.error(nombre, `debe ser true o false (recibido "${v}").`);
    return defecto;
  }

  enumerado<T extends string>(
    nombre: string,
    valores: readonly T[],
    defecto: T,
  ): T {
    const v = this.valor(nombre);
    if (v === undefined) {
      return defecto;
    }
    if ((valores as readonly string[]).includes(v)) {
      return v as T;
    }
    this.error(
      nombre,
      `debe ser uno de: ${valores.join(', ')} (recibido "${v}").`,
    );
    return defecto;
  }

  hora(nombre: string, defecto: string): string {
    const v = this.valor(nombre);
    if (v === undefined) {
      return defecto;
    }
    if (!HORA_HH_MM.test(v)) {
      this.error(nombre, `debe tener formato HH:mm de 24 h (recibido "${v}").`);
      return defecto;
    }
    return v;
  }

  zonaHoraria(nombre: string, defecto: string): string {
    const v = this.valor(nombre) ?? defecto;
    try {
      new Intl.DateTimeFormat('es-CL', { timeZone: v });
      return v;
    } catch {
      this.error(
        nombre,
        `no es una zona horaria IANA válida, p. ej. America/Santiago (recibido "${v}").`,
      );
      return defecto;
    }
  }

  /** URL https opcional. Es un secreto (lleva el token): no se muestra. */
  urlSecretaHttps(nombre: string): string | undefined {
    const v = this.valor(nombre);
    if (v === undefined) {
      return undefined;
    }
    try {
      const url = new URL(v);
      if (url.protocol === 'https:') {
        return v;
      }
    } catch {
      // cae al error de abajo
    }
    this.error(nombre, 'debe ser una URL https completa (valor oculto).');
    return undefined;
  }

  listaAntelaciones(nombre: string, defecto: readonly number[]): number[] {
    const v = this.valor(nombre);
    if (v === undefined) {
      return [...defecto];
    }
    const partes = v.split(',').map((p) => p.trim());
    const numeros = partes.map((p) => (/^\d+$/.test(p) ? Number(p) : NaN));
    const validos =
      numeros.length >= 1 &&
      numeros.length <= 3 &&
      numeros.every((n) => Number.isInteger(n) && n >= 30 && n <= 10_080) &&
      new Set(numeros).size === numeros.length;
    if (!validos) {
      this.error(
        nombre,
        `debe ser una lista de 1 a 3 enteros distintos entre 30 y 10080, separados por comas (recibido "${v}").`,
      );
      return [...defecto];
    }
    return numeros;
  }
}

/**
 * `validate` de `ConfigModule.forRoot`. Recibe el `.env` mezclado con
 * `process.env` y devuelve lo mismo más las variables conocidas ya
 * convertidas (números, booleanos, listas) y con sus valores por defecto.
 * Las variables desconocidas pasan sin tocar.
 */
export function validarEntorno(
  crudo: Record<string, unknown>,
): Entorno & Record<string, unknown> {
  const l = new LectorEntorno(crudo);

  const NODE_ENV = l.enumerado('NODE_ENV', ENTORNOS_EJECUCION, 'development');
  const produccion = NODE_ENV === 'production';
  const test = NODE_ENV === 'test';

  // Base de datos: defaults de desarrollo (los mismos de data-source.ts);
  // en producción, obligatorias.
  const enProduccion = 'es obligatoria en producción';
  const db = (nombre: string, defecto: string): string =>
    produccion ? l.obligatoria(nombre, enProduccion) : l.texto(nombre, defecto);

  const DB_HOST = db('DB_HOST', 'localhost');
  const DB_PORT = l.entero('DB_PORT', { defecto: 5432, min: 1, max: 65_535 });
  if (produccion && l.valor('DB_PORT') === undefined) {
    l.error('DB_PORT', `${enProduccion}.`);
  }
  const DB_USER = db('DB_USER', 'postgres');
  const DB_PASS = db('DB_PASS', 'postgres');
  const DB_NAME = db('DB_NAME', 'citia_dev');

  // Secretos de producción: largo mínimo y nunca un valor de ejemplo.
  const secretoDebil = (secreto: string): boolean =>
    secreto.length < LARGO_MINIMO_SECRETO_PRODUCCION ||
    SECRETOS_DE_EJEMPLO.has(secreto);
  const mensajeSecretoDebil = `en producción debe tener al menos ${LARGO_MINIMO_SECRETO_PRODUCCION} caracteres y no puede ser un valor de ejemplo (valor oculto).`;

  // JWT: obligatoria siempre (como antes). En producción, además, fuerte.
  const JWT_SECRET = l.obligatoria('JWT_SECRET');
  if (produccion && JWT_SECRET !== '' && secretoDebil(JWT_SECRET)) {
    l.error('JWT_SECRET', mensajeSecretoDebil);
  }

  // Enlace del paciente (Fase 3, E2): clave del HMAC del token. Fuera de
  // producción, un default para no tocar los tests; en producción,
  // obligatoria, fuerte y DISTINTA de JWT_SECRET (una filtración de una no
  // debe comprometer la otra).
  const ENLACE_CITA_CLAVE = produccion
    ? l.obligatoria('ENLACE_CITA_CLAVE', enProduccion)
    : l.texto('ENLACE_CITA_CLAVE', ENLACE_CITA_CLAVE_DESARROLLO);
  if (produccion && ENLACE_CITA_CLAVE !== '') {
    if (secretoDebil(ENLACE_CITA_CLAVE)) {
      l.error('ENLACE_CITA_CLAVE', mensajeSecretoDebil);
    } else if (ENLACE_CITA_CLAVE === JWT_SECRET) {
      l.error(
        'ENLACE_CITA_CLAVE',
        'debe ser distinta de JWT_SECRET (valor oculto).',
      );
    }
  }
  const JWT_EXPIRES_IN = l.texto('JWT_EXPIRES_IN', '1d');
  if (!DURACION_JWT.test(JWT_EXPIRES_IN)) {
    l.error(
      'JWT_EXPIRES_IN',
      `debe ser una duración como "1d", "12h" o "3600" (recibido "${JWT_EXPIRES_IN}").`,
    );
  }

  // CORS (US-03 paso 4).
  let FRONTEND_URL = 'http://localhost:5173';
  const frontendCrudo = produccion
    ? l.obligatoria('FRONTEND_URL', enProduccion)
    : l.texto('FRONTEND_URL', FRONTEND_URL);
  if (frontendCrudo !== '') {
    try {
      FRONTEND_URL = normalizarOrigen(frontendCrudo);
      if (FRONTEND_URL.includes('*')) {
        l.error('FRONTEND_URL', 'debe ser un origen exacto, sin comodín.');
      }
    } catch (e) {
      l.error('FRONTEND_URL', mensajeDe(e));
    }
  }
  const CORS_ORIGENES_EXTRA: string[] = [];
  for (const entrada of (l.valor('CORS_ORIGENES_EXTRA') ?? '').split(',')) {
    if (entrada.trim() === '') {
      continue;
    }
    try {
      CORS_ORIGENES_EXTRA.push(normalizarOrigen(entrada));
    } catch (e) {
      l.error('CORS_ORIGENES_EXTRA', mensajeDe(e));
    }
  }

  const PORT = l.entero('PORT', { defecto: 3000, min: 1, max: 65_535 });
  const APP_TZ = l.zonaHoraria('APP_TZ', 'America/Santiago');
  const SOLICITUD_VENTANA_HORAS = l.entero('SOLICITUD_VENTANA_HORAS', {
    defecto: 72,
    min: 1,
  });

  // Límite de tasa (Fase 3 §6). En los tests, apagado por defecto: las e2e
  // que lo prueban lo encienden explícitamente.
  const LIMITE_TASA_ACTIVO = l.booleano('LIMITE_TASA_ACTIVO', !test);

  // Observabilidad. En los tests, silencio por defecto.
  const LOG_NIVEL = l.enumerado(
    'LOG_NIVEL',
    NIVELES_LOG,
    test ? 'silent' : 'info',
  );
  const LOG_FORMATO = l.enumerado(
    'LOG_FORMATO',
    FORMATOS_LOG,
    NODE_ENV === 'development' ? 'pretty' : 'json',
  );
  const BETTERSTACK_SOURCE_TOKEN = l.valor('BETTERSTACK_SOURCE_TOKEN');
  const BETTERSTACK_INGESTING_HOST = l.valor('BETTERSTACK_INGESTING_HOST');
  if (
    BETTERSTACK_INGESTING_HOST !== undefined &&
    !DOMINIO.test(BETTERSTACK_INGESTING_HOST.replace(/^https:\/\//, ''))
  ) {
    l.error(
      'BETTERSTACK_INGESTING_HOST',
      `debe ser el host de ingesta de la fuente, p. ej. s1234567.eu-nbg-2.betterstackdata.com (recibido "${BETTERSTACK_INGESTING_HOST}").`,
    );
  }
  const BETTERSTACK_HEARTBEAT_SALIDA_URL = l.urlSecretaHttps(
    'BETTERSTACK_HEARTBEAT_SALIDA_URL',
  );
  const BETTERSTACK_HEARTBEAT_RECORDATORIOS_URL = l.urlSecretaHttps(
    'BETTERSTACK_HEARTBEAT_RECORDATORIOS_URL',
  );

  // Outbox y planificador (ADR-12 §3 y §5). En los tests, apagado por defecto.
  const PLANIFICADOR_ACTIVO = l.booleano('PLANIFICADOR_ACTIVO', !test);
  // Job G1 (US-07.01): apagado por defecto en todos los entornos, también en
  // producción. Si falta o está vacía, `false` y la app arranca; un valor
  // inválido detiene el arranque, como cualquier booleano del entorno.
  const CIERRE_GHOSTING_ACTIVO = l.booleano('CIERRE_GHOSTING_ACTIVO', false);
  // Riesgo de la cita (US-07.02, ADR-14 E11): PRENDIDO por defecto en todos
  // los entornos (también producción y test); solo un `false` explícito lo
  // apaga. Opcional (regla de las variables nuevas); mal escrita, detiene el
  // arranque.
  const RIESGO_CITA_ACTIVO = l.booleano('RIESGO_CITA_ACTIVO', true);
  const EVENTOS_SALIDA_INTERVALO_SEG = l.entero(
    'EVENTOS_SALIDA_INTERVALO_SEG',
    {
      defecto: 5,
      min: 1,
    },
  );
  const EVENTOS_SALIDA_LOTE = l.entero('EVENTOS_SALIDA_LOTE', {
    defecto: 50,
    min: 1,
  });
  const EVENTOS_SALIDA_MAX_INTENTOS = l.entero('EVENTOS_SALIDA_MAX_INTENTOS', {
    defecto: 10,
    min: 1,
  });
  const EVENTOS_SALIDA_RETENCION_DIAS = l.entero(
    'EVENTOS_SALIDA_RETENCION_DIAS',
    { defecto: 14, min: 1 },
  );

  // Mensajería (ADR-13 §13 y §18). En producción es OBLIGATORIA y sin
  // default: nunca debe quedar en `registro` (que no envía nada) por omisión.
  // `registro` sigue permitido si se elige explícitamente (p. ej. staging).
  if (produccion && l.valor('MENSAJERIA_ADAPTADOR') === undefined) {
    l.error(
      'MENSAJERIA_ADAPTADOR',
      `${enProduccion} (${ADAPTADORES_MENSAJERIA.join(' o ')}; registro no envía correos).`,
    );
  }
  const MENSAJERIA_ADAPTADOR = l.enumerado(
    'MENSAJERIA_ADAPTADOR',
    ADAPTADORES_MENSAJERIA,
    'registro',
  );
  const resend = MENSAJERIA_ADAPTADOR === 'resend';
  const conResend = 'es obligatoria con MENSAJERIA_ADAPTADOR=resend';
  const RESEND_API_KEY = resend
    ? l.obligatoria('RESEND_API_KEY', conResend)
    : l.valor('RESEND_API_KEY');
  const RESEND_WEBHOOK_SECRET = resend
    ? l.obligatoria('RESEND_WEBHOOK_SECRET', conResend)
    : l.valor('RESEND_WEBHOOK_SECRET');
  if (
    resend &&
    RESEND_WEBHOOK_SECRET &&
    !RESEND_WEBHOOK_SECRET.startsWith('whsec_')
  ) {
    l.error(
      'RESEND_WEBHOOK_SECRET',
      'debe ser el secreto de firma del webhook, que empieza con "whsec_" (valor oculto).',
    );
  }
  const CORREO_DOMINIO = l.valor('CORREO_DOMINIO');
  if (CORREO_DOMINIO !== undefined && !DOMINIO.test(CORREO_DOMINIO)) {
    l.error(
      'CORREO_DOMINIO',
      `debe ser un dominio, p. ej. notificaciones.citia.cl (recibido "${CORREO_DOMINIO}").`,
    );
  }
  // ADR-13 §13: "citiahealth <recordatorios@${CORREO_DOMINIO}>" (el nombre
  // visible era "Citia" hasta el 2026-10-18); sin dominio, el remitente de
  // pruebas de Resend (§18).
  const CORREO_REMITENTE = l.texto(
    'CORREO_REMITENTE',
    CORREO_DOMINIO && DOMINIO.test(CORREO_DOMINIO)
      ? `citiahealth <recordatorios@${CORREO_DOMINIO}>`
      : 'citiahealth <onboarding@resend.dev>',
  );
  if (!REMITENTE.test(CORREO_REMITENTE)) {
    l.error(
      'CORREO_REMITENTE',
      `debe ser "Nombre <correo@dominio>" o un correo (recibido "${CORREO_REMITENTE}").`,
    );
  }
  const RESEND_CUOTA_DIARIA = l.entero('RESEND_CUOTA_DIARIA', {
    defecto: 100,
    min: 1,
  });
  const RESEND_CUOTA_MENSUAL = l.entero('RESEND_CUOTA_MENSUAL', {
    defecto: 3000,
    min: 1,
  });
  if (RESEND_CUOTA_MENSUAL < RESEND_CUOTA_DIARIA) {
    l.error(
      'RESEND_CUOTA_MENSUAL',
      `no puede ser menor que RESEND_CUOTA_DIARIA (${RESEND_CUOTA_MENSUAL} < ${RESEND_CUOTA_DIARIA}).`,
    );
  }
  const CUOTA_UMBRAL_AVISO = l.decimal('CUOTA_UMBRAL_AVISO', {
    defecto: 0.8,
    mayorQue: 0,
    max: 1,
  });

  // Soporte (US-10, ADR-15 §7). OPCIONAL a propósito, también en producción:
  // sin ella la app arranca y los mensajes esperan en `pendiente`. Si viene,
  // debe ser una dirección simple; mal escrita, detiene el arranque.
  const SOPORTE_CORREO_DESTINO = l.valor('SOPORTE_CORREO_DESTINO');
  if (
    SOPORTE_CORREO_DESTINO !== undefined &&
    !CORREO_SIMPLE.test(SOPORTE_CORREO_DESTINO)
  ) {
    l.error(
      'SOPORTE_CORREO_DESTINO',
      `debe ser una sola dirección de correo, sin nombre ni <>, p. ej. soporte@citiahealth.cl (recibido "${SOPORTE_CORREO_DESTINO}").`,
    );
  }

  // Web push (US-05, ADR-19 §4). OPCIONALES a propósito, también en
  // producción. Mal escritas, o una sola, detienen el arranque.
  const { VAPID_CLAVE_PUBLICA, VAPID_CLAVE_PRIVADA } = leerClavesVapid(l);
  const VAPID_CONTACTO = l.texto(
    'VAPID_CONTACTO',
    FRONTEND_URL.startsWith('https://')
      ? FRONTEND_URL
      : VAPID_CONTACTO_POR_DEFECTO,
  );
  if (!esContactoVapid(VAPID_CONTACTO)) {
    l.error(
      'VAPID_CONTACTO',
      `debe ser mailto:correo@dominio o una URL https (recibido "${VAPID_CONTACTO}").`,
    );
  }

  // Recordatorios (ADR-13 §3, §5, §7, §11, §15, §16).
  const RECORDATORIO_ANTELACIONES_MIN = l.listaAntelaciones(
    'RECORDATORIO_ANTELACIONES_MIN',
    [1440, 120],
  );
  const RECORDATORIO_SILENCIO_DESDE = l.hora(
    'RECORDATORIO_SILENCIO_DESDE',
    '21:00',
  );
  const RECORDATORIO_SILENCIO_HASTA = l.hora(
    'RECORDATORIO_SILENCIO_HASTA',
    '08:00',
  );
  if (RECORDATORIO_SILENCIO_DESDE === RECORDATORIO_SILENCIO_HASTA) {
    l.error(
      'RECORDATORIO_SILENCIO_HASTA',
      'no puede ser igual a RECORDATORIO_SILENCIO_DESDE.',
    );
  }
  const RECORDATORIO_MARGEN_MINIMO_MIN = l.entero(
    'RECORDATORIO_MARGEN_MINIMO_MIN',
    {
      defecto: 30,
      min: 0,
    },
  );
  const RECORDATORIO_ANTELACION_MINIMA_TARDIA_MIN = l.entero(
    'RECORDATORIO_ANTELACION_MINIMA_TARDIA_MIN',
    { defecto: 60, min: 0 },
  );
  const RECORDATORIO_MAX_INTENTOS = l.entero('RECORDATORIO_MAX_INTENTOS', {
    defecto: 5,
    min: 1,
  });
  const RECORDATORIO_LOTE = l.entero('RECORDATORIO_LOTE', {
    defecto: 20,
    min: 1,
  });
  const RECORDATORIO_INTERVALO_SEG = l.entero('RECORDATORIO_INTERVALO_SEG', {
    defecto: 60,
    min: 1,
  });
  const RECORDATORIO_MAX_DIARIO_POR_TENANT = l.entero(
    'RECORDATORIO_MAX_DIARIO_POR_TENANT',
    { defecto: 40, min: 1 },
  );
  const RECORDATORIO_EXIGIR_CONSENTIMIENTO = l.booleano(
    'RECORDATORIO_EXIGIR_CONSENTIMIENTO',
    false,
  );
  const RECORDATORIO_UMBRAL_TASA_FALLO = l.decimal(
    'RECORDATORIO_UMBRAL_TASA_FALLO',
    {
      defecto: 0.05,
      mayorQue: 0,
      max: 1,
    },
  );
  const RECORDATORIO_UMBRAL_MUESTRA_MIN = l.entero(
    'RECORDATORIO_UMBRAL_MUESTRA_MIN',
    { defecto: 20, min: 1 },
  );

  if (l.errores.length > 0) {
    throw new EntornoInvalidoError(l.errores);
  }

  const entorno: Entorno = {
    NODE_ENV,
    PORT,
    DB_HOST,
    DB_PORT,
    DB_USER,
    DB_PASS,
    DB_NAME,
    JWT_SECRET,
    JWT_EXPIRES_IN,
    ENLACE_CITA_CLAVE,
    FRONTEND_URL,
    CORS_ORIGENES_EXTRA,
    APP_TZ,
    SOLICITUD_VENTANA_HORAS,
    LIMITE_TASA_ACTIVO,
    LOG_NIVEL,
    LOG_FORMATO,
    BETTERSTACK_SOURCE_TOKEN,
    BETTERSTACK_INGESTING_HOST,
    BETTERSTACK_HEARTBEAT_SALIDA_URL,
    BETTERSTACK_HEARTBEAT_RECORDATORIOS_URL,
    PLANIFICADOR_ACTIVO,
    CIERRE_GHOSTING_ACTIVO,
    RIESGO_CITA_ACTIVO,
    EVENTOS_SALIDA_INTERVALO_SEG,
    EVENTOS_SALIDA_LOTE,
    EVENTOS_SALIDA_MAX_INTENTOS,
    EVENTOS_SALIDA_RETENCION_DIAS,
    MENSAJERIA_ADAPTADOR,
    RESEND_API_KEY,
    RESEND_WEBHOOK_SECRET,
    CORREO_DOMINIO,
    CORREO_REMITENTE,
    RESEND_CUOTA_DIARIA,
    RESEND_CUOTA_MENSUAL,
    CUOTA_UMBRAL_AVISO,
    SOPORTE_CORREO_DESTINO,
    VAPID_CLAVE_PUBLICA,
    VAPID_CLAVE_PRIVADA,
    VAPID_CONTACTO,
    RECORDATORIO_ANTELACIONES_MIN,
    RECORDATORIO_SILENCIO_DESDE,
    RECORDATORIO_SILENCIO_HASTA,
    RECORDATORIO_MARGEN_MINIMO_MIN,
    RECORDATORIO_ANTELACION_MINIMA_TARDIA_MIN,
    RECORDATORIO_MAX_INTENTOS,
    RECORDATORIO_LOTE,
    RECORDATORIO_INTERVALO_SEG,
    RECORDATORIO_MAX_DIARIO_POR_TENANT,
    RECORDATORIO_EXIGIR_CONSENTIMIENTO,
    RECORDATORIO_UMBRAL_TASA_FALLO,
    RECORDATORIO_UMBRAL_MUESTRA_MIN,
  };

  return { ...crudo, ...entorno };
}

/** Los bytes de un texto base64url sin relleno, o `null` si no lo es. */
function bytesBase64Url(texto: string): Buffer | null {
  return /^[A-Za-z0-9_-]+$/.test(texto)
    ? Buffer.from(texto, 'base64url')
    : null;
}

/**
 * El par VAPID: las dos o ninguna, con formato válido y que sean un par. Los
 * errores no muestran NINGÚN valor: alguien pudo cargarlas al revés.
 */
function leerClavesVapid(
  l: LectorEntorno,
): Pick<Entorno, 'VAPID_CLAVE_PUBLICA' | 'VAPID_CLAVE_PRIVADA'> {
  const publica = l.valor('VAPID_CLAVE_PUBLICA');
  const privada = l.valor('VAPID_CLAVE_PRIVADA');
  if (publica === undefined && privada === undefined) {
    return {};
  }
  if (publica === undefined || privada === undefined) {
    const [falta, esta] =
      publica === undefined
        ? ['VAPID_CLAVE_PUBLICA', 'VAPID_CLAVE_PRIVADA']
        : ['VAPID_CLAVE_PRIVADA', 'VAPID_CLAVE_PUBLICA'];
    l.error(
      falta,
      `falta, y ${esta} está cargada: van las dos o ninguna (sin ninguna, el push queda apagado).`,
    );
    return {};
  }

  const bytesPublica = bytesBase64Url(publica);
  const publicaValida = bytesPublica?.length === 65 && bytesPublica[0] === 0x04;
  if (!publicaValida) {
    l.error(
      'VAPID_CLAVE_PUBLICA',
      'debe ser una clave pública VAPID: 65 bytes en base64url sin relleno (valor oculto).',
    );
  }
  const bytesPrivada = bytesBase64Url(privada);
  if (bytesPrivada?.length !== 32) {
    l.error(
      'VAPID_CLAVE_PRIVADA',
      'debe ser una clave privada VAPID: 32 bytes en base64url sin relleno (valor oculto).',
    );
    return {};
  }
  if (publicaValida && !esParVapid(bytesPublica, bytesPrivada)) {
    l.error(
      'VAPID_CLAVE_PRIVADA',
      'no corresponde a VAPID_CLAVE_PUBLICA: genera las dos juntas (valor oculto).',
    );
  }
  return { VAPID_CLAVE_PUBLICA: publica, VAPID_CLAVE_PRIVADA: privada };
}

function esParVapid(publica: Buffer, privada: Buffer): boolean {
  try {
    const curva = createECDH('prime256v1');
    curva.setPrivateKey(privada);
    return curva.getPublicKey().equals(publica);
  } catch {
    // 32 bytes que no son una clave de la curva (p. ej. todo ceros).
    return false;
  }
}

function esContactoVapid(contacto: string): boolean {
  if (contacto.startsWith('mailto:')) {
    return CORREO_SIMPLE.test(contacto.slice('mailto:'.length));
  }
  try {
    return new URL(contacto).protocol === 'https:';
  } catch {
    return false;
  }
}

function mensajeDe(e: unknown): string {
  if (e instanceof OrigenCorsInvalidoError) {
    return `${e.message}.`;
  }
  return e instanceof Error ? e.message : String(e);
}
