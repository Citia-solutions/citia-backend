import { Injectable } from '@nestjs/common';

import { TransactionContext } from '../../../../shared/application/transaction-runner';
import {
  EvaluacionesRiesgoRepository,
  FotoRiesgo,
} from '../../domain/evaluaciones-riesgo.repository';
import {
  esMotivoRiesgo,
  esNivelRiesgo,
  NivelRiesgo,
} from '../../domain/regla-riesgo';
import {
  esFechaValida,
  esUuid,
  exigirTransaccion,
  filasDe,
} from './soporte-sql';

/** Columnas que escribe `insertar`, en el orden de los parámetros. */
const COLUMNAS_INSERCION = [
  'tenant_id',
  'cita_id',
  'nivel',
  'puntos',
  'motivos',
  'version_parametros',
  'evaluada_en',
] as const;

/**
 * Filas por `INSERT`. Postgres admite hasta 65 535 parámetros por sentencia
 * (7 por fila): con 5000 filas quedan 35 000. El tope de la tarea es 2000
 * citas por tick, así que un tick es siempre un solo `INSERT`.
 */
export const FILAS_POR_INSERT = 5000;

/** Rango del CHECK `CHK_evaluaciones_riesgo_puntos`. */
const PUNTOS_MINIMOS = -20;
const PUNTOS_MAXIMOS = 20;

/** Largo de `version_parametros` (VARCHAR(20)). */
const LARGO_MAXIMO_VERSION = 20;

interface FilaUltimoNivel {
  citaId: string;
  nivel: string;
}

/**
 * Adaptador de `evaluaciones_riesgo` (US-07.02, ADR-14 E5), con SQL explícito.
 * **Solo inserción**: no hay métodos de `UPDATE` ni `DELETE`.
 *
 * No inyecta nada: los dos métodos exigen la transacción del tick (la que
 * tiene el candado), y resuelven el `EntityManager` desde el `tx` opaco
 * (ADR-06 §4).
 */
@Injectable()
export class TypeOrmEvaluacionesRiesgoRepository extends EvaluacionesRiesgoRepository {
  // BARRIDO GLOBAL (ADR-12 §6): los ids vienen del barrido de todos los tenants.
  async ultimosNiveles(
    citaIds: readonly string[],
    tx: TransactionContext,
  ): Promise<Map<string, NivelRiesgo>> {
    const manager = exigirTransaccion(
      tx,
      'EvaluacionesRiesgoRepository',
      'ultimosNiveles',
    );
    const ids = [...new Set(citaIds.filter(esUuid))];
    const niveles = new Map<string, NivelRiesgo>();
    if (ids.length === 0) return niveles;

    // DISTINCT ON se queda con la primera fila de cada cita según el ORDER BY:
    // la de `evaluada_en` más reciente (idx_evaluaciones_riesgo_cita).
    const filas = filasDe<FilaUltimoNivel>(
      await manager.query(
        `SELECT DISTINCT ON (e."cita_id")
                e."cita_id"::text AS "citaId",
                e."nivel"         AS "nivel"
           FROM "evaluaciones_riesgo" AS e
          WHERE e."cita_id" = ANY($1::uuid[])
          ORDER BY e."cita_id", e."evaluada_en" DESC`,
        [ids],
      ),
    );
    for (const fila of filas) {
      // El CHECK de la tabla garantiza el vocabulario; un valor ajeno se
      // ignora (la cita se trata como sin foto y se vuelve a fotografiar).
      if (esNivelRiesgo(fila.nivel)) niveles.set(fila.citaId, fila.nivel);
    }
    return niveles;
  }

  async insertar(
    fotos: readonly FotoRiesgo[],
    tx: TransactionContext,
  ): Promise<void> {
    const manager = exigirTransaccion(
      tx,
      'EvaluacionesRiesgoRepository',
      'insertar',
    );
    if (fotos.length === 0) return;
    // Todo se valida ANTES de escribir: un lote no queda a medias por una
    // foto mala, y la transacción del tick no se aborta por un error de la base.
    fotos.forEach(validarFoto);

    for (let i = 0; i < fotos.length; i += FILAS_POR_INSERT) {
      const lote = fotos.slice(i, i + FILAS_POR_INSERT);
      const parametros: unknown[] = [];
      const filas = lote.map((foto) => {
        const base = parametros.length;
        parametros.push(
          foto.tenantId,
          foto.citaId,
          foto.nivel,
          foto.puntos,
          [...foto.motivos],
          foto.versionParametros,
          foto.evaluadaEn,
        );
        const marcas = COLUMNAS_INSERCION.map((columna, j) =>
          columna === 'motivos'
            ? `$${base + j + 1}::text[]`
            : `$${base + j + 1}`,
        );
        return `(${marcas.join(', ')})`;
      });
      await manager.query(
        `INSERT INTO "evaluaciones_riesgo"
           (${COLUMNAS_INSERCION.map((c) => `"${c}"`).join(', ')})
         VALUES ${filas.join(',\n                ')}`,
        parametros,
      );
    }
  }
}

/** Lanza `RangeError` si la foto no cabe en la tabla o trae vocabulario ajeno. */
function validarFoto(foto: FotoRiesgo, indice: number): void {
  const error = (detalle: string): RangeError =>
    new RangeError(
      `EvaluacionesRiesgoRepository.insertar: foto ${indice} inválida (${detalle})`,
    );
  if (!esUuid(foto.tenantId)) throw error('tenantId no es UUID');
  if (!esUuid(foto.citaId)) throw error('citaId no es UUID');
  if (!esNivelRiesgo(foto.nivel)) throw error(`nivel "${String(foto.nivel)}"`);
  if (
    !Number.isInteger(foto.puntos) ||
    foto.puntos < PUNTOS_MINIMOS ||
    foto.puntos > PUNTOS_MAXIMOS
  ) {
    throw error(`puntos ${String(foto.puntos)}`);
  }
  const ajeno = foto.motivos.find((m) => !esMotivoRiesgo(m));
  if (ajeno !== undefined) throw error(`motivo "${String(ajeno)}"`);
  if (
    typeof foto.versionParametros !== 'string' ||
    foto.versionParametros.trim() === '' ||
    foto.versionParametros.length > LARGO_MAXIMO_VERSION
  ) {
    throw error('versionParametros vacía o de más de 20 caracteres');
  }
  if (!esFechaValida(foto.evaluadaEn)) throw error('evaluadaEn inválida');
}
