import {
  ActorCambio,
  PedidoPor,
  TipoCambio,
} from '../../domain/cambio-cita.entity';
import { EstadoCita } from '../../domain/cita.entity';

/**
 * Un cambio de la bitácora tal como lo expone `GET /citas/:id/historial`
 * (US-08, F7). NO trae `tenantId`, `actorId` ni `citaId`: quién hizo el
 * cambio se dice solo por su tipo (`actorTipo`).
 */
export class CambioCitaDto {
  id: string;
  tipo: TipoCambio;
  estadoAnterior: EstadoCita | null;
  estadoNuevo: EstadoCita | null;
  inicioAnterior: Date | null;
  inicioNuevo: Date | null;
  motivo: string | null;
  // 'profesional' | 'paciente' | 'sistema'.
  actorTipo: ActorCambio;
  // Quién pidió una cancelación o un reagendamiento (US-07.01); `null` = sin
  // dato (cuenta como del profesional).
  pedidoPor: PedidoPor | null;
  // `true` si la fila es la corrección de un cierre (US-08): su
  // `estadoAnterior` es `asistio`, `no_asistio` o `ghosting`.
  correccion: boolean;
  ocurridoEn: Date;

  constructor(partial: CambioCitaDto) {
    Object.assign(this, partial);
  }
}
