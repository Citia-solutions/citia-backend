import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';

import { TransactionContext } from '../../../../shared/application/transaction-runner';
import { Destinatario } from '../../domain/alerta.repository';
import {
  Dispositivo,
  DispositivoAVerificar,
  MAXIMO_DISPOSITIVOS_POR_USUARIO,
} from '../../domain/dispositivo';
import { DispositivoRepository } from '../../domain/dispositivo.repository';
import { exigirTransaccion, filasDe } from './soporte-sql';

const PUERTO = 'DispositivoRepository';

/** Columnas con los nombres de `Dispositivo`: ni `endpoint` ni claves. */
const COLUMNAS = `"id", "nombre", "verificado_en" AS "verificadoEn"`;

/**
 * Adaptador de `alertas_dispositivos` (ADR-19 §4), con SQL explícito. Todo
 * filtra por organización **y** usuario, salvo la reasignación de `verificar`
 * (el `endpoint` es único en toda la plataforma) y `borrarVencido`.
 *
 * Borrar un dispositivo deja sus envíos sin él (`ON DELETE SET NULL`). Si el job
 * está enviando uno, el borrado espera a que termine.
 */
@Injectable()
export class TypeOrmDispositivoRepository extends DispositivoRepository {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {
    super();
  }

  async verificar(
    dispositivo: DispositivoAVerificar,
    en: Date,
    tx: TransactionContext,
  ): Promise<Dispositivo> {
    const manager = exigirTransaccion(tx, PUERTO, 'verificar');
    const { tenantId, usuarioId, endpoint } = dispositivo;

    // Candados de TRANSACCIÓN, siempre en este orden. El del `endpoint` pone en
    // fila dos altas del mismo navegador; el del usuario, dos altas distintas
    // suyas, que si no podrían dejarlo con más del máximo.
    await manager.query(
      `SELECT pg_advisory_xact_lock(hashtext('alertas.dispositivos.endpoint'), hashtext($1))`,
      [endpoint],
    );
    await manager.query(
      `SELECT pg_advisory_xact_lock(hashtext('alertas.dispositivos.usuario'), hashtext($1))`,
      [usuarioId],
    );

    // De otro usuario: se borra, y el INSERT de abajo lo crea con otro id.
    await manager.query(
      `DELETE FROM "alertas_dispositivos"
        WHERE "endpoint" = $1
          AND ("tenant_id" <> $2 OR "usuario_id" <> $3)`,
      [endpoint, tenantId, usuarioId],
    );

    const [verificado] = filasDe<Dispositivo>(
      await manager.query(
        `INSERT INTO "alertas_dispositivos"
                ("tenant_id", "usuario_id", "endpoint", "clave_p256dh",
                 "clave_auth", "nombre", "verificado_en")
         VALUES ($1, $2, $3, $4, $5, $6, $7)
         ON CONFLICT ("endpoint") DO UPDATE
            SET "clave_p256dh"  = EXCLUDED."clave_p256dh",
                "clave_auth"    = EXCLUDED."clave_auth",
                "nombre"        = EXCLUDED."nombre",
                "verificado_en" = EXCLUDED."verificado_en"
         RETURNING ${COLUMNAS}`,
        [
          tenantId,
          usuarioId,
          endpoint,
          dispositivo.claveP256dh,
          dispositivo.claveAuth,
          dispositivo.nombre,
          en,
        ],
      ),
    );

    // El recién verificado no compite: ocupa un lugar y quedan los demás.
    await manager.query(
      `DELETE FROM "alertas_dispositivos"
        WHERE "id" IN (
                SELECT "id"
                  FROM "alertas_dispositivos"
                 WHERE "tenant_id"  = $1
                   AND "usuario_id" = $2
                   AND "id" <> $3
                 ORDER BY "verificado_en" DESC, "id" DESC
                OFFSET $4)`,
      [tenantId, usuarioId, verificado.id, MAXIMO_DISPOSITIVOS_POR_USUARIO - 1],
    );
    return verificado;
  }

  async listar(de: Destinatario, desde: Date | null): Promise<Dispositivo[]> {
    return filasDe<Dispositivo>(
      await this.dataSource.manager.query(
        `SELECT ${COLUMNAS}
           FROM "alertas_dispositivos"
          WHERE "tenant_id"  = $1
            AND "usuario_id" = $2
            AND ($3::timestamptz IS NULL OR "verificado_en" >= $3)
          ORDER BY "verificado_en" DESC, "id" DESC`,
        [de.tenantId, de.usuarioId, desde],
      ),
    );
  }

  async borrar(de: Destinatario, id: string): Promise<void> {
    await this.dataSource.manager.query(
      `DELETE FROM "alertas_dispositivos"
        WHERE "id" = $1
          AND "tenant_id"  = $2
          AND "usuario_id" = $3`,
      [id, de.tenantId, de.usuarioId],
    );
  }

  async borrarVencido(id: string, tx: TransactionContext): Promise<void> {
    // SKIP LOCKED: el job llama aquí con un envío bloqueado, y quien ya esté
    // borrando este dispositivo espera ese envío para dejarlo sin él. Si los dos
    // esperaran, Postgres abortaría uno. Si lo retiene una alerta que se está
    // creando, queda para el próximo aviso, que recibirá el mismo 404 o 410.
    await exigirTransaccion(tx, PUERTO, 'borrarVencido').query(
      `DELETE FROM "alertas_dispositivos"
        WHERE "id" IN (
                SELECT "id"
                  FROM "alertas_dispositivos"
                 WHERE "id" = $1
                   FOR UPDATE SKIP LOCKED)`,
      [id],
    );
  }
}
