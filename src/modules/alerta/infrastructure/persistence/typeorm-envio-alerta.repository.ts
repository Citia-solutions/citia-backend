import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';

import { TransactionContext } from '../../../../shared/application/transaction-runner';
import {
  CambioEnvio,
  CanalAlerta,
  EnvioPush,
  EstadoEnvioAlerta,
} from '../../domain/envio-alerta';
import { EnvioAlertaRepository } from '../../domain/envio-alerta.repository';
import { afectadasDe, exigirTransaccion, filasDe } from './soporte-sql';

const PUERTO = 'EnvioAlertaRepository';

/** Escrito IGUAL al predicado del índice parcial, para que lo use. */
const PENDIENTE = `"estado" = '${EstadoEnvioAlerta.PENDIENTE}'`;

/** Largo de `ultimo_error` (migración 1750000027000). */
const LARGO_MAXIMO_ULTIMO_ERROR = 64;

interface FilaEnvioPush {
  id: string;
  intentos: number;
  alertaId: string;
  tenantId: string;
  usuarioId: string;
  tipo: EnvioPush['alerta']['tipo'];
  citaId: string | null;
  inicioCita: Date | null;
  ocurridaEn: Date;
  leidaEn: Date | null;
  /** Las cinco siguientes, `null` juntas: no hay dispositivo. */
  dispositivoId: string | null;
  endpoint: string;
  claveP256dh: string;
  claveAuth: string;
  verificadoEn: Date;
}

/**
 * Adaptador de `alertas_envios` (ADR-19 §4), con SQL explícito. La organización
 * y el usuario de un envío son los de su alerta: por eso `reclamarPush` y
 * `crearPush` siempre unen las dos.
 */
@Injectable()
export class TypeOrmEnvioAlertaRepository extends EnvioAlertaRepository {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {
    super();
  }

  async crearPush(
    alertaIds: readonly string[],
    en: Date,
    tx: TransactionContext,
  ): Promise<number> {
    const manager = exigirTransaccion(tx, PUERTO, 'crearPush');
    if (alertaIds.length === 0) return 0;
    // FOR KEY SHARE: si alguien está borrando el dispositivo, se espera y su
    // fila ya no sale. Sin esto, la FK fallaría y con ella el hecho entero.
    const creados = filasDe<{ id: string }>(
      await manager.query(
        `INSERT INTO "alertas_envios"
                ("alerta_id", "canal", "dispositivo_id", "estado", "proximo_intento_en")
         SELECT a."id", $2, d."id", $3, $4::timestamptz
           FROM "alertas" AS a
           JOIN "alertas_dispositivos" AS d
             ON d."usuario_id" = a."usuario_id" AND d."tenant_id" = a."tenant_id"
          WHERE a."id" = ANY($1::uuid[])
            FOR KEY SHARE OF d
         ON CONFLICT DO NOTHING
         RETURNING "id"`,
        [[...alertaIds], CanalAlerta.PUSH, EstadoEnvioAlerta.PENDIENTE, en],
      ),
    );
    return creados.length;
  }

  // BARRIDO GLOBAL (ADR-12 §6)
  async reclamarPush(
    ahora: Date,
    tx: TransactionContext,
  ): Promise<EnvioPush | null> {
    // El LEFT JOIN exige el mismo dueño que la alerta: el aviso de uno nunca
    // sale al dispositivo de otro.
    const [fila] = filasDe<FilaEnvioPush>(
      await exigirTransaccion(tx, PUERTO, 'reclamarPush').query(
        `SELECT e."id"            AS "id",
                e."intentos"      AS "intentos",
                a."id"            AS "alertaId",
                a."tenant_id"     AS "tenantId",
                a."usuario_id"    AS "usuarioId",
                a."tipo"          AS "tipo",
                a."cita_id"       AS "citaId",
                a."inicio_cita"   AS "inicioCita",
                a."ocurrida_en"   AS "ocurridaEn",
                a."leida_en"      AS "leidaEn",
                d."id"            AS "dispositivoId",
                d."endpoint"      AS "endpoint",
                d."clave_p256dh"  AS "claveP256dh",
                d."clave_auth"    AS "claveAuth",
                d."verificado_en" AS "verificadoEn"
           FROM "alertas_envios" AS e
           JOIN "alertas" AS a ON a."id" = e."alerta_id"
           LEFT JOIN "alertas_dispositivos" AS d
             ON d."id" = e."dispositivo_id"
            AND d."usuario_id" = a."usuario_id"
            AND d."tenant_id"  = a."tenant_id"
          WHERE e."canal" = $2
            AND e.${PENDIENTE}
            AND e."proximo_intento_en" <= $1
          ORDER BY e."proximo_intento_en", e."id"
          LIMIT 1
            FOR UPDATE OF e SKIP LOCKED`,
        [ahora, CanalAlerta.PUSH],
      ),
    );
    return fila ? aEnvioPush(fila) : null;
  }

  async bloquearPendiente(
    id: string,
    tx: TransactionContext,
  ): Promise<number | null> {
    const [fila] = filasDe<{ intentos: number }>(
      await exigirTransaccion(tx, PUERTO, 'bloquearPendiente').query(
        `SELECT "intentos"
           FROM "alertas_envios"
          WHERE "id" = $1
            AND ${PENDIENTE}
            FOR UPDATE`,
        [id],
      ),
    );
    return fila ? fila.intentos : null;
  }

  async guardar(
    id: string,
    cambio: CambioEnvio,
    tx: TransactionContext,
  ): Promise<void> {
    // No toca `recibido_en`: el acuse puede haber llegado antes. La guarda de
    // estado evita pisar un final.
    const resultado: unknown = await exigirTransaccion(
      tx,
      PUERTO,
      'guardar',
    ).query(
      `UPDATE "alertas_envios"
          SET "estado" = $2,
              "intentos" = $3,
              "proximo_intento_en" = $4,
              "ultimo_error" = left($5::text, ${LARGO_MAXIMO_ULTIMO_ERROR}),
              "actualizado_en" = now()
        WHERE "id" = $1
          AND ${PENDIENTE}`,
      [
        id,
        cambio.estado,
        cambio.intentos,
        cambio.proximoIntentoEn,
        cambio.ultimoError,
      ],
    );
    if (afectadasDe(resultado) !== 1) {
      throw new Error(
        `${PUERTO}.guardar: el envío ${id} no existe o ya no está pendiente`,
      );
    }
  }

  async acusar(envioId: string, en: Date): Promise<void> {
    await this.dataSource.manager.query(
      `UPDATE "alertas_envios"
          SET "recibido_en" = $2,
              "actualizado_en" = now()
        WHERE "id" = $1
          AND "recibido_en" IS NULL`,
      [envioId, en],
    );
  }
}

function aEnvioPush(fila: FilaEnvioPush): EnvioPush {
  return {
    id: fila.id,
    intentos: fila.intentos,
    alerta: {
      id: fila.alertaId,
      tenantId: fila.tenantId,
      usuarioId: fila.usuarioId,
      tipo: fila.tipo,
      citaId: fila.citaId,
      inicioCita: fila.inicioCita,
      ocurridaEn: fila.ocurridaEn,
      leidaEn: fila.leidaEn,
    },
    dispositivo:
      fila.dispositivoId === null
        ? null
        : {
            id: fila.dispositivoId,
            endpoint: fila.endpoint,
            claveP256dh: fila.claveP256dh,
            claveAuth: fila.claveAuth,
            verificadoEn: fila.verificadoEn,
          },
  };
}
