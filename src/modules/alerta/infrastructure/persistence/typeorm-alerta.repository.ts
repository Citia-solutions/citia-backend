import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';

import { TransactionContext } from '../../../../shared/application/transaction-runner';
import { Alerta, NuevaAlerta, TIPOS_CON_AVISO } from '../../domain/alerta';
import {
  AlertaRepository,
  Destinatario,
  FiltroAlertas,
  ResumenAlertas,
} from '../../domain/alerta.repository';
import { afectadasDe, exigirTransaccion, filasDe } from './soporte-sql';

const PUERTO = 'AlertaRepository';

/** Clave del candado consultivo de la purga (se hashea en SQL). */
export const CLAVE_CANDADO_PURGA_ALERTAS = 'alertas.purga';

/** Columnas con los nombres de `Alerta`. */
const COLUMNAS = `
  "id",
  "tenant_id"    AS "tenantId",
  "usuario_id"   AS "usuarioId",
  "tipo",
  "evento_id"    AS "eventoId",
  "cita_id"      AS "citaId",
  "solicitud_id" AS "solicitudId",
  "inicio_cita"  AS "inicioCita",
  "ocurrida_en"  AS "ocurridaEn",
  "leida_en"     AS "leidaEn"`;

/**
 * Adaptador de `alertas` (ADR-19), con SQL explícito. Todo filtra por
 * organización **y** usuario, salvo `marcarLeidasPorSolicitud` (toda la
 * organización) y `purgar` (barrido global). Marcar como leída exige siempre
 * `"leida_en" IS NULL`: la primera lectura es la que queda.
 */
@Injectable()
export class TypeOrmAlertaRepository extends AlertaRepository {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {
    super();
  }

  async crear(
    alertas: readonly NuevaAlerta[],
    tx: TransactionContext,
  ): Promise<string[]> {
    const manager = exigirTransaccion(tx, PUERTO, 'crear');
    if (alertas.length === 0) return [];
    // ON CONFLICT sin objetivo: cubre las dos únicas (usuario y evento; cita y
    // hora en riesgo alto) y los repetidos de la misma lista.
    const creadas = filasDe<{ id: string }>(
      await manager.query(
        `INSERT INTO "alertas"
                ("tenant_id", "usuario_id", "tipo", "evento_id", "cita_id",
                 "solicitud_id", "inicio_cita", "ocurrida_en", "leida_en")
         SELECT a."tenantId", a."usuarioId", a."tipo", a."eventoId", a."citaId",
                a."solicitudId", a."inicioCita", a."ocurridaEn", a."leidaEn"
           FROM jsonb_to_recordset($1::jsonb) AS a(
                  "tenantId" uuid, "usuarioId" uuid, "tipo" text,
                  "eventoId" uuid, "citaId" uuid, "solicitudId" uuid,
                  "inicioCita" timestamptz, "ocurridaEn" timestamptz,
                  "leidaEn" timestamptz)
         ON CONFLICT DO NOTHING
         RETURNING "id"`,
        [JSON.stringify(alertas)],
      ),
    );
    return creadas.map((fila) => fila.id);
  }

  async listar(de: Destinatario, filtro: FiltroAlertas): Promise<Alerta[]> {
    const { soloNoLeidas, despuesDe, limite } = filtro;
    const parametros: unknown[] = [de.tenantId, de.usuarioId, limite];
    if (despuesDe) parametros.push(despuesDe.ocurridaEn, despuesDe.id);
    // La comparación de filas sigue el mismo orden que el ORDER BY: con
    // `ocurrida_en` iguales desempata `id`, sin saltar ni repetir ninguna.
    return filasDe<Alerta>(
      await this.dataSource.manager.query(
        `SELECT ${COLUMNAS}
           FROM "alertas"
          WHERE "tenant_id"  = $1
            AND "usuario_id" = $2
            ${soloNoLeidas ? 'AND "leida_en" IS NULL' : ''}
            ${despuesDe ? 'AND ("ocurrida_en", "id") < ($4::timestamptz, $5::uuid)' : ''}
          ORDER BY "ocurrida_en" DESC, "id" DESC
          LIMIT $3`,
        parametros,
      ),
    );
  }

