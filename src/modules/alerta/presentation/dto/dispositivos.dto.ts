import type { ClavePush } from '../../application/dispositivos.service';
import type { Dispositivo } from '../../domain/dispositivo';

/** Respuesta de `GET /api/alertas/dispositivos/clave`. */
export class ClavePushDto {
  activo: boolean;
  clavePublica: string | null;

  static desde({ activo, clavePublica }: ClavePush): ClavePushDto {
    const dto = new ClavePushDto();
    dto.activo = activo;
    dto.clavePublica = clavePublica;
    return dto;
  }
}

/** Un dispositivo del usuario. Nunca el `endpoint` ni las claves. */
export class DispositivoDto {
  id: string;
  nombre: string;
  verificadoEn: Date;

  /** Copia campo por campo: nada que no esté aquí sale por la API. */
  static desde({ id, nombre, verificadoEn }: Dispositivo): DispositivoDto {
    const dto = new DispositivoDto();
    dto.id = id;
    dto.nombre = nombre;
    dto.verificadoEn = verificadoEn;
    return dto;
  }
}

/** Respuesta de `GET /api/alertas/dispositivos`. */
export class DispositivosDto {
  dispositivos: DispositivoDto[];

  static desde(dispositivos: readonly Dispositivo[]): DispositivosDto {
    const dto = new DispositivosDto();
    dto.dispositivos = dispositivos.map((d) => DispositivoDto.desde(d));
    return dto;
  }
}
