import { Type } from 'class-transformer';
import {
  IsIn,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
} from 'class-validator';

import {
  LIMITE_ALERTAS_DEFECTO,
  LIMITE_ALERTAS_MAXIMO,
} from '../../application/alertas.service';

export const ESTADOS_LISTADO_ALERTAS = ['todas', 'no_leidas'] as const;
export type EstadoListadoAlertas = (typeof ESTADOS_LISTADO_ALERTAS)[number];

const MENSAJE_LIMITE = `limite debe ser un entero entre 1 y ${LIMITE_ALERTAS_MAXIMO}`;

/** Query de `GET /api/alertas` (US-05). */
export class ListarAlertasQueryDto {
  @IsOptional()
  @IsIn(ESTADOS_LISTADO_ALERTAS, {
    message: 'estado debe ser todas o no_leidas',
  })
  estado: EstadoListadoAlertas = 'todas';

  /** El `siguienteCursor` de la página anterior; el servicio lo valida. */
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  @MaxLength(200)
  cursor?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: MENSAJE_LIMITE })
  @Min(1, { message: MENSAJE_LIMITE })
  @Max(LIMITE_ALERTAS_MAXIMO, { message: MENSAJE_LIMITE })
  limite: number = LIMITE_ALERTAS_DEFECTO;
}
