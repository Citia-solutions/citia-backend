import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource, EntityManager } from 'typeorm';

import { TransactionContext } from '../../../../shared/application/transaction-runner';
import { PedidoPor, TipoCambio } from '../../../cita/domain/cambio-cita.entity';
import { ESTADOS_VIGENTES } from '../../../cita/domain/cita.entity';
import { LectorSenales } from '../../domain/lector-senales';
import {
  EstadoRecordatorioLeido,
  RecordatorioLeido,
  SenalesCita,
} from '../../domain/senales-cita';
import { esFechaValida, esUuid, filasDe } from './soporte-sql';

/** `pendiente` y `confirmada` como texto: el filtro compara `estado::text`. */
const VIGENTES: readonly string[] = [...ESTADOS_VIGENTES];

/**
 * Las señales de cada cita `c`, sin N+1: un `LATERAL` por tabla ajena, cada
 * uno filtrado también por `tenant_id = c."tenant_id"`. Un agregado sin
 * `GROUP BY` devuelve siempre una fila, así que el `CROSS JOIN` no descarta
 * citas sin cambios, sin recordatorios o sin enlace.
 *
 * - `cambios_cita`: `max(ocurrido_en)` de `creada|reagendada` (la reserva; si
 *   no hay, `citas.creado_en`) y cuántos `reagendada` pidió el paciente
 *   (`pedido_por` vacío = profesional, no cuenta).
 * - `recordatorios`: los de la hora vigente (`inicio_cita = c."inicio"`), de
 *   cualquier estado, como tres arreglos paralelos con el MISMO orden
 *   (`programado_para`, `id`); `node-postgres` convierte `timestamptz[]` en
 *   `Date[]`.
 * - `enlaces_cita`: `max(primera_apertura_en)` entre todas las versiones.
 *
 * Reglas de ADR-17: solo lee (sin bloqueos), columnas explícitas, enums
 * comparados con `::text` (el nombre del tipo enum difiere entre la migración
 * y `synchronize`). Nunca lee datos de la persona atendida ni el tipo de
 * consulta: la evaluación no los usa (ADR-14 decisión 7).
 */
const SELECT_SENALES = `
SELECT c."id"::text         AS "citaId",
       c."tenant_id"::text  AS "tenantId",
       c."usuario_id"::text AS "usuarioId",
       c."inicio"           AS "inicio",
       c."estado"::text     AS "estado",
       COALESCE(b."reservadaEn", c."creado_en") AS "reservadaEn",
       b."reagendamientosPaciente"              AS "reagendamientosPaciente",
       r."estados"                              AS "estadosRecordatorio",
       r."motivos"                              AS "motivosRecordatorio",
       r."entregas"                             AS "entregasRecordatorio",
       e."ultimaAperturaEn"                     AS "ultimaAperturaEn"
  FROM "citas" AS c
 CROSS JOIN LATERAL (
         SELECT max(cc."ocurrido_en") FILTER (
                  WHERE cc."tipo"::text IN ('${TipoCambio.CREADA}', '${TipoCambio.REAGENDADA}')
                ) AS "reservadaEn",
                (count(cc."id") FILTER (
                  WHERE cc."tipo"::text = '${TipoCambio.REAGENDADA}'
                    AND cc."pedido_por"::text = '${PedidoPor.PACIENTE}'
                ))::int AS "reagendamientosPaciente"
           FROM "cambios_cita" AS cc
          WHERE cc."cita_id"   = c."id"
            AND cc."tenant_id" = c."tenant_id"
       ) AS b
 CROSS JOIN LATERAL (
         SELECT array_agg(rr."estado"::text ORDER BY rr."programado_para", rr."id") AS "estados",
                array_agg(rr."motivo"::text ORDER BY rr."programado_para", rr."id") AS "motivos",
                array_agg(rr."entregado_en" ORDER BY rr."programado_para", rr."id") AS "entregas"
           FROM "recordatorios" AS rr
          WHERE rr."cita_id"     = c."id"
            AND rr."tenant_id"   = c."tenant_id"
            AND rr."inicio_cita" = c."inicio"
       ) AS r
 CROSS JOIN LATERAL (
         SELECT max(en."primera_apertura_en") AS "ultimaAperturaEn"
           FROM "enlaces_cita" AS en
          WHERE en."cita_id"   = c."id"
            AND en."tenant_id" = c."tenant_id"
       ) AS e`;

interface FilaSenales {
  citaId: string;
  tenantId: string;
  usuarioId: string;
  inicio: Date;
  estado: string;
  reservadaEn: Date;
  reagendamientosPaciente: number | null;
  estadosRecordatorio: string[] | null;
  motivosRecordatorio: (string | null)[] | null;
  entregasRecordatorio: (Date | null)[] | null;
  ultimaAperturaEn: Date | null;
}

