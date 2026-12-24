import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { getMetadataArgsStorage } from 'typeorm';

import {
  CHECK_TRAMOS,
  HorarioAtencionFechaOrmEntity,
} from './horario-atencion-fecha.orm-entity';
import {
  CHECK_SEMANA,
  HorarioAtencionOrmEntity,
} from './horario-atencion.orm-entity';

/**
 * Las entidades (esquemas con `synchronize` en tests) deben declarar las mismas
 * restricciones que la migración 1750000025000, escrita a mano. Si alguien
 * cambia uno de los dos lados, esto falla.
 */
describe('Entidades ORM de horario', () => {
  const migracion = readFileSync(
    join(
      __dirname,
      '../../../../database/migrations/1750000025000-CreateHorariosAtencion.ts',
    ),
    'utf8',
  );
  const metadatos = getMetadataArgsStorage();

  describe.each([
    {
      entidad: HorarioAtencionOrmEntity,
      tabla: 'horarios_atencion',
      unica: 'uq_horarios_atencion_tenant_usuario',
      propiedades: ['tenantId', 'usuarioId'],
      columnas: '"tenant_id", "usuario_id"',
      check: 'CHK_horarios_atencion_semana',
      expresion: CHECK_SEMANA,
    },
    {
      entidad: HorarioAtencionFechaOrmEntity,
      tabla: 'horarios_atencion_fechas',
      unica: 'uq_horarios_atencion_fechas_tenant_usuario_fecha',
      propiedades: ['tenantId', 'usuarioId', 'fecha'],
      columnas: '"tenant_id", "usuario_id", "fecha"',
      check: 'CHK_horarios_atencion_fechas_tramos',
      expresion: CHECK_TRAMOS,
    },
  ])('$tabla', (caso) => {
    const columna = (propiedad: string) =>
      metadatos.columns.find(
        (c) => c.target === caso.entidad && c.propertyName === propiedad,
      );

    it('debería mapear la tabla de la migración, con su PK', () => {
      expect(
        metadatos.tables.find((t) => t.target === caso.entidad)?.name,
      ).toBe(caso.tabla);
      expect(migracion).toContain(`CREATE TABLE "${caso.tabla}"`);
      expect(columna('id')?.options.primaryKeyConstraintName).toBe(
        `PK_${caso.tabla}`,
      );
      expect(migracion).toContain(
        `CONSTRAINT "PK_${caso.tabla}" PRIMARY KEY ("id")`,
      );
    });

    it('debería declarar la misma única', () => {
      const unicas = metadatos.uniques.filter((u) => u.target === caso.entidad);
      expect(unicas).toHaveLength(1);
      expect(unicas[0]).toMatchObject({
        name: caso.unica,
        columns: caso.propiedades,
      });
      expect(migracion).toContain(
        `CONSTRAINT "${caso.unica}" UNIQUE (${caso.columnas})`,
      );
    });

    it('debería declarar el mismo CHECK', () => {
      const checks = metadatos.checks.filter((c) => c.target === caso.entidad);
      expect(checks).toHaveLength(1);
      expect(checks[0]).toMatchObject({
        name: caso.check,
        expression: caso.expresion,
      });
      expect(migracion).toContain(
        `CONSTRAINT "${caso.check}" CHECK (${caso.expresion})`,
      );
    });

    it.each([
      ['tenant', 'tenant_id', 'tenants'],
      ['usuario', 'usuario_id', 'usuarios'],
    ])('debería declarar la misma FK a %s', (propiedad, nombre, referida) => {
      const union = metadatos.joinColumns.find(
        (j) => j.target === caso.entidad && j.propertyName === propiedad,
      );
      const relacion = metadatos.relations.find(
        (r) => r.target === caso.entidad && r.propertyName === propiedad,
      );
      const fk = `FK_${caso.tabla}_${propiedad}`;
      expect(union?.foreignKeyConstraintName).toBe(fk);
      expect(relacion?.options).toMatchObject({
        onDelete: 'RESTRICT',
        onUpdate: 'CASCADE',
      });
      expect(migracion).toContain(
        `CONSTRAINT "${fk}" FOREIGN KEY ("${nombre}") REFERENCES "${referida}" ("id") ON DELETE RESTRICT ON UPDATE CASCADE`,
      );
    });

    it('las marcas de tiempo deberían ser timestamptz (DT-46)', () => {
      expect(columna('creadoEn')?.options.type).toBe('timestamptz');
      expect(columna('actualizadoEn')?.options.type).toBe('timestamptz');
    });
  });
});
