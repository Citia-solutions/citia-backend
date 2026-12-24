import {
  Check,
  Column,
  CreateDateColumn,
  Entity,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
  Unique,
  UpdateDateColumn,
} from 'typeorm';

import { TenantOrmEntity } from '../../../tenant/infrastructure/persistence/tenant.orm-entity';
import { UsuarioOrmEntity } from '../../../usuario/infrastructure/persistence/usuario.orm-entity';
import type { SemanaHabitual } from '../../domain/horario-atencion';

/** El mismo CHECK que la migración 1750000025000. */
export const CHECK_SEMANA = `CASE WHEN jsonb_typeof("semana") = 'array' THEN jsonb_array_length("semana") = 7 ELSE false END`;

/**
 * Fila de `horarios_atencion` (ADR-18): la semana habitual de un profesional.
 * Esquema real: migración 1750000025000. Única, CHECK y FKs se declaran también
 * aquí para que un esquema creado con `synchronize` (tests) quede igual.
 *
 * El adaptador usa SQL explícito: esta clase registra la tabla y su forma.
 */
@Entity('horarios_atencion')
@Unique('uq_horarios_atencion_tenant_usuario', ['tenantId', 'usuarioId'])
@Check('CHK_horarios_atencion_semana', CHECK_SEMANA)
export class HorarioAtencionOrmEntity {
  @PrimaryGeneratedColumn('uuid', {
    primaryKeyConstraintName: 'PK_horarios_atencion',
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
    foreignKeyConstraintName: 'FK_horarios_atencion_tenant',
  })
  tenant?: TenantOrmEntity;

  @Column({ name: 'usuario_id', type: 'uuid' })
  usuarioId: string;

  @ManyToOne(() => UsuarioOrmEntity, {
    onDelete: 'RESTRICT',
    onUpdate: 'CASCADE',
  })
  @JoinColumn({
    name: 'usuario_id',
    foreignKeyConstraintName: 'FK_horarios_atencion_usuario',
  })
  usuario?: UsuarioOrmEntity;

  /** 7 días, lunes primero. */
  @Column({ type: 'jsonb' })
  semana: SemanaHabitual;

  @CreateDateColumn({ name: 'creado_en', type: 'timestamptz' })
  creadoEn: Date;

  @UpdateDateColumn({ name: 'actualizado_en', type: 'timestamptz' })
  actualizadoEn: Date;
}
