import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { getMetadataArgsStorage } from 'typeorm';

import {
  CHECKS_EVALUACIONES_RIESGO,
  EvaluacionRiesgoOrmEntity,
  INDICE_ULTIMA_EVALUACION,
} from './evaluacion-riesgo.orm-entity';

/**
 * La entidad (esquemas con `synchronize` en tests) debe declarar los mismos
 * CHECK, índice, PK y FK que la migración 1750000024000, escrita a mano. Si
 * alguien cambia uno de los dos lados, esto falla.
 */
describe('EvaluacionRiesgoOrmEntity', () => {
  const normalizar = (sql: string) => sql.replace(/\s+/g, ' ').trim();
  const migracion = normalizar(
    readFileSync(
      join(
        __dirname,
        '../../../../database/migrations/1750000024000-CreateEvaluacionesRiesgo.ts',
      ),
      'utf8',
    ),
  );
  const metadatos = getMetadataArgsStorage();

  const columna = (propiedad: string) =>
    metadatos.columns.find(
      (c) =>
        c.target === EvaluacionRiesgoOrmEntity && c.propertyName === propiedad,
    );

  it('debería mapear la tabla evaluaciones_riesgo', () => {
    // Arrange
    const tabla = metadatos.tables.find(
      (t) => t.target === EvaluacionRiesgoOrmEntity,
    );

    // Assert
    expect(tabla?.name).toBe('evaluaciones_riesgo');
    expect(migracion).toContain('CREATE TABLE "evaluaciones_riesgo"');
  });

  describe('CHECK', () => {
    it('debería declarar exactamente los dos CHECK de la migración', () => {
      // Arrange
      const declarados = metadatos.checks
        .filter((c) => c.target === EvaluacionRiesgoOrmEntity)
        .map((c) => c.name)
        .sort();
      const deLaMigracion = [
        ...migracion.matchAll(/CONSTRAINT "(CHK_evaluaciones_riesgo_\w+)"/g),
      ]
        .map((m) => m[1])
        .sort();

      // Assert
      expect(declarados).toEqual(
        Object.keys(CHECKS_EVALUACIONES_RIESGO).sort(),
      );
      expect(deLaMigracion).toEqual(declarados);
    });

    it.each(Object.entries(CHECKS_EVALUACIONES_RIESGO))(
      '%s debería decir lo mismo en la entidad y en la migración',
      (nombre, expresion) => {
        // Arrange
        const check = metadatos.checks.find(
          (c) => c.target === EvaluacionRiesgoOrmEntity && c.name === nombre,
        );

        // Assert
        expect(check?.expression).toBe(expresion);
        expect(migracion).toContain(
          `CONSTRAINT "${nombre}" CHECK (${expresion})`,
        );
      },
    );
  });

  describe('índice', () => {
    it('idx_evaluaciones_riesgo_cita: por cita y evaluada_en (DESC en la migración)', () => {
      // Arrange
      const indice = metadatos.indices.find(
        (i) =>
          i.target === EvaluacionRiesgoOrmEntity &&
          i.name === INDICE_ULTIMA_EVALUACION,
      );

      // Assert — el decorador no admite orden por columna (ver la entidad)
      expect(indice?.columns).toEqual(['citaId', 'evaluadaEn']);
      expect(indice?.where).toBeUndefined();
      expect(indice?.unique).toBeFalsy();
      expect(migracion).toContain(
        'CREATE INDEX "idx_evaluaciones_riesgo_cita" ON "evaluaciones_riesgo" ("cita_id", "evaluada_en" DESC)',
      );
    });
  });

  describe('columnas', () => {
    it('evaluadaEn debería declarar timestamptz y no tener default (DT-46; la pone la app)', () => {
      expect(columna('evaluadaEn')?.options).toEqual(
        expect.objectContaining({ name: 'evaluada_en', type: 'timestamptz' }),
      );
      expect(columna('evaluadaEn')?.options.default).toBeUndefined();
    });

    it('motivos debería ser text[] con default vacío', () => {
      const opciones = columna('motivos')?.options;
      expect(opciones).toEqual(
        expect.objectContaining({ type: 'text', array: true }),
      );
      expect((opciones?.default as () => string)()).toBe("'{}'");
      expect(migracion).toContain(`"motivos" TEXT[] NOT NULL DEFAULT '{}'`);
    });

    it.each([
      ['nivel', 'nivel', 'varchar', 10],
      ['versionParametros', 'version_parametros', 'varchar', 20],
    ])('%s debería ser %s %s(%i)', (propiedad, nombre, tipo, largo) => {
      const opciones = columna(propiedad)?.options;
      expect(opciones?.type).toBe(tipo);
      expect(opciones?.length).toBe(largo);
      expect(opciones?.name ?? propiedad).toBe(nombre);
    });
  });

  describe('PK y FK con los nombres de la migración', () => {
    it('la PK y las dos FK (RESTRICT / CASCADE)', () => {
      // Arrange
      const unionDe = (propiedad: string) =>
        metadatos.joinColumns.find(
          (j) =>
            j.target === EvaluacionRiesgoOrmEntity &&
            j.propertyName === propiedad,
        );
      const relacionDe = (propiedad: string) =>
        metadatos.relations.find(
          (r) =>
            r.target === EvaluacionRiesgoOrmEntity &&
            r.propertyName === propiedad,
        );

      // Assert
      expect(columna('id')?.options.primaryKeyConstraintName).toBe(
        'PK_evaluaciones_riesgo',
      );
      expect(unionDe('tenant')?.foreignKeyConstraintName).toBe(
        'FK_evaluaciones_riesgo_tenant',
      );
      expect(unionDe('cita')?.foreignKeyConstraintName).toBe(
        'FK_evaluaciones_riesgo_cita',
      );
      // La FK a citas apunta a la entidad por nombre, sin importar su clase.
      expect(relacionDe('cita')?.type).toBe('CitaOrmEntity');
      for (const propiedad of ['tenant', 'cita']) {
        expect(relacionDe(propiedad)?.options).toEqual(
          expect.objectContaining({
            onDelete: 'RESTRICT',
            onUpdate: 'CASCADE',
          }),
        );
      }
      expect(migracion).toContain(
        'CONSTRAINT "PK_evaluaciones_riesgo" PRIMARY KEY ("id")',
      );
      expect(migracion).toContain(
        'CONSTRAINT "FK_evaluaciones_riesgo_tenant" FOREIGN KEY ("tenant_id") REFERENCES "tenants" ("id") ON DELETE RESTRICT ON UPDATE CASCADE',
      );
      expect(migracion).toContain(
        'CONSTRAINT "FK_evaluaciones_riesgo_cita" FOREIGN KEY ("cita_id") REFERENCES "citas" ("id") ON DELETE RESTRICT ON UPDATE CASCADE',
      );
    });
  });
});
