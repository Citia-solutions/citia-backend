import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * US-05, entrega 2 (ADR-19 §4): dónde se avisa y qué se envió. Dos tablas
 * nuevas del módulo `alerta`; no toca ninguna existente.
 *
 * `alertas_dispositivos`: un navegador donde el usuario activó los avisos.
 * - `endpoint` y las dos claves permiten escribirle al dispositivo: nunca van a
 *   un log ni a una respuesta. El único es global: un navegador es de un solo
 *   usuario a la vez.
 * - `verificado_en`: cuándo se activó o se confirmó por última vez. Se compara
 *   con el corte de sesiones del usuario (ADR-15 §5) y decide cuál sale al
 *   pasar el máximo.
 *
 * `alertas_envios`: la fila de trabajo de cada aviso (ADR-12 §4, regla 4).
 * - `id` viaja en el aviso y es lo que recibe la ruta pública del acuse: por eso
 *   es un UUID aleatorio.
 * - `canal` y `estado` son VARCHAR + CHECK, como `alertas.tipo`. `correo` ya
 *   entra para no migrar el CHECK en la entrega 3b.
 * - Se va con su alerta (`ON DELETE CASCADE`: la purga a 90 días). Si se borra
 *   el dispositivo queda sin él (`ON DELETE SET NULL`), a propósito: conserva el
 *   acuse, y un pendiente se omite en vez de llegarle a quien use hoy ese
 *   navegador.
 * - `CHK_alertas_envios_proximo_intento`: un pendiente sin próximo intento no lo
 *   reclamaría nadie.
 * - `ultimo_error` guarda solo un código, nunca un mensaje.
 *
 * Las FK a `tenants` y `usuarios` siguen la convención del proyecto
 * (`ON DELETE RESTRICT`, `ON UPDATE CASCADE`).
 *
 * Índices:
 * - `idx_alertas_dispositivos_usuario`: la lista, el corte y el máximo.
 * - `uq_alertas_envios_dispositivo`: un envío por alerta y dispositivo. No es
 *   parcial: dos NULL no chocan, y así sirve además para el `CASCADE`, que busca
 *   por `alerta_id`.
 * - `uq_alertas_envios_correo` (parcial): un correo por alerta.
 * - `idx_alertas_envios_pendientes` (parcial): el reclamo del job.
 * - `idx_alertas_envios_dispositivo`: el `SET NULL` al borrar un dispositivo.
 *
 * ⚠️ `down` (destructivo): borra los dispositivos y los envíos. Cada usuario
 * tendría que volver a activar los avisos en cada dispositivo.
 */
export class CreateAlertasDispositivosYEnvios1750000027000 implements MigrationInterface {
  name = 'CreateAlertasDispositivosYEnvios1750000027000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE "alertas_dispositivos" (
        "id"            UUID          NOT NULL DEFAULT gen_random_uuid(),
        "tenant_id"     UUID          NOT NULL,
        "usuario_id"    UUID          NOT NULL,
        "endpoint"      VARCHAR(2048) NOT NULL,
        "clave_p256dh"  VARCHAR(255)  NOT NULL,
        "clave_auth"    VARCHAR(255)  NOT NULL,
        "nombre"        VARCHAR(60)   NOT NULL,
        "verificado_en" TIMESTAMPTZ   NOT NULL,
        "creado_en"     TIMESTAMPTZ   NOT NULL DEFAULT now(),
        CONSTRAINT "PK_alertas_dispositivos" PRIMARY KEY ("id"),
        CONSTRAINT "uq_alertas_dispositivos_endpoint" UNIQUE ("endpoint"),
        CONSTRAINT "FK_alertas_dispositivos_tenant" FOREIGN KEY ("tenant_id") REFERENCES "tenants" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
        CONSTRAINT "FK_alertas_dispositivos_usuario" FOREIGN KEY ("usuario_id") REFERENCES "usuarios" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
      )
    `);

    await queryRunner.query(`
      CREATE INDEX "idx_alertas_dispositivos_usuario"
        ON "alertas_dispositivos" ("usuario_id", "verificado_en")
    `);

    await queryRunner.query(`
      CREATE TABLE "alertas_envios" (
        "id"                 UUID        NOT NULL DEFAULT gen_random_uuid(),
        "alerta_id"          UUID        NOT NULL,
        "canal"              VARCHAR(10) NOT NULL,
        "dispositivo_id"     UUID,
        "estado"             VARCHAR(20) NOT NULL DEFAULT 'pendiente',
        "intentos"           INTEGER     NOT NULL DEFAULT 0,
        "proximo_intento_en" TIMESTAMPTZ,
        "ultimo_error"       VARCHAR(64),
        "recibido_en"        TIMESTAMPTZ,
        "creado_en"          TIMESTAMPTZ NOT NULL DEFAULT now(),
        "actualizado_en"     TIMESTAMPTZ NOT NULL DEFAULT now(),
        CONSTRAINT "PK_alertas_envios" PRIMARY KEY ("id"),
        CONSTRAINT "uq_alertas_envios_dispositivo" UNIQUE ("alerta_id", "dispositivo_id"),
        CONSTRAINT "FK_alertas_envios_alerta" FOREIGN KEY ("alerta_id") REFERENCES "alertas" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
        CONSTRAINT "FK_alertas_envios_dispositivo" FOREIGN KEY ("dispositivo_id") REFERENCES "alertas_dispositivos" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
        CONSTRAINT "CHK_alertas_envios_canal" CHECK ("canal" IN ('push', 'correo')),
        CONSTRAINT "CHK_alertas_envios_estado" CHECK ("estado" IN ('pendiente', 'enviado', 'fallido', 'omitido')),
        CONSTRAINT "CHK_alertas_envios_proximo_intento" CHECK ("estado" <> 'pendiente' OR "proximo_intento_en" IS NOT NULL)
      )
    `);

    await queryRunner.query(`
      CREATE UNIQUE INDEX "uq_alertas_envios_correo"
        ON "alertas_envios" ("alerta_id")
        WHERE "canal" = 'correo'
    `);

    await queryRunner.query(`
      CREATE INDEX "idx_alertas_envios_pendientes"
        ON "alertas_envios" ("canal", "proximo_intento_en")
        WHERE "estado" = 'pendiente'
    `);

    await queryRunner.query(`
      CREATE INDEX "idx_alertas_envios_dispositivo"
        ON "alertas_envios" ("dispositivo_id")
    `);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    // ⚠️ Borra los envíos y los dispositivos. Los índices caen con las tablas.
    await queryRunner.query(`
      DROP TABLE "alertas_envios"
    `);
    await queryRunner.query(`
      DROP TABLE "alertas_dispositivos"
    `);
  }
}
