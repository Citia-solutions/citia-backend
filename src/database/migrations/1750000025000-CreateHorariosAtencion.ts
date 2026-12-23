import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * ADR-18: horario de atención del profesional. Dos tablas nuevas del módulo
 * `horario`; no toca ninguna existente.
 *
 * - `horarios_atencion`: la semana habitual, una fila por profesional. `semana`
 *   es un arreglo de 7 días (lunes primero), cada uno un arreglo de
 *   `{desde, hasta}` en `HH:mm`.
 * - `horarios_atencion_fechas`: las fechas con horario propio, una fila por
 *   profesional y fecha. `tramos` vacío = ese día no atiende (distinto de no
 *   tener fila: ese día rige el habitual).
 * - Sin filas rige la jornada predeterminada (07:00 a 22:00): no hace falta
 *   migrar datos para los profesionales existentes.
 * - Son horas de reloj de pared de la clínica (`APP_TZ`), no instantes: por eso
 *   `DATE` y texto, no `TIMESTAMPTZ`.
 * - Los CHECK miran solo la forma (un arreglo; de 7 en la semana). Las reglas
 *   de los tramos son del dominio (`normalizarTramos`). El de la semana usa
 *   `CASE` porque `jsonb_array_length` lanza si el valor no es un arreglo.
 * - FKs con la convención del proyecto (`ON DELETE RESTRICT`, `ON UPDATE
 *   CASCADE`).
 *
 * Sin índices aparte: las dos únicas empiezan por `tenant_id` y sirven a todas
 * las consultas (por profesional y por organización).
 *
 * ⚠️ `down` (destructivo): borra las dos tablas y, con ellas, los horarios
 * guardados (todos vuelven a la jornada predeterminada). Las citas no cambian.
 */
export class CreateHorariosAtencion1750000025000 implements MigrationInterface {
  name = 'CreateHorariosAtencion1750000025000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE "horarios_atencion" (
        "id"             UUID        NOT NULL DEFAULT gen_random_uuid(),
        "tenant_id"      UUID        NOT NULL,
        "usuario_id"     UUID        NOT NULL,
        "semana"         JSONB       NOT NULL,
        "creado_en"      TIMESTAMPTZ NOT NULL DEFAULT now(),
        "actualizado_en" TIMESTAMPTZ NOT NULL DEFAULT now(),
        CONSTRAINT "PK_horarios_atencion" PRIMARY KEY ("id"),
        CONSTRAINT "uq_horarios_atencion_tenant_usuario" UNIQUE ("tenant_id", "usuario_id"),
        CONSTRAINT "FK_horarios_atencion_tenant" FOREIGN KEY ("tenant_id") REFERENCES "tenants" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
        CONSTRAINT "FK_horarios_atencion_usuario" FOREIGN KEY ("usuario_id") REFERENCES "usuarios" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
        CONSTRAINT "CHK_horarios_atencion_semana" CHECK (CASE WHEN jsonb_typeof("semana") = 'array' THEN jsonb_array_length("semana") = 7 ELSE false END)
      )
    `);

    await queryRunner.query(`
      CREATE TABLE "horarios_atencion_fechas" (
        "id"             UUID        NOT NULL DEFAULT gen_random_uuid(),
        "tenant_id"      UUID        NOT NULL,
        "usuario_id"     UUID        NOT NULL,
        "fecha"          DATE        NOT NULL,
        "tramos"         JSONB       NOT NULL,
        "creado_en"      TIMESTAMPTZ NOT NULL DEFAULT now(),
        "actualizado_en" TIMESTAMPTZ NOT NULL DEFAULT now(),
        CONSTRAINT "PK_horarios_atencion_fechas" PRIMARY KEY ("id"),
        CONSTRAINT "uq_horarios_atencion_fechas_tenant_usuario_fecha" UNIQUE ("tenant_id", "usuario_id", "fecha"),
        CONSTRAINT "FK_horarios_atencion_fechas_tenant" FOREIGN KEY ("tenant_id") REFERENCES "tenants" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
        CONSTRAINT "FK_horarios_atencion_fechas_usuario" FOREIGN KEY ("usuario_id") REFERENCES "usuarios" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
        CONSTRAINT "CHK_horarios_atencion_fechas_tramos" CHECK (jsonb_typeof("tramos") = 'array')
      )
    `);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    // ⚠️ Borra todos los horarios guardados.
    await queryRunner.query(`
      DROP TABLE "horarios_atencion_fechas"
    `);
    await queryRunner.query(`
      DROP TABLE "horarios_atencion"
    `);
  }
}
