import { TransactionRunner } from '../../../shared/application/transaction-runner';
import { CandadoTarea } from '../domain/candado-tarea';
import {
  EvaluacionesRiesgoRepository,
  FotoRiesgo,
} from '../domain/evaluaciones-riesgo.repository';
import { evaluarRiesgo, REGLAS_RIESGO } from '../domain/evaluar-riesgo';
import { LectorSenales } from '../domain/lector-senales';
import {
  PARAMETROS_RIESGO,
  ParametrosRiesgo,
} from '../domain/parametros-riesgo';
import { ReglaRiesgo } from '../domain/regla-riesgo';
import {
  CambioNivelRiesgo,
  ObservadorCambioRiesgo,
} from './observador-cambio-riesgo';

/**
 * Clave del candado de transacción entre réplicas (ADR-14 E5, plan R7):
 * `pg_try_advisory_xact_lock(hashtext('riesgo.evaluacion'))`. Es también el
 * nombre de la tarea del planificador.
 */
export const CLAVE_CANDADO_RIESGO = 'riesgo.evaluacion';

export interface OpcionesRegistrarEvaluaciones {
  /** Citas como mucho por tick (entero ≥ 1; la tarea usa 2000). */
  limite: number;
}

export type ResultadoRegistrarEvaluaciones =
  /** Otra réplica tenía el candado: no se leyó ni se escribió nada. */
  | { ejecutada: false }
  | {
      ejecutada: true;
      /** Citas vigentes y futuras evaluadas en la ventana. */
      evaluadas: number;
      /** Fotos insertadas (citas sin foto o con el nivel cambiado). */
      fotos: number;
      /** `true` si el lector llegó al `limite`: quedaron citas sin mirar. */
      truncado: boolean;
    };

export interface DependenciasOpcionalesRegistro {
  reloj?: () => Date;
  /** Acciones (US-07.03). Hoy, ninguna. */
  observadores?: readonly ObservadorCambioRiesgo[];
  parametros?: ParametrosRiesgo;
  reglas?: readonly ReglaRiesgo[];
}

/**
 * Un tick de la tarea `riesgo.evaluacion` (US-07.02, ADR-14 E5, plan R7): la
 * **foto** del riesgo, solo cuando cambia el nivel.
 *
 * En UNA transacción:
 *  1. toma el candado `riesgo.evaluacion`; si otra réplica lo tiene,
 *     `{ ejecutada: false }` sin leer ni escribir;
 *  2. lee las citas vigentes de TODOS los tenants con
 *     `ahora < inicio ≤ ahora + ventanaBarridoMs` (7 días), hasta `limite`;
 *  3. las evalúa con la MISMA función que la ruta (`evaluarRiesgo`);
 *  4. inserta una foto por cada cita sin foto o con el nivel distinto del de
 *     su última foto (`version` de los parámetros, `evaluadaEn = ahora`);
 *  5. avisa a los observadores (hoy ninguno) en la misma transacción.
 *
 * **No publica nada en el outbox** (plan R4). No registra en el log: devuelve
 * conteos y el planificador los registra. Un error sube a quien llama (la
 * transacción se revierte entera; el próximo tick reintenta).
 *
 * Clase plana (ADR-02): la arma `RiesgoModule` con una fábrica.
 */
export class RegistrarEvaluacionesService {
  private readonly reloj: () => Date;
  private readonly observadores: readonly ObservadorCambioRiesgo[];
  private readonly parametros: ParametrosRiesgo;
  private readonly reglas: readonly ReglaRiesgo[];

  constructor(
    private readonly transacciones: TransactionRunner,
    private readonly candado: CandadoTarea,
    private readonly lector: LectorSenales,
    private readonly evaluaciones: EvaluacionesRiesgoRepository,
    opciones: DependenciasOpcionalesRegistro = {},
  ) {
    this.reloj = opciones.reloj ?? (() => new Date());
    this.observadores = opciones.observadores ?? [];
    this.parametros = opciones.parametros ?? PARAMETROS_RIESGO;
    this.reglas = opciones.reglas ?? REGLAS_RIESGO;
  }

  async ejecutar({
    limite,
  }: OpcionesRegistrarEvaluaciones): Promise<ResultadoRegistrarEvaluaciones> {
    if (!Number.isInteger(limite) || limite <= 0) {
      throw new RangeError(
        `RegistrarEvaluacionesService.ejecutar: limite debe ser un entero > 0 (recibido ${limite})`,
      );
    }

    return this.transacciones.run(async (tx) => {
      if (!(await this.candado.tomar(CLAVE_CANDADO_RIESGO, tx))) {
        return { ejecutada: false };
      }

      const ahora = this.reloj();
      const hasta = new Date(
        ahora.getTime() + this.parametros.ventanaBarridoMs,
      );
      const senales = await this.lector.proximas(ahora, hasta, limite, tx);

      const evaluadas = senales.flatMap((s) => {
        const evaluacion = evaluarRiesgo(
          s,
          ahora,
          this.parametros,
          this.reglas,
        );
        return evaluacion === null ? [] : [{ senales: s, evaluacion }];
      });

      const anteriores = await this.evaluaciones.ultimosNiveles(
        evaluadas.map((e) => e.senales.citaId),
        tx,
      );
      const cambios: CambioNivelRiesgo[] = evaluadas
        .filter((e) => anteriores.get(e.senales.citaId) !== e.evaluacion.nivel)
        .map((e): CambioNivelRiesgo => {
          const foto: FotoRiesgo = {
            tenantId: e.senales.tenantId,
            citaId: e.senales.citaId,
            nivel: e.evaluacion.nivel,
            puntos: e.evaluacion.puntos,
            motivos: e.evaluacion.motivos,
            versionParametros: this.parametros.version,
            evaluadaEn: ahora,
          };
          return {
            foto,
            nivelAnterior: anteriores.get(e.senales.citaId) ?? null,
          };
        });

      if (cambios.length > 0) {
        await this.evaluaciones.insertar(
          cambios.map((c) => c.foto),
          tx,
        );
        // Punto de extensión (ADR-14 E6). US-07.03: aquí, en el mismo tx,
        // se publicaría `RiesgoCitaCambiado` (solo ids). Hoy, sin observadores.
        for (const observador of this.observadores) {
          await observador.alCambiarNivel(cambios, tx);
        }
      }

      return {
        ejecutada: true,
        evaluadas: evaluadas.length,
        fotos: cambios.length,
        truncado: senales.length === limite,
      };
    });
  }
}
