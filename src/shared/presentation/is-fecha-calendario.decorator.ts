import { IsISO8601, Matches, ValidationOptions } from 'class-validator';

// Año 20xx: una fecha como `0000-01-01` es ISO válida, pero PostgreSQL no la
// admite en una columna `date` y saldría un 500 en vez de un 400.
const FECHA = /^20\d{2}-\d{2}-\d{2}$/;

/**
 * Fecha de calendario `YYYY-MM-DD` que existe (rechaza `2026-02-30`), sin hora
 * ni zona, entre 2000 y 2099.
 */
export function IsFechaCalendario(
  opciones?: ValidationOptions,
): PropertyDecorator {
  const conForma = Matches(FECHA, {
    message: '$property debe tener el formato YYYY-MM-DD',
    ...opciones,
  });
  const existe = IsISO8601(
    { strict: true },
    { message: '$property debe ser una fecha que exista', ...opciones },
  );
  return (target: object, propiedad: string | symbol): void => {
    conForma(target, propiedad);
    existe(target, propiedad);
  };
}
