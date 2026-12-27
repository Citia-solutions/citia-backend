import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * US-05, entrega 1a (ADR-19 §2, §3 y §6): `alertas`, lo que le avisa la app al
 * profesional. Una fila por destinatario. Tabla nueva del módulo `alerta`; no
 * toca ninguna existente.
 *
 * - `evento_id` es la fila de `eventos_salida` que la originó, **sin FK a
 *   propósito**: el outbox se purga a los 14 días de entregado y la alerta
 *   vive 90. Con el usuario, evita duplicar un hecho repetido.
 * - `tipo` es VARCHAR + CHECK, no un tipo enum (como `evaluaciones_riesgo`).
 *   `cita_riesgo_alto` ya entra para no migrar en la entrega 1b.
 * - `CHK_alertas_referencias`: cada tipo trae los ids que necesita la pantalla,
 *   y el riesgo alto también la hora: sin ella su única no actuaría (dos NULL
 *   no chocan).
 * - `inicio_cita` es la hora que tenía la cita cuando ocurrió el hecho;
 *   `ocurrida_en`, cuándo ocurrió (ordena el historial); `creada_en`, cuándo
 *   se guardó (base del borrado a 90 días).
 * - Ni nombres ni textos: se leen o se arman al mostrarla.
 * - FKs con la convención del proyecto (`ON DELETE RESTRICT`, `ON UPDATE
 *   CASCADE`).
 *
 * Índices:
 * - `idx_alertas_usuario_ocurrida`: el historial, por cursor.
 * - `idx_alertas_no_leidas` (parcial): el contador, que se consulta cada 30 s,
 *   y el filtro de no leídas.
 * - `idx_alertas_creada`: la purga diaria (barrido global).
 * - Sin índice por `solicitud_id`: solo lo usaría marcar leídas las de una
 *   solicitud resuelta, que corre en el despachador (nadie espera) una vez por
 *   respuesta y mira nada más que no leídas, ya acotadas por el índice parcial.
 *
 * ⚠️ `down` (destructivo): borra todas las alertas y sus marcas de leída. No se
 * recrean: los hechos ya entregados no se vuelven a entregar.
 */
export class CreateAlertas1750000026000 implements MigrationInterface {
  name = 'CreateAlertas1750000026000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE "alertas" (
        "id"           UUID        NOT NULL DEFAULT gen_random_uuid(),
        "tenant_id"    UUID        NOT NULL,
        "usuario_id"   UUID        NOT NULL,
        "tipo"         VARCHAR(30) NOT NULL,
        "evento_id"    UUID        NOT NULL,
        "cita_id"      UUID,
        "solicitud_id" UUID,
        "inicio_cita"  TIMESTAMPTZ,
        "ocurrida_en"  TIMESTAMPTZ NOT NULL,
        "leida_en"     TIMESTAMPTZ,
        "creada_en"    TIMESTAMPTZ NOT NULL DEFAULT now(),
        CONSTRAINT "PK_alertas" PRIMARY KEY ("id"),
        CONSTRAINT "uq_alertas_usuario_evento" UNIQUE ("usuario_id", "evento_id"),
        CONSTRAINT "FK_alertas_tenant" FOREIGN KEY ("tenant_id") REFERENCES "tenants" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
        CONSTRAINT "FK_alertas_usuario" FOREIGN KEY ("usuario_id") REFERENCES "usuarios" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
        CONSTRAINT "FK_alertas_cita" FOREIGN KEY ("cita_id") REFERENCES "citas" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
        CONSTRAINT "FK_alertas_solicitud" FOREIGN KEY ("solicitud_id") REFERENCES "solicitudes_cita" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
        CONSTRAINT "CHK_alertas_tipo" CHECK ("tipo" IN ('cita_confirmada', 'cita_cancelada', 'otra_hora_solicitada', 'solicitud_recibida', 'cita_riesgo_alto')),
        CONSTRAINT "CHK_alertas_referencias" CHECK (
          ("tipo" = 'solicitud_recibida' OR "cita_id" IS NOT NULL)
          AND ("tipo" NOT IN ('otra_hora_solicitada', 'solicitud_recibida') OR "solicitud_id" IS NOT NULL)
          AND ("tipo" <> 'cita_riesgo_alto' OR "inicio_cita" IS NOT NULL)
        )
      )
    `);

    // Riesgo alto: una por cita y hora agendada (ADR-19 §3), aunque el nivel
    // baje y vuelva a subir.
    await queryRunner.query(`
      CREATE UNIQUE INDEX "uq_alertas_riesgo_alto"
        ON "alertas" ("usuario_id", "cita_id", "inicio_cita")
        WHERE "tipo" = 'cita_riesgo_alto'
    `);

    await queryRunner.query(`
      CREATE INDEX "idx_alertas_usuario_ocurrida"
        ON "alertas" ("usuario_id", "ocurrida_en" DESC, "id" DESC)
    `);

    await queryRunner.query(`
      CREATE INDEX "idx_alertas_no_leidas"
        ON "alertas" ("usuario_id", "ocurrida_en" DESC, "id" DESC)
        WHERE "leida_en" IS NULL
    `);

    await queryRunner.query(`
      CREATE INDEX "idx_alertas_creada" ON "alertas" ("creada_en")
    `);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    // ⚠️ Borra todas las alertas. Los índices caen con la tabla.
    await queryRunner.query(`
      DROP TABLE "alertas"
    `);
  }
}
