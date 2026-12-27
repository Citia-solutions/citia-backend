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
} from 'typeorm';

import { CitaOrmEntity } from '../../../cita/infrastructure/persistence/cita.orm-entity';
import { SolicitudCitaOrmEntity } from '../../../solicitud/infrastructure/persistence/solicitud-cita.orm-entity';
import { TenantOrmEntity } from '../../../tenant/infrastructure/persistence/tenant.orm-entity';
import { UsuarioOrmEntity } from '../../../usuario/infrastructure/persistence/usuario.orm-entity';
import { TipoAlerta } from '../../domain/alerta';

const lista = (valores: readonly string[]): string =>
  valores.map((valor) => `'${valor}'`).join(', ');

/** Los mismos CHECK que la migración 1750000026000, con el vocabulario del dominio. */
const CHECK_TIPO = `"tipo" IN (${lista(Object.values(TipoAlerta))})`;
const CHECK_REFERENCIAS = [
  `("tipo" = '${TipoAlerta.SOLICITUD_RECIBIDA}' OR "cita_id" IS NOT NULL)`,
  `("tipo" NOT IN (${lista([TipoAlerta.OTRA_HORA_SOLICITADA, TipoAlerta.SOLICITUD_RECIBIDA])}) OR "solicitud_id" IS NOT NULL)`,
  `("tipo" <> '${TipoAlerta.CITA_RIESGO_ALTO}' OR "inicio_cita" IS NOT NULL)`,
].join(' AND ');

/**
 * Fila de `alertas` (US-05, ADR-19). Esquema real: migración 1750000026000.
 *
 * Únicas, índices, CHECK y FKs se declaran también aquí para que un esquema
 * creado con `synchronize` (tests) quede igual; lo comprueba
 * `migraciones-us05.integration.spec.ts`. Única diferencia: `@Index` no admite
 * orden por columna, así que ahí el historial queda ascendente (se recorre al
 * revés y devuelve lo mismo).
 *
 * El adaptador usa SQL explícito: esta clase registra la tabla y su forma.
 */
@Entity('alertas')
@Unique('uq_alertas_usuario_evento', ['usuarioId', 'eventoId'])
@Index('uq_alertas_riesgo_alto', ['usuarioId', 'citaId', 'inicioCita'], {
  unique: true,
  where: `"tipo" = '${TipoAlerta.CITA_RIESGO_ALTO}'`,
})
@Index('idx_alertas_usuario_ocurrida', ['usuarioId', 'ocurridaEn', 'id'])
@Index('idx_alertas_no_leidas', ['usuarioId', 'ocurridaEn', 'id'], {
  where: `"leida_en" IS NULL`,
})
@Index('idx_alertas_creada', ['creadaEn'])
@Check('CHK_alertas_tipo', CHECK_TIPO)
@Check('CHK_alertas_referencias', CHECK_REFERENCIAS)
export class AlertaOrmEntity {
  @PrimaryGeneratedColumn('uuid', { primaryKeyConstraintName: 'PK_alertas' })
  id: string;

  @Column({ name: 'tenant_id', type: 'uuid' })
  tenantId: string;

  @ManyToOne(() => TenantOrmEntity, {
    onDelete: 'RESTRICT',
    onUpdate: 'CASCADE',
  })
  @JoinColumn({
    name: 'tenant_id',
    foreignKeyConstraintName: 'FK_alertas_tenant',
  })
  tenant?: TenantOrmEntity;

  /** El destinatario. */
  @Column({ name: 'usuario_id', type: 'uuid' })
  usuarioId: string;

  @ManyToOne(() => UsuarioOrmEntity, {
    onDelete: 'RESTRICT',
    onUpdate: 'CASCADE',
  })
  @JoinColumn({
    name: 'usuario_id',
    foreignKeyConstraintName: 'FK_alertas_usuario',
  })
  usuario?: UsuarioOrmEntity;

  @Column({ type: 'varchar', length: 30 })
  tipo: TipoAlerta;

  /** `eventos_salida.id`. Sin FK: el outbox se purga a los 14 días. */
  @Column({ name: 'evento_id', type: 'uuid' })
  eventoId: string;

  @Column({ name: 'cita_id', type: 'uuid', nullable: true })
  citaId: string | null;

  @ManyToOne(() => CitaOrmEntity, {
    onDelete: 'RESTRICT',
    onUpdate: 'CASCADE',
  })
  @JoinColumn({ name: 'cita_id', foreignKeyConstraintName: 'FK_alertas_cita' })
  cita?: CitaOrmEntity | null;

  @Column({ name: 'solicitud_id', type: 'uuid', nullable: true })
  solicitudId: string | null;

  @ManyToOne(() => SolicitudCitaOrmEntity, {
    onDelete: 'RESTRICT',
    onUpdate: 'CASCADE',
  })
  @JoinColumn({
    name: 'solicitud_id',
    foreignKeyConstraintName: 'FK_alertas_solicitud',
  })
  solicitud?: SolicitudCitaOrmEntity | null;

  /** La hora de la cita cuando ocurrió el hecho. */
  @Column({ name: 'inicio_cita', type: 'timestamptz', nullable: true })
  inicioCita: Date | null;

  @Column({ name: 'ocurrida_en', type: 'timestamptz' })
  ocurridaEn: Date;

  @Column({ name: 'leida_en', type: 'timestamptz', nullable: true })
  leidaEn: Date | null;

  @CreateDateColumn({ name: 'creada_en', type: 'timestamptz' })
  creadaEn: Date;
}
