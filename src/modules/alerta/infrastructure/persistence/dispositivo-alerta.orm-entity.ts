import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
  Unique,
} from 'typeorm';

import { TenantOrmEntity } from '../../../tenant/infrastructure/persistence/tenant.orm-entity';
import { UsuarioOrmEntity } from '../../../usuario/infrastructure/persistence/usuario.orm-entity';
import { LARGO_MAXIMO_ENDPOINT } from '../../domain/dispositivo';

/**
 * Fila de `alertas_dispositivos` (US-05, ADR-19 §4). Esquema real: migración
 * 1750000027000; que `synchronize` (tests) deje lo mismo lo comprueba
 * `migraciones-us05.integration.spec.ts`.
 *
 * `endpoint` y las claves permiten escribirle al dispositivo: nunca a un log ni
 * a una respuesta. El adaptador usa SQL explícito: esta clase registra la tabla
 * y su forma.
 */
@Entity('alertas_dispositivos')
@Unique('uq_alertas_dispositivos_endpoint', ['endpoint'])
@Index('idx_alertas_dispositivos_usuario', ['usuarioId', 'verificadoEn'])
export class DispositivoAlertaOrmEntity {
  @PrimaryGeneratedColumn('uuid', {
    primaryKeyConstraintName: 'PK_alertas_dispositivos',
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
    foreignKeyConstraintName: 'FK_alertas_dispositivos_tenant',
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
    foreignKeyConstraintName: 'FK_alertas_dispositivos_usuario',
  })
  usuario?: UsuarioOrmEntity;

  @Column({ type: 'varchar', length: LARGO_MAXIMO_ENDPOINT })
  endpoint: string;

  @Column({ name: 'clave_p256dh', type: 'varchar', length: 255 })
  claveP256dh: string;

  @Column({ name: 'clave_auth', type: 'varchar', length: 255 })
  claveAuth: string;

  @Column({ type: 'varchar', length: 60 })
  nombre: string;

  @Column({ name: 'verificado_en', type: 'timestamptz' })
  verificadoEn: Date;

  @CreateDateColumn({ name: 'creado_en', type: 'timestamptz' })
  creadoEn: Date;
}
