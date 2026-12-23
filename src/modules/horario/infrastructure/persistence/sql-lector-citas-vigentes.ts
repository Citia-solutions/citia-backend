import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource, EntityManager } from 'typeorm';

import { TransactionContext } from '../../../../shared/application/transaction-runner';
import { ESTADOS_VIGENTES } from '../../../cita/domain/cita.entity';
import {
  LectorCitasVigentes,
  VentanaCita,
} from '../../domain/lector-citas-vigentes';
import { filasDe } from './soporte-sql';

/** `pendiente` y `confirmada` como texto: el filtro compara `estado::text`. */
const VIGENTES: readonly string[] = [...ESTADOS_VIGENTES];

/**
 * Lector SQL de SOLO LECTURA de `citas`, del módulo `cita` (ADR-17, ADR-18).
 * Nunca escribe en esa tabla ni la bloquea. Si `cita` cambia una columna o un
 * estado que se lee aquí, este archivo cambia con ellos: lo vigilan
 * `horario-persistencia.integration.spec.ts` y `src/lectores-sql.spec.ts`.
 */
@Injectable()
export class SqlLectorCitasVigentes extends LectorCitasVigentes {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {
    super();
  }

  async entre(
    tenantId: string,
    usuarioId: string,
    desde: Date,
    hasta: Date | null,
    tx?: TransactionContext,
  ): Promise<VentanaCita[]> {
    const manager = tx ? (tx as EntityManager) : this.dataSource.manager;
    // Usa idx_cita_tenant_usuario_inicio (tenant_id, usuario_id, inicio).
    return filasDe<VentanaCita>(
      await manager.query(
        `SELECT c."inicio"       AS "inicio",
                c."duracion_min" AS "duracionMin"
           FROM "citas" AS c
          WHERE c."tenant_id"  = $1
            AND c."usuario_id" = $2
            AND c."inicio"    >= $3
            AND ($4::timestamptz IS NULL OR c."inicio" < $4::timestamptz)
            AND c."estado"::text = ANY($5::text[])
          ORDER BY c."inicio", c."id"`,
        [tenantId, usuarioId, desde, hasta, [...VIGENTES]],
      ),
    );
  }
}
