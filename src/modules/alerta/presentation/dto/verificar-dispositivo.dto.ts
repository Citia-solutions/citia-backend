import { Transform, TransformFnParams, Type } from 'class-transformer';
import {
  IsDefined,
  IsObject,
  IsString,
  Length,
  Matches,
  ValidateNested,
} from 'class-validator';

export const LARGO_MAXIMO_NOMBRE_DISPOSITIVO = 60;

/** 65 bytes (P-256 sin comprimir) y 16 bytes, en base64url sin relleno. */
const CLAVE_P256DH = /^[A-Za-z0-9_-]{87}$/;
const CLAVE_AUTH = /^[A-Za-z0-9_-]{22}$/;

/** Las claves que entrega el navegador. Los errores nunca las repiten. */
export class ClavesDispositivoDto {
  @Matches(CLAVE_P256DH, { message: 'p256dh debe ser base64url de 65 bytes' })
  p256dh: string;

  @Matches(CLAVE_AUTH, { message: 'auth debe ser base64url de 16 bytes' })
  auth: string;
}

/**
 * Cuerpo de `POST /api/alertas/dispositivos` (US-05). Que el `endpoint` sea de
 * un servicio conocido lo revisa el servicio, con la lista del dominio.
 */
export class VerificarDispositivoDto {
  @IsString()
  endpoint: string;

  @IsDefined()
  @IsObject()
  @ValidateNested()
  @Type(() => ClavesDispositivoDto)
  claves: ClavesDispositivoDto;

  /** Legible, lo arma el frontend: "Chrome en Windows". Se recorta antes de validar. */
  @Transform(({ value }: TransformFnParams): unknown =>
    typeof value === 'string' ? value.trim() : value,
  )
  @IsString()
  @Length(1, LARGO_MAXIMO_NOMBRE_DISPOSITIVO)
  nombre: string;
}
