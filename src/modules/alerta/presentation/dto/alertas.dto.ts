import type { ResumenAlertas } from '../../domain/alerta.repository';
import type { TipoAlerta } from '../../domain/alerta';
import type {
  AlertaConNombre,
  PaginaAlertas,
} from '../../application/alertas.service';

/** Una alerta (US-05). El texto lo pone el frontend a partir del tipo. */
export class AlertaDto {
  id: string;
  tipo: TipoAlerta;
  ocurridaEn: Date;
  leidaEn: Date | null;
  citaId: string | null;
  solicitudId: string | null;
  /** La hora que tenía la cita cuando ocurrió. */
  inicioCita: Date | null;
  /** Siempre `null` en `cita_riesgo_alto`. */
  pacienteNombre: string | null;

  /** Copia campo por campo: nada que no esté aquí sale por la API. */
  static desde({ alerta, pacienteNombre }: AlertaConNombre): AlertaDto {
    const dto = new AlertaDto();
    dto.id = alerta.id;
    dto.tipo = alerta.tipo;
    dto.ocurridaEn = alerta.ocurridaEn;
    dto.leidaEn = alerta.leidaEn;
    dto.citaId = alerta.citaId;
    dto.solicitudId = alerta.solicitudId;
    dto.inicioCita = alerta.inicioCita;
    dto.pacienteNombre = pacienteNombre;
    return dto;
  }
}

/** Respuesta de `GET /api/alertas`. */
export class PaginaAlertasDto {
  alertas: AlertaDto[];
  siguienteCursor: string | null;

  static desde(pagina: PaginaAlertas): PaginaAlertasDto {
    const dto = new PaginaAlertasDto();
    dto.alertas = pagina.alertas.map((a) => AlertaDto.desde(a));
    dto.siguienteCursor = pagina.siguienteCursor;
    return dto;
  }
}

/** Respuesta de `GET /api/alertas/resumen`. */
export class ResumenAlertasDto {
  noLeidas: number;
  ultimaEn: Date | null;
  /** La más reciente sin leer de los tipos que suenan (`TIPOS_CON_AVISO`). */
  ultimoAvisoEn: Date | null;

  static desde({
    noLeidas,
    ultimaEn,
    ultimoAvisoEn,
  }: ResumenAlertas): ResumenAlertasDto {
    const dto = new ResumenAlertasDto();
    dto.noLeidas = noLeidas;
    dto.ultimaEn = ultimaEn;
    dto.ultimoAvisoEn = ultimoAvisoEn;
    return dto;
  }
}

/** Respuesta de `POST /api/alertas/leidas`. */
export class AlertasLeidasDto {
  noLeidas: number;

  static desde({ noLeidas }: { noLeidas: number }): AlertasLeidasDto {
    const dto = new AlertasLeidasDto();
    dto.noLeidas = noLeidas;
    return dto;
  }
}