  async resumen(de: Destinatario): Promise<ResumenAlertas> {
    // Se consulta cada 30 s. El contador y el último aviso salen de un mismo
    // recorrido de las no leídas (índice parcial, pocas filas): por eso el tipo
    // no necesita estar en el índice. `ultimaEn` mira también las leídas y usa el
    // del historial. Todo ve la misma foto.
    const [fila] = filasDe<ResumenAlertas>(
      await this.dataSource.manager.query(
        `SELECT count(*)::int AS "noLeidas",
                (SELECT max("ocurrida_en")
                   FROM "alertas"
                  WHERE "tenant_id" = $1 AND "usuario_id" = $2) AS "ultimaEn",
                max("ocurrida_en") FILTER (WHERE "tipo" = ANY($3::text[])) AS "ultimoAvisoEn"
           FROM "alertas"
          WHERE "tenant_id" = $1 AND "usuario_id" = $2
            AND "leida_en" IS NULL`,
        [de.tenantId, de.usuarioId, [...TIPOS_CON_AVISO]],
      ),
    );
    return fila;
  }

  async marcarLeidas(
    de: Destinatario,
    ids: readonly string[],
    en: Date,
  ): Promise<void> {
    if (ids.length === 0) return;
    await this.dataSource.manager.query(
      `UPDATE "alertas"
          SET "leida_en" = $4
        WHERE "tenant_id"  = $1
          AND "usuario_id" = $2
          AND "id" = ANY($3::uuid[])
          AND "leida_en" IS NULL`,
      [de.tenantId, de.usuarioId, [...ids], en],
    );
  }

  async marcarLeidasHasta(
    de: Destinatario,
    hasta: Date,
    en: Date,
  ): Promise<void> {
    await this.dataSource.manager.query(
      `UPDATE "alertas"
          SET "leida_en" = $4
        WHERE "tenant_id"  = $1
          AND "usuario_id" = $2
          AND "ocurrida_en" <= $3
          AND "leida_en" IS NULL`,
      [de.tenantId, de.usuarioId, hasta, en],
    );
  }

  async marcarLeidasPorSolicitud(
    tenantId: string,
    solicitudId: string,
    en: Date,
    tx: TransactionContext,
  ): Promise<void> {
    await exigirTransaccion(tx, PUERTO, 'marcarLeidasPorSolicitud').query(
      `UPDATE "alertas"
          SET "leida_en" = $3
        WHERE "tenant_id"    = $1
          AND "solicitud_id" = $2
          AND "leida_en" IS NULL`,
      [tenantId, solicitudId, en],
    );
  }

  // BARRIDO GLOBAL (ADR-12 §6)
  async purgar(
    limite: Date,
    tx: TransactionContext,
  ): Promise<{ ejecutada: boolean; borradas: number }> {
    const manager = exigirTransaccion(tx, PUERTO, 'purgar');
    // Candado de TRANSACCIÓN: se suelta solo al terminar `tx`, también si
    // revienta. Si lo tiene otra réplica, esta purga no hace nada.
    const [candado] = filasDe<{ obtenido: boolean }>(
      await manager.query(
        'SELECT pg_try_advisory_xact_lock(hashtext($1)) AS "obtenido"',
        [CLAVE_CANDADO_PURGA_ALERTAS],
      ),
    );
    if (!candado?.obtenido) return { ejecutada: false, borradas: 0 };

    const resultado: unknown = await manager.query(
      'DELETE FROM "alertas" WHERE "creada_en" < $1',
      [limite],
    );
    return { ejecutada: true, borradas: afectadasDe(resultado) };
  }
}
