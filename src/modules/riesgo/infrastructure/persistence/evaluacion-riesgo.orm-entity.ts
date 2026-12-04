import {
  Check,
  Column,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
} from 'typeorm';

import { TenantOrmEntity } from '../../../tenant/infrastructure/persistence/tenant.orm-entity';
import { NIVELES_RIESGO } from '../../domain/regla-riesgo';

const lista = (valores: readonly string[]): string =>
  valores.map((valor) => `'${valor}'`).join(', ');

/** Los mismos CHECK que la migración 1750000024000, con el vocabulario del dominio. */
export const CHECKS_EVALUACIONES_RIESGO = {
  CHK_evaluaciones_riesgo_nivel: `"nivel" IN (${lista(NIVELES_RIESGO)})`,
  CHK_evaluaciones_riesgo_puntos: `"puntos" BETWEEN -20 AND 20`,
} as const;

/** La última foto de cada cita (`ultimosNiveles`). */
export const INDICE_ULTIMA_EVALUACION = 'idx_evaluaciones_riesgo_cita';

/**
 * Fila de `evaluaciones_riesgo` (US-07.02, ADR-14 E5). Esquema real: migración
 * 1750000024000.
 *
 * CHECK, índice, FK y los nombres de la PK y las FK se declaran también aquí
 * para que un esquema creado con `synchronize` (BD efímera de tests) quede
 * igual que el de la migración. Fechas `timestamptz` declaradas (DT-46).
 * Única diferencia: el decorador `@Index` no admite orden por columna, así
 * que con `synchronize` el índice queda (`cita_id`, `evaluada_en`) ASC en vez
 * de `evaluada_en DESC`; la consulta es la misma y devuelve lo mismo.
 *
 * La FK a `citas` apunta a la entidad **por nombre** (`'CitaOrmEntity'`), sin
 * importar su clase: `CitaOrmEntity` importa la entidad de las personas
 * atendidas, y nada de `riesgo` puede depender de ese módulo, ni de paso
 * (ADR-14 decisión 7 y E8). Donde se use `synchronize`, `CitaOrmEntity` tiene
 * que estar registrada (siempre lo está: `citas` es de `cita`).
 *
 * El adaptador (`TypeOrmEvaluacionesRiesgoRepository`) escribe y lee con SQL
 * explícito: esta clase registra la tabla y su forma, no se usa con `save()`.
 * Solo inserción.
 */
@Entity('evaluaciones_riesgo')
@Index(INDICE_ULTIMA_EVALUACION, ['citaId', 'evaluadaEn'])
@Check(
  'CHK_evaluaciones_riesgo_nivel',
  CHECKS_EVALUACIONES_RIESGO.CHK_evaluaciones_riesgo_nivel,
)
@Check(
  'CHK_evaluaciones_riesgo_puntos',
  CHECKS_EVALUACIONES_RIESGO.CHK_evaluaciones_riesgo_puntos,
)
export class EvaluacionRiesgoOrmEntity {
  @PrimaryGeneratedColumn('uuid', {
    primaryKeyConstraintName: 'PK_evaluaciones_riesgo',
  })
  id: string;

  @Column({ name: 'tenant_id', type: 'uuid' })
  tenantId: string;

  @ManyToOne(() => TenantOrmEntity, {
    onDelete: 'RESTRICT',
    onUpdate: 'CASCADE',
  })
  @JoinColumn({
    name: 'tenant_id',
    foreignKeyConstraintName: 'FK_evaluaciones_riesgo_tenant',
  })
  tenant?: TenantOrmEntity;

  @Column({ name: 'cita_id', type: 'uuid' })
  citaId: string;

  // Por nombre, sin importar la clase (ver arriba).
  @ManyToOne('CitaOrmEntity', {
    onDelete: 'RESTRICT',
    onUpdate: 'CASCADE',
  })
  @JoinColumn({
    name: 'cita_id',
    foreignKeyConstraintName: 'FK_evaluaciones_riesgo_cita',
  })
  cita?: unknown;

  @Column({ type: 'varchar', length: 10 })
  nivel: string;

  @Column({ type: 'int' })
  puntos: number;

  @Column({ type: 'text', array: true, default: () => "'{}'" })
  motivos: string[];

  @Column({ name: 'version_parametros', type: 'varchar', length: 20 })
  versionParametros: string;

  // El reloj de la aplicación (sin DEFAULT).
  @Column({ name: 'evaluada_en', type: 'timestamptz' })
  evaluadaEn: Date;
}
