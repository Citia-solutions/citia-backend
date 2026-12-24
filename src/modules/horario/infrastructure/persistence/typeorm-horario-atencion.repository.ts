import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource, EntityManager } from 'typeorm';

import { TransactionContext } from '../../../../shared/application/transaction-runner';
import {
  HorarioAtencion,
  SemanaHabitual,
  TramosDia,
} from '../../domain/horario-atencion';
import {
  HorarioAtencionRepository,
  HorarioDeFecha,
  RangoFechas,
} from '../../domain/horario-atencion.repository';
import { exigirTransaccion, filasDe } from './soporte-sql';

const PUERTO = 'HorarioAtencionRepository';

/**
 * El habitual (`fecha` nula) y las fechas del rango en UNA sentencia: las dos
 * tablas se leen de la misma foto, aunque otro guardado confirme entremedio.
 * `$2` nulo = toda la organización. `fecha` sale con `to_char`: `node-postgres`
 * convierte un DATE en `Date` a medianoche local, y ahí se puede correr un día.
 */
const SELECT_HORARIOS = `
SELECT h."usuario_id"::text AS "usuarioId",
       NULL::text           AS "fecha",
       h."semana"           AS "valor"
  FROM "horarios_atencion" AS h
 WHERE h."tenant_id" = $1
   AND ($2::uuid IS NULL OR h."usuario_id" = $2::uuid)
 UNION ALL
SELECT f."usuario_id"::text,
       to_char(f."fecha", 'YYYY-MM-DD'),
       f."tramos"
  FROM "horarios_atencion_fechas" AS f
 WHERE f."tenant_id" = $1
   AND ($2::uuid IS NULL OR f."usuario_id" = $2::uuid)
   AND f."fecha" >= $3::date
   AND ($4::date IS NULL OR f."fecha" <= $4::date)
 ORDER BY "usuarioId", "fecha"`;

type FilaHorario =
  | { usuarioId: string; fecha: null; valor: SemanaHabitual }
  | { usuarioId: string; fecha: string; valor: TramosDia };

const FORMATO_FECHA = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Adaptador de `horarios_atencion` y `horarios_atencion_fechas` (ADR-18), con
 * SQL explícito. Guarda lo que recibe: las reglas las aplica antes el dominio.
 */
@Injectable()
export class TypeOrmHorarioAtencionRepository extends HorarioAtencionRepository {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {
    super();
  }

  async obtener(
    tenantId: string,
    usuarioId: string,
    rango: RangoFechas,
    tx?: TransactionContext,
  ): Promise<HorarioAtencion> {
    const [horario] = await this.leer(tenantId, usuarioId, rango, tx);
    return horario ?? new HorarioAtencion(null);
  }

  async obtenerDeOrganizacion(
    tenantId: string,
    rango: RangoFechas,
    tx?: TransactionContext,
  ): Promise<HorarioAtencion[]> {
    return this.leer(tenantId, null, rango, tx);
  }

  async guardarHabitual(
    tenantId: string,
    usuarioId: string,
    semana: SemanaHabitual,
    tx: TransactionContext,
  ): Promise<void> {
    // JSON.stringify a mano: `pg` escribiría un arreglo como arreglo de
    // Postgres, no como JSON. `creado_en` se conserva.
    await exigirTransaccion(tx, PUERTO, 'guardarHabitual').query(
      `INSERT INTO "horarios_atencion" ("tenant_id", "usuario_id", "semana")
       VALUES ($1, $2, $3::jsonb)
       ON CONFLICT ("tenant_id", "usuario_id") DO UPDATE
          SET "semana"         = EXCLUDED."semana",
              "actualizado_en" = now()`,
      [tenantId, usuarioId, JSON.stringify(semana)],
    );
  }

