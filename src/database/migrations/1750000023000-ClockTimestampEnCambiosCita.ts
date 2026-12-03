import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * US-08 (plan `context/US/08-ficha-paciente.md`, P10; cierra DT-47): la hora
 * de cada cambio de la bitácora es la de su ESCRITURA, no la del comienzo de
 * su transacción.
 *
 * - `cambios_cita.ocurrido_en` pasa de `DEFAULT now()` (= inicio de la
 *   transacción) a `DEFAULT clock_timestamp()` (= el instante del `INSERT`).
 *   Con `now()`, una transacción que esperó el bloqueo de la cita escribía su
 *   cambio con una hora ANTERIOR a la del cambio que la hizo esperar, y la
 *   bitácora quedaba en el orden equivocado (DT-47: `confirmadaPor` se
 *   equivocaba). Con `clock_timestamp()`, dos cambios en la misma transacción
 *   también quedan en orden y distintos.
 * - **Las filas viejas no se reparan** (P10): la migración solo cambia el
 *   DEFAULT; no toca datos ni bloquea más que el catálogo un instante.
 * - El adaptador no manda `ocurrido_en` en el `INSERT` (TypeORM escribe
 *   `DEFAULT`): el valor lo pone siempre la base. La entidad ORM declara el
 *   mismo default para que el esquema de `synchronize` (tests) sea igual.
 *
 * `down`: vuelve a `now()` (sin pérdida de datos; las filas escritas con
 * `clock_timestamp()` se quedan como están).
 */
export class ClockTimestampEnCambiosCita1750000023000 implements MigrationInterface {
  name = 'ClockTimestampEnCambiosCita1750000023000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "cambios_cita"
        ALTER COLUMN "ocurrido_en" SET DEFAULT clock_timestamp()
    `);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "cambios_cita"
        ALTER COLUMN "ocurrido_en" SET DEFAULT now()
    `);
  }
}
