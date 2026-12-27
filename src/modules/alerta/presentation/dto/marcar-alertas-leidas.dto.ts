import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsUUID,
  registerDecorator,
  ValidateIf,
  ValidationArguments,
} from 'class-validator';

import { IsInstanteConZona } from '../../../../shared/presentation/is-instante-con-zona.decorator';

/** Ids como mucho por petición. */
export const MAXIMO_IDS_LEIDAS = 100;

/** El instante existe de verdad (`2026-W01` es ISO 8601 y `Date` no lo lee). */
function EsFechaReal(): PropertyDecorator {
  return (target: object, propiedad: string | symbol): void => {
    registerDecorator({
      name: 'esFechaReal',
      target: target.constructor,
      propertyName: propiedad as string,
      options: { message: '$property no es una fecha válida' },
      validator: {
        validate: (valor: unknown) =>
          typeof valor === 'string' && !Number.isNaN(Date.parse(valor)),
      },
    });
  };
}

function SinLaOtra(otra: 'ids' | 'hasta'): PropertyDecorator {
  return (target: object, propiedad: string | symbol): void => {
    registerDecorator({
      name: 'sinLaOtra',
      target: target.constructor,
      propertyName: propiedad as string,
      options: { message: 'Envía ids o hasta, no los dos' },
      validator: {
        validate: (_valor: unknown, args?: ValidationArguments) =>
          (args?.object as MarcarAlertasLeidasDto)[otra] === undefined,
      },
    });
  };
}

/**
 * Cuerpo de `POST /api/alertas/leidas` (US-05): `{ ids }` o `{ hasta }`,
 * exactamente uno. Sin ninguno, el 400 lo da `ids`.
 */
export class MarcarAlertasLeidasDto {
  @ValidateIf(
    (dto: MarcarAlertasLeidasDto) =>
      dto.ids !== undefined || dto.hasta === undefined,
  )
  @SinLaOtra('hasta')
  @IsArray({ message: 'Envía ids (una lista) o hasta (un instante)' })
  @ArrayMinSize(1)
  @ArrayMaxSize(MAXIMO_IDS_LEIDAS)
  @IsUUID(undefined, { each: true })
  ids?: string[];

  /** La `ocurridaEn` de la última que se ve; marca también esa. */
  @ValidateIf((dto: MarcarAlertasLeidasDto) => dto.hasta !== undefined)
  @IsInstanteConZona()
  @EsFechaReal()
  hasta?: string;
}
