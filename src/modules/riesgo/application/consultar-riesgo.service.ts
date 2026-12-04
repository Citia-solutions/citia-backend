import { evaluarRiesgo, REGLAS_RIESGO } from '../domain/evaluar-riesgo';
import { LectorSenales } from '../domain/lector-senales';
import {
  DIA_MS,
  PARAMETROS_RIESGO,
  ParametrosRiesgo,
} from '../domain/parametros-riesgo';
import { MotivoRiesgo, NivelRiesgo, ReglaRiesgo } from '../domain/regla-riesgo';
import { sugerir, SugerenciaRiesgo } from '../domain/sugerencia';
import { RangoRiesgoInvalidoError } from './rango-riesgo-invalido.error';

/** Tope de `hasta − desde` (plan US-07.02 R5): 8 × 24 h, medido en ms. */
export const RANGO_MAXIMO_RIESGO_MS = 8 * DIA_MS;

/** El profesional del TOKEN (nunca de la petición). */
export interface ProfesionalRiesgo {
  tenantId: string;
  usuarioId: string;
}

/** El riesgo de una cita, sin puntos y sin datos de la persona (R5). */
export interface RiesgoCita {
  citaId: string;
  inicio: Date;
  nivel: NivelRiesgo;
  motivos: MotivoRiesgo[];
  sugerencia: SugerenciaRiesgo | null;
}

export interface ResultadoRiesgoCitas {
  /** `false` con `RIESGO_CITA_ACTIVO=false`: entonces `citas` va vacío. */
  activo: boolean;
  /** El "ahora" del cálculo. */
  evaluadoEn: Date;
  /** Alto → medio → bajo; dentro de cada nivel, por `inicio` (y `citaId`). */
  citas: RiesgoCita[];
}

export interface OpcionesConsultarRiesgo {
  reloj?: () => Date;
  parametros?: ParametrosRiesgo;
  reglas?: readonly ReglaRiesgo[];
}

/** Orden de la respuesta: alto primero. */
const ORDEN_NIVEL: Readonly<Record<NivelRiesgo, number>> = {
  alto: 0,
  medio: 1,
  bajo: 2,
};

/**
 * `GET /api/riesgo/citas?desde&hasta` (US-07.02): las citas en riesgo del
 * profesional del token. Calcula **al leer** (ADR-14 E5) con la misma función
 * pura que la foto; no guarda nada.
 *
 * - Apagado (`activo = false`, `RIESGO_CITA_ACTIVO=false`): `{ activo: false,
 *   citas: [] }` sin leer la base ni validar el rango (E11).
 * - Rango: `desde < hasta` y `hasta − desde ≤ 8 días`; si no,
 *   `RangoRiesgoInvalidoError` (400).
 * - Solo citas vigentes y futuras (el lector y el motor descartan las demás).
 *
 * Clase plana (ADR-02): la arma `RiesgoModule` con una fábrica.
 */
export class ConsultarRiesgoService {
  private readonly reloj: () => Date;
  private readonly parametros: ParametrosRiesgo;
  private readonly reglas: readonly ReglaRiesgo[];

  constructor(
    private readonly lector: LectorSenales,
    private readonly activo: boolean,
    opciones: OpcionesConsultarRiesgo = {},
  ) {
    this.reloj = opciones.reloj ?? (() => new Date());
    this.parametros = opciones.parametros ?? PARAMETROS_RIESGO;
    this.reglas = opciones.reglas ?? REGLAS_RIESGO;
  }

  async listar(
    profesional: ProfesionalRiesgo,
    desde: Date,
    hasta: Date,
  ): Promise<ResultadoRiesgoCitas> {
    const ahora = this.reloj();
    if (!this.activo) return { activo: false, evaluadoEn: ahora, citas: [] };
    validarRango(desde, hasta);

    const senales = await this.lector.delProfesional(
      profesional.tenantId,
      profesional.usuarioId,
      desde,
      hasta,
      ahora,
    );
    const citas = senales.flatMap((s): RiesgoCita[] => {
      const evaluacion = evaluarRiesgo(s, ahora, this.parametros, this.reglas);
      if (evaluacion === null) return [];
      return [
        {
          citaId: s.citaId,
          inicio: s.inicio,
          nivel: evaluacion.nivel,
          motivos: evaluacion.motivos,
          sugerencia: sugerir(evaluacion.nivel, evaluacion.motivos),
        },
      ];
    });
    citas.sort(
      (a, b) =>
        ORDEN_NIVEL[a.nivel] - ORDEN_NIVEL[b.nivel] ||
        a.inicio.getTime() - b.inicio.getTime() ||
        a.citaId.localeCompare(b.citaId),
    );
    return { activo: true, evaluadoEn: ahora, citas };
  }
}

function validarRango(desde: Date, hasta: Date): void {
  const d = desde.getTime();
  const h = hasta.getTime();
  if (Number.isNaN(d) || Number.isNaN(h)) {
    throw new RangoRiesgoInvalidoError(
      'Los parámetros "desde" y "hasta" deben ser instantes válidos',
    );
  }
  if (h <= d) {
    throw new RangoRiesgoInvalidoError(
      'El parámetro "hasta" debe ser posterior a "desde"',
    );
  }
  if (h - d > RANGO_MAXIMO_RIESGO_MS) {
    throw new RangoRiesgoInvalidoError(
      'El rango entre "desde" y "hasta" no puede superar los 8 días',
    );
  }
}
