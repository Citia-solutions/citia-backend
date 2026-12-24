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
import type { TramosDia } from '../../domain/horario-atencion';

/** El mismo CHECK que la migración 1750000025000. */
export const CHECK_TRAMOS = `jsonb_typeof("tramos") = 'array'`;

/**
 * Fila de `horarios_atencion_fechas` (ADR-18): una fecha con horario propio.
 * Esquema real: migración 1750000025000. Única, CHECK y FKs se declaran también
 * aquí para que un esquema creado con `synchronize` (tests) quede igual.
 *
 * El adaptador usa SQL explícito: esta clase registra la tabla y su forma.
 */
@Entity('horarios_atencion_fechas')
@Unique('uq_horarios_atencion_fechas_tenant_usuario_fecha', [
  'tenantId',
  'usuarioId',
  'fecha',
])
@Check('CHK_horarios_atencion_fechas_tramos', CHECK_TRAMOS)
export class HorarioAtencionFechaOrmEntity {
  @PrimaryGeneratedColumn('uuid', {
    primaryKeyConstraintName: 'PK_horarios_atencion_fechas',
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
    foreignKeyConstraintName: 'FK_horarios_atencion_fechas_tenant',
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
    foreignKeyConstraintName: 'FK_horarios_atencion_fechas_usuario',
  })
  usuario?: UsuarioOrmEntity;

  /** Fecha de calendario `YYYY-MM-DD`, sin hora ni zona. */
  @Column({ type: 'date' })
  fecha: string;

  /** Vacío = ese día no atiende. */
  @Column({ type: 'jsonb' })
  tramos: TramosDia;

  @CreateDateColumn({ name: 'creado_en', type: 'timestamptz' })
  creadoEn: Date;

  @UpdateDateColumn({ name: 'actualizado_en', type: 'timestamptz' })
  actualizadoEn: Date;
}
