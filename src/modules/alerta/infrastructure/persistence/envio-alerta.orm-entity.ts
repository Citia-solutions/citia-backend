import {
  Check,
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
  Unique,
  UpdateDateColumn,
} from 'typeorm';

import { CanalAlerta, EstadoEnvioAlerta } from '../../domain/envio-alerta';
import { AlertaOrmEntity } from './alerta.orm-entity';
import { DispositivoAlertaOrmEntity } from './dispositivo-alerta.orm-entity';

const lista = (valores: readonly string[]): string =>
  valores.map((valor) => `'${valor}'`).join(', ');

/**
 * Fila de `alertas_envios` (US-05, ADR-19 §4): el trabajo de enviar un aviso.
 * Esquema real: migración 1750000027000; que `synchronize` (tests) deje lo mismo
 * lo comprueba `migraciones-us05.integration.spec.ts`.
 *
 * El adaptador usa SQL explícito: esta clase registra la tabla y su forma.
 */
@Entity('alertas_envios')
@Unique('uq_alertas_envios_dispositivo', ['alertaId', 'dispositivoId'])
@Index('uq_alertas_envios_correo', ['alertaId'], {
  unique: true,
  where: `"canal" = '${CanalAlerta.CORREO}'`,
})
@Index('idx_alertas_envios_pendientes', ['canal', 'proximoIntentoEn'], {
  where: `"estado" = '${EstadoEnvioAlerta.PENDIENTE}'`,
})
@Index('idx_alertas_envios_dispositivo', ['dispositivoId'])
@Check(
  'CHK_alertas_envios_canal',
  `"canal" IN (${lista(Object.values(CanalAlerta))})`,
)
@Check(
  'CHK_alertas_envios_estado',
  `"estado" IN (${lista(Object.values(EstadoEnvioAlerta))})`,
)
@Check(
  'CHK_alertas_envios_proximo_intento',
  `"estado" <> '${EstadoEnvioAlerta.PENDIENTE}' OR "proximo_intento_en" IS NOT NULL`,
)
export class EnvioAlertaOrmEntity {
  /** Viaja en el aviso: es lo que recibe la ruta pública del acuse. */
  @PrimaryGeneratedColumn('uuid', {
    primaryKeyConstraintName: 'PK_alertas_envios',
  })
  id: string;

  @Column({ name: 'alerta_id', type: 'uuid' })
  alertaId: string;

  @ManyToOne(() => AlertaOrmEntity, {
    onDelete: 'CASCADE',
    onUpdate: 'CASCADE',
  })
  @JoinColumn({
    name: 'alerta_id',
    foreignKeyConstraintName: 'FK_alertas_envios_alerta',
  })
  alerta?: AlertaOrmEntity;

  @Column({ type: 'varchar', length: 10 })
  canal: CanalAlerta;

  /** `null` en un correo, o si el dispositivo se borró después. */
  @Column({ name: 'dispositivo_id', type: 'uuid', nullable: true })
  dispositivoId: string | null;

  @ManyToOne(() => DispositivoAlertaOrmEntity, {
    onDelete: 'SET NULL',
    onUpdate: 'CASCADE',
  })
  @JoinColumn({
    name: 'dispositivo_id',
    foreignKeyConstraintName: 'FK_alertas_envios_dispositivo',
  })
  dispositivo?: DispositivoAlertaOrmEntity | null;

  @Column({
    type: 'varchar',
    length: 20,
    default: EstadoEnvioAlerta.PENDIENTE,
  })
  estado: EstadoEnvioAlerta;

  @Column({ type: 'int', default: 0 })
  intentos: number;

  @Column({ name: 'proximo_intento_en', type: 'timestamptz', nullable: true })
  proximoIntentoEn: Date | null;

  /** Solo un código, nunca un mensaje. Lo recorta el adaptador. */
  @Column({
    name: 'ultimo_error',
    type: 'varchar',
    length: 64,
    nullable: true,
  })
  ultimoError: string | null;

  /** El acuse del dispositivo: lo único que prueba que llegó. */
  @Column({ name: 'recibido_en', type: 'timestamptz', nullable: true })
  recibidoEn: Date | null;

  @CreateDateColumn({ name: 'creado_en', type: 'timestamptz' })
  creadoEn: Date;

  @UpdateDateColumn({ name: 'actualizado_en', type: 'timestamptz' })
  actualizadoEn: Date;
}
