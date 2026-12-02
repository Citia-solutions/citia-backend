import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * US-07.02 (plan `context/US/07.02-riesgo-cita.md`, ADR-14 E5): la FOTO del
 * riesgo de una cita, que la tarea `riesgo.evaluacion` inserta cada ~15 min
 * **solo si el nivel cambió** respecto de la última foto de esa cita. Tabla
 * del módulo `riesgo`.
 *
 * - **Solo inserción**: el puerto no tiene `UPDATE` ni `DELETE`. Sin trigger,
 *   como `cambios_cita` y `aceptaciones_terminos`.
 * - `motivos` guarda CÓDIGOS (`reserva_lejana`, `sin_confirmar`, …), nunca
 *   texto libre ni datos de la persona. Sin CHECK sobre los códigos, a
 *   propósito: US-07.04 agregará una regla (y su código) sin migración.
 * - `version_parametros` = la `version` del archivo de parámetros, para
 *   calibrar (ADR-14 §5.f).
 * - `evaluada_en` lo pone el reloj de la aplicación (testeable): sin DEFAULT.
 * - `nivel` es VARCHAR + CHECK, no un tipo enum (como `mensajes_soporte`):
 *   sin diferencias de nombres de tipo entre la migración y `synchronize`.
 * - FK a `tenants` y `citas` con la convención del proyecto
 *   (`ON DELETE RESTRICT`, `ON UPDATE CASCADE`).
 * - Sin plazo de conservación (DT-26).
 *
 * Índice `idx_evaluaciones_riesgo_cita` (`cita_id`, `evaluada_en DESC`): la
 * última foto de cada cita (`DISTINCT ON (cita_id) … ORDER BY cita_id,
 * evaluada_en DESC`). Sin índice por `tenant_id`: nada consulta por
 * organización todavía.
 *
 * ⚠️ `down` (destructivo): `DROP TABLE` **borra todas las fotos** (la
 * historia para calibrar). Nada de la operación depende de ellas: la pantalla
 * calcula al leer. En production, después de la primera foto real, se corrige
 * hacia adelante con una migración nueva.
 */
export class CreateEvaluacionesRiesgo1750000024000 implements MigrationInterface {
  name = 'CreateEvaluacionesRiesgo1750000024000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE "evaluaciones_riesgo" (
        "id"                 UUID         NOT NULL DEFAULT gen_random_uuid(),
        "tenant_id"          UUID         NOT NULL,
        "cita_id"            UUID         NOT NULL,
        "nivel"              VARCHAR(10)  NOT NULL,
        "puntos"             INTEGER      NOT NULL,
        "motivos"            TEXT[]       NOT NULL DEFAULT '{}',
        "version_parametros" VARCHAR(20)  NOT NULL,
        "evaluada_en"        TIMESTAMPTZ  NOT NULL,
        CONSTRAINT "PK_evaluaciones_riesgo" PRIMARY KEY ("id"),
        CONSTRAINT "FK_evaluaciones_riesgo_tenant" FOREIGN KEY ("tenant_id") REFERENCES "tenants" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
        CONSTRAINT "FK_evaluaciones_riesgo_cita" FOREIGN KEY ("cita_id") REFERENCES "citas" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
        CONSTRAINT "CHK_evaluaciones_riesgo_nivel" CHECK ("nivel" IN ('bajo', 'medio', 'alto')),
        CONSTRAINT "CHK_evaluaciones_riesgo_puntos" CHECK ("puntos" BETWEEN -20 AND 20)
      )
    `);

    // La última foto de cada cita (`ultimosNiveles`).
    await queryRunner.query(`
      CREATE INDEX "idx_evaluaciones_riesgo_cita" ON "evaluaciones_riesgo" ("cita_id", "evaluada_en" DESC)
    `);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    // ⚠️ Borra todas las fotos. El índice cae con la tabla.
    await queryRunner.query(`
      DROP TABLE "evaluaciones_riesgo"
    `);
  }
}
