import {
  diasCalendarioInclusivos,
  sumarDiasAFecha,
} from '../../../shared/domain/timezone';
import { RangoFechas } from '../domain/horario-atencion.repository';
import { RangoHorarioInvalidoError } from './rango-horario-invalido.error';

/** Tope de las consultas por rango: cuatro meses, inclusivos. */
export const MAX_DIAS_CONSULTA = 124;

/** Rango sin fechas guardadas: para quien solo necesita la semana habitual. */
export const SIN_FECHAS: RangoFechas = {
  desde: '2000-01-01',
  hasta: '2000-01-01',
};

/**
 * Las fechas `YYYY-MM-DD` de `[desde, hasta]`, en orden.
 *
 * @throws RangoHorarioInvalidoError si está al revés o pasa del tope.
 */
export function fechasDelRango(desde: string, hasta: string): string[] {
  const dias = diasCalendarioInclusivos(desde, hasta);
  if (dias < 1) {
    throw new RangoHorarioInvalidoError(
      'El parámetro "hasta" debe ser igual o posterior a "desde"',
    );
  }
  if (dias > MAX_DIAS_CONSULTA) {
    throw new RangoHorarioInvalidoError(
      `El rango máximo es de ${MAX_DIAS_CONSULTA} días`,
    );
  }
  return Array.from({ length: dias }, (_, i) => sumarDiasAFecha(desde, i));
}
