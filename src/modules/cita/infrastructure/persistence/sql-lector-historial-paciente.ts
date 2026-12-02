import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource, EntityManager } from 'typeorm';

import { TransactionContext } from '../../../../shared/application/transaction-runner';
import { PedidoPor, TipoCambio } from '../../domain/cambio-cita.entity';
import { EstadoCita } from '../../domain/cita.entity';
import {
  CitaDePaciente,
  ContadoresHistorialPaciente,
  LectorHistorialPaciente,
  PaginacionHistorial,
  PaginaCitasDePaciente,
} from '../../domain/lector-historial-paciente';

/**
 * Adaptador SQL de la ficha del paciente (US-08, F2): contadores de los
 * últimos 12 meses e historial paginado de sus citas.
 *
 * - **Solo nombra `citas` y `cambios_cita`** (tablas propias de `cita`):
 *   ninguna tabla ajena, sin dependencia de esquema (ADR-17, entrega 2).
 * - **Tenant en toda consulta**, también en la bitácora (defensa en
 *   profundidad: `cambios_cita.tenant_id` repite el de la cita).
 * - Enums comparados con literales SIN cast (`"tipo" = 'reagendada'`): el
 *   nombre del tipo enum difiere entre la migración y `synchronize`. El
 *   estado sale por `::text`.
 * - Sin bloqueos: lectura pura. Sin `tx`, la conexión de siempre.
 */
@Injectable()
export class SqlLectorHistorialPaciente extends LectorHistorialPaciente {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {
    super();
  }

  private manager(tx?: TransactionContext): EntityManager {
    return tx ? (tx as EntityManager) : this.dataSource.manager;
  }

  async contadores(
    pacienteId: string,
    tenantId: string,
    desde: Date,
    ahora: Date,
    tx?: TransactionContext,
  ): Promise<ContadoresHistorialPaciente> {
    if (!esFechaValida(desde) || !esFechaValida(ahora)) {
      throw new RangeError(
        'LectorHistorialPaciente.contadores: desde y ahora deben ser fechas válidas',
      );
    }

    // Dos subconsultas escalares en una sola ida a la base.
    // - Reagendamientos pedidos por el paciente: por `ocurrido_en >= desde`
    //   (F3), de las citas del paciente; `pedido_por` vacío no cuenta. No mira
    //   el actor: el profesional puede reagendar por teléfono a pedido del
    //   paciente (actor `profesional`, `pedido_por = paciente`).
    // - `ghosting`: por el estado ACTUAL y `desde <= inicio <= ahora`.
    const filas = await this.manager(tx).query<
      { cambiosPedidosPorPaciente: number; noConfirmoNiLlego: number }[]
    >(
      `SELECT
         (SELECT count(*)::int
            FROM "cambios_cita" AS k
            JOIN "citas"        AS c
              ON c."id" = k."cita_id"
             AND c."tenant_id" = k."tenant_id"
           WHERE c."paciente_id" = $1
             AND c."tenant_id"   = $2
             AND k."tenant_id"   = $2
             AND k."tipo"        = '${TipoCambio.REAGENDADA}'
             AND k."pedido_por"  = '${PedidoPor.PACIENTE}'
             AND k."ocurrido_en" >= $3
         ) AS "cambiosPedidosPorPaciente",
         (SELECT count(*)::int
            FROM "citas" AS c
           WHERE c."paciente_id" = $1
             AND c."tenant_id"   = $2
             AND c."estado"      = '${EstadoCita.GHOSTING}'
             AND c."inicio"     >= $3
             AND c."inicio"     <= $4
         ) AS "noConfirmoNiLlego"`,
      [pacienteId, tenantId, desde, ahora],
    );
    const [fila] = Array.isArray(filas) ? filas : [];
    return {
      cambiosPedidosPorPaciente: fila?.cambiosPedidosPorPaciente ?? 0,
      noConfirmoNiLlego: fila?.noConfirmoNiLlego ?? 0,
    };
  }

  async citas(
    pacienteId: string,
    tenantId: string,
    paginacion: PaginacionHistorial,
    tx?: TransactionContext,
  ): Promise<PaginaCitasDePaciente> {
    const { offset, limite } = paginacion;
    if (!Number.isInteger(offset) || offset < 0) {
      throw new RangeError(
        'LectorHistorialPaciente.citas: offset debe ser un entero mayor o igual a 0',
      );
    }
    if (!Number.isInteger(limite) || limite < 1) {
      throw new RangeError(
        'LectorHistorialPaciente.citas: limite debe ser un entero mayor o igual a 1',
      );
    }
    const manager = this.manager(tx);

    // El total va aparte: una página fuera de rango no trae filas, pero el
    // total se responde igual (F4).
    const [{ total }] = await manager.query<{ total: number }[]>(
      `SELECT count(*)::int AS "total"
         FROM "citas"
        WHERE "paciente_id" = $1
          AND "tenant_id"   = $2`,
      [pacienteId, tenantId],
    );

    const items =
      total === 0 || offset >= total
        ? []
        : await manager.query<CitaDePaciente[]>(
            `SELECT "id"::text      AS "id",
                    "inicio"        AS "inicio",
                    "duracion_min"  AS "duracionMin",
                    "tipo_consulta" AS "tipoConsulta",
                    "estado"::text  AS "estado"
               FROM "citas"
              WHERE "paciente_id" = $1
                AND "tenant_id"   = $2
              ORDER BY "inicio" DESC, "id" DESC
              LIMIT $3 OFFSET $4`,
            [pacienteId, tenantId, limite, offset],
          );

    return {
      items: items.map((fila) => ({
        id: fila.id,
        inicio: fila.inicio,
        duracionMin: fila.duracionMin,
        tipoConsulta: fila.tipoConsulta,
        estado: fila.estado,
      })),
      total,
    };
  }
}

function esFechaValida(fecha: Date): boolean {
  return fecha instanceof Date && !Number.isNaN(fecha.getTime());
}
