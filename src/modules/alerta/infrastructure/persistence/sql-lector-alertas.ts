import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource, EntityManager } from 'typeorm';

import { TransactionContext } from '../../../../shared/application/transaction-runner';
import { EstadoSolicitud } from '../../../solicitud/domain/solicitud-cita.entity';
import { LectorAlertas } from '../../domain/lector-alertas';
import { exigirTransaccion, filasDe } from './soporte-sql';

const PUERTO = 'LectorAlertas';

interface FilaNombre {
  id: string;
  nombre: string;
}

/**
 * Lector SQL de SOLO LECTURA de `usuarios`, `citas`, `pacientes` y
 * `solicitudes_cita` (ADR-17, ADR-19 §8). Nunca escribe en esas tablas ni las
 * bloquea. Si su dueño cambia una columna que se lee aquí, este archivo cambia
 * con ella: lo vigilan `alertas-persistencia.integration.spec.ts` y
 * `src/lectores-sql.spec.ts`.
 */
@Injectable()
export class SqlLectorAlertas extends LectorAlertas {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {
    super();
  }

  async usuariosDe(
    tenantId: string,
    tx: TransactionContext,
  ): Promise<string[]> {
    const filas = filasDe<{ id: string }>(
      await exigirTransaccion(tx, PUERTO, 'usuariosDe').query(
        `SELECT u."id" AS "id"
           FROM "usuarios" AS u
          WHERE u."tenant_id" = $1
          ORDER BY u."id"`,
        [tenantId],
      ),
    );
    return filas.map((fila) => fila.id);
  }

  async solicitudPorResponder(
    tenantId: string,
    solicitudId: string,
    tx: TransactionContext,
  ): Promise<boolean> {
    // `estado::text`: el nombre del tipo enum difiere entre la migración y
    // `synchronize`.
    const filas = filasDe<{ id: string }>(
      await exigirTransaccion(tx, PUERTO, 'solicitudPorResponder').query(
        `SELECT s."id" AS "id"
           FROM "solicitudes_cita" AS s
          WHERE s."id" = $1
            AND s."tenant_id" = $2
            AND s."estado"::text = $3`,
        [solicitudId, tenantId, EstadoSolicitud.RECIBIDA],
      ),
    );
    return filas.length > 0;
  }

  async sesionesValidasDesde(
    tenantId: string,
    usuarioId: string,
    tx?: TransactionContext,
  ): Promise<Date | null> {
    const manager =
      (tx as EntityManager | undefined) ?? this.dataSource.manager;
    const [fila] = filasDe<{ desde: Date | null }>(
      await manager.query(
        `SELECT u."sesiones_validas_desde" AS "desde"
           FROM "usuarios" AS u
          WHERE u."id" = $1
            AND u."tenant_id" = $2`,
        [usuarioId, tenantId],
      ),
    );
    return fila?.desde ?? null;
  }

  async nombresPorCita(
    tenantId: string,
    citaIds: readonly string[],
  ): Promise<Map<string, string>> {
    if (citaIds.length === 0) return new Map();
    // El JOIN exige también el mismo tenant: un paciente de otra organización
    // nunca se mezcla con esta cita.
    return aMapa(
      await this.dataSource.manager.query(
        `SELECT c."id" AS "id", p."nombre" AS "nombre"
           FROM "citas" AS c
           JOIN "pacientes" AS p ON p."id" = c."paciente_id" AND p."tenant_id" = c."tenant_id"
          WHERE c."tenant_id" = $1
            AND c."id" = ANY($2::uuid[])`,
        [tenantId, [...citaIds]],
      ),
    );
  }

  async nombresPorSolicitud(
    tenantId: string,
    solicitudIds: readonly string[],
  ): Promise<Map<string, string>> {
    if (solicitudIds.length === 0) return new Map();
    return aMapa(
      await this.dataSource.manager.query(
        `SELECT s."id" AS "id", s."nombre_paciente" AS "nombre"
           FROM "solicitudes_cita" AS s
          WHERE s."tenant_id" = $1
            AND s."id" = ANY($2::uuid[])`,
        [tenantId, [...solicitudIds]],
      ),
    );
  }
}

function aMapa(resultado: unknown): Map<string, string> {
  return new Map(
    filasDe<FilaNombre>(resultado).map((fila) => [fila.id, fila.nombre]),
  );
}
