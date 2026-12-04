import { IsIn, IsOptional, IsString, MaxLength } from 'class-validator';

import { DESENLACES } from '../../domain/correccion-cierre';
import type { Desenlace } from '../../domain/correccion-cierre';

/**
 * Cuerpo de `PATCH /citas/:id/corregir-cierre` (US-08, DT-48). `desenlace` es
 * lo que elige el profesional (*Asistió* / *No asistió*); el estado real de
 * "No asistió" lo decide el dominio.
 */
export class CorregirCierreDto {
  @IsIn(DESENLACES, {
    message: 'desenlace debe ser "asistio" o "no_asistio"',
  })
  desenlace: Desenlace;

  // Mismo tope que `MotivoCitaDto`: queda para siempre en la bitácora.
  @IsOptional()
  @IsString()
  @MaxLength(300)
  motivo?: string;
}