/**
 * Lector SQL de SOLO LECTURA de las señales del riesgo de la cita (US-07.02,
 * ADR-14 E8, ADR-17), sobre `citas`, `cambios_cita`, `recordatorios` y
 * `enlaces_cita`. Nunca escribe en esas tablas ni las bloquea.
 *
 * Dependencia de esquema (ADR-17): si `cita` o `recordatorio` cambian una
 * columna o un valor que se lee aquí, este archivo cambia con ellos. Lo
 * vigilan `lector-senales.integration.spec.ts` (contra las migraciones) y el
 * inventario de `src/lectores-sql.spec.ts`.
 */
@Injectable()
export class SqlLectorSenales extends LectorSenales {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {
    super();
  }

  async delProfesional(
    tenantId: string,
    usuarioId: string,
    desde: Date,
    hasta: Date,
    ahora: Date,
    tx?: TransactionContext,
  ): Promise<SenalesCita[]> {
    validarFechas('delProfesional', { desde, hasta, ahora });
    validarPeriodo('delProfesional', desde, hasta);
    if (!esUuid(tenantId) || !esUuid(usuarioId)) return [];

    // Usa idx_cita_tenant_usuario_inicio (tenant_id, usuario_id, inicio).
    const filas = filasDe<FilaSenales>(
      await this.manager(tx).query(
        `${SELECT_SENALES}
          WHERE c."tenant_id"  = $1
            AND c."usuario_id" = $2
            AND c."inicio"    >= $3
            AND c."inicio"     < $4
            AND c."inicio"     > $5
            AND c."estado"::text = ANY($6::text[])
          ORDER BY c."inicio", c."id"`,
        [tenantId, usuarioId, desde, hasta, ahora, [...VIGENTES]],
      ),
    );
    return filas.map(aSenales);
  }

  // BARRIDO GLOBAL (ADR-12 §6)
  async proximas(
    ahora: Date,
    hasta: Date,
    limite: number,
    tx?: TransactionContext,
  ): Promise<SenalesCita[]> {
    validarFechas('proximas', { ahora, hasta });
    validarPeriodo('proximas', ahora, hasta);
    if (!Number.isInteger(limite) || limite <= 0) {
      throw new RangeError(
        `LectorSenales.proximas: limite debe ser un entero > 0 (recibido ${limite})`,
      );
    }

    // Sin filtro de tenant a propósito: la foto cubre a toda la plataforma.
    const filas = filasDe<FilaSenales>(
      await this.manager(tx).query(
        `${SELECT_SENALES}
          WHERE c."estado"::text = ANY($1::text[])
            AND c."inicio"  > $2
            AND c."inicio" <= $3
          ORDER BY c."inicio", c."id"
          LIMIT $4`,
        [[...VIGENTES], ahora, hasta, limite],
      ),
    );
    return filas.map(aSenales);
  }

  /** Lectura sin bloqueo: sin `tx`, la conexión de siempre. */
  private manager(tx?: TransactionContext): EntityManager {
    return tx ? (tx as EntityManager) : this.dataSource.manager;
  }
}

function aSenales(fila: FilaSenales): SenalesCita {
  const estados = fila.estadosRecordatorio ?? [];
  const motivos = fila.motivosRecordatorio ?? [];
  const entregas = fila.entregasRecordatorio ?? [];
  const recordatorios: RecordatorioLeido[] = estados.map((estado, i) => ({
    // El CHECK de `recordatorios` garantiza el vocabulario.
    estado: estado as EstadoRecordatorioLeido,
    motivo: motivos[i] ?? null,
    entregadoEn: entregas[i] ?? null,
  }));
  return {
    citaId: fila.citaId,
    tenantId: fila.tenantId,
    usuarioId: fila.usuarioId,
    inicio: fila.inicio,
    estado: fila.estado,
    reservadaEn: fila.reservadaEn,
    reagendamientosPedidosPorPaciente: fila.reagendamientosPaciente ?? 0,
    recordatoriosHoraVigente: recordatorios,
    ultimaAperturaEn: fila.ultimaAperturaEn ?? null,
  };
}

function validarFechas(operacion: string, fechas: Record<string, Date>): void {
  for (const [nombre, fecha] of Object.entries(fechas)) {
    if (!esFechaValida(fecha)) {
      throw new RangeError(
        `LectorSenales.${operacion}: ${nombre} no es una fecha válida`,
      );
    }
  }
}

/** Rechaza un periodo vacío o invertido (`[desde, hasta)` necesita desde < hasta). */
function validarPeriodo(operacion: string, desde: Date, hasta: Date): void {
  if (desde.getTime() >= hasta.getTime()) {
    throw new RangeError(
      `LectorSenales.${operacion}: periodo vacío o invertido [${desde.toISOString()}, ${hasta.toISOString()})`,
    );
  }
}
