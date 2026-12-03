import { Type } from 'class-transformer';
import { IsInt, IsOptional, Max, Min } from 'class-validator';

/** Tope de `pagina` (US-08, F4): 10.000 páginas de 20 = 200.000 citas. */
export const PAGINA_MAXIMA = 10_000;

const MENSAJE_PAGINA = `pagina debe ser un entero entre 1 y ${PAGINA_MAXIMA}`;

/** Query de `GET /pacientes/:id/citas?pagina` (US-08). Ausente → 1. */
export class ListarCitasPacienteQueryDto {
  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: MENSAJE_PAGINA })
  @Min(1, { message: MENSAJE_PAGINA })
  @Max(PAGINA_MAXIMA, { message: MENSAJE_PAGINA })
  pagina?: number;
}