  async reemplazarFechas(
    tenantId: string,
    usuarioId: string,
    rango: { desde: string; hasta: string },
    dias: readonly HorarioDeFecha[],
    tx: TransactionContext,
  ): Promise<void> {
    const manager = exigirTransaccion(tx, PUERTO, 'reemplazarFechas');
    validarDias(rango, dias);

    // Un guardado a la vez por profesional, hasta el fin de `tx`. Sin esto, dos
    // guardados simultáneos de la misma semana no ven las filas del otro y
    // quedaría una mezcla de los dos (o un interbloqueo).
    await manager.query('SELECT pg_advisory_xact_lock(hashtext($1))', [
      `horario.fechas:${tenantId}:${usuarioId}`,
    ]);
    await manager.query(
      `DELETE FROM "horarios_atencion_fechas"
        WHERE "tenant_id"  = $1
          AND "usuario_id" = $2
          AND "fecha" BETWEEN $3::date AND $4::date
          AND NOT ("fecha" = ANY($5::date[]))`,
      [tenantId, usuarioId, rango.desde, rango.hasta, dias.map((d) => d.fecha)],
    );
    if (dias.length === 0) return;
    await manager.query(
      `INSERT INTO "horarios_atencion_fechas"
              ("tenant_id", "usuario_id", "fecha", "tramos")
       SELECT $1::uuid, $2::uuid, d."fecha", d."tramos"
         FROM jsonb_to_recordset($3::jsonb) AS d("fecha" date, "tramos" jsonb)
       ON CONFLICT ("tenant_id", "usuario_id", "fecha") DO UPDATE
          SET "tramos"         = EXCLUDED."tramos",
              "actualizado_en" = now()`,
      [
        tenantId,
        usuarioId,
        JSON.stringify(dias.map(({ fecha, tramos }) => ({ fecha, tramos }))),
      ],
    );
  }

  /** Un `HorarioAtencion` por profesional con filas. `usuarioId` nulo = todos. */
  private async leer(
    tenantId: string,
    usuarioId: string | null,
    rango: RangoFechas,
    tx?: TransactionContext,
  ): Promise<HorarioAtencion[]> {
    const filas = filasDe<FilaHorario>(
      await this.manager(tx).query(SELECT_HORARIOS, [
        tenantId,
        usuarioId,
        rango.desde,
        rango.hasta,
      ]),
    );
    const porUsuario = new Map<
      string,
      { habitual: SemanaHabitual | null; porFecha: Map<string, TramosDia> }
    >();
    for (const fila of filas) {
      const datos = porUsuario.get(fila.usuarioId) ?? {
        habitual: null,
        porFecha: new Map<string, TramosDia>(),
      };
      porUsuario.set(fila.usuarioId, datos);
      if (fila.fecha === null) datos.habitual = fila.valor;
      else datos.porFecha.set(fila.fecha, fila.valor);
    }
    return [...porUsuario.values()].map(
      (d) => new HorarioAtencion(d.habitual, d.porFecha),
    );
  }

  /** Lectura sin bloqueo: sin `tx`, la conexión de siempre. */
  private manager(tx?: TransactionContext): EntityManager {
    return tx ? (tx as EntityManager) : this.dataSource.manager;
  }
}

/**
 * Antes de escribir: fechas `YYYY-MM-DD` (se comparan como texto), dentro del
 * rango y sin repetir. Una fecha de afuera pisaría otra semana, y una repetida
 * haría fallar el upsert.
 */
function validarDias(
  rango: { desde: string; hasta: string },
  dias: readonly HorarioDeFecha[],
): void {
  const error = (detalle: string): RangeError =>
    new RangeError(`${PUERTO}.reemplazarFechas: ${detalle}`);
  const fechas = dias.map((d) => d.fecha);
  const mala = [rango.desde, rango.hasta, ...fechas].find(
    (f) => !FORMATO_FECHA.test(f),
  );
  if (mala !== undefined) throw error(`fecha inválida "${mala}"`);
  if (rango.desde > rango.hasta) throw error('rango invertido');
  const fuera = fechas.find((f) => f < rango.desde || f > rango.hasta);
  if (fuera !== undefined) throw error(`${fuera} está fuera del rango`);
  if (new Set(fechas).size !== fechas.length) throw error('fechas repetidas');
}
