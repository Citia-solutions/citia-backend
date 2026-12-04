import type {
  ResultadoRiesgoCitas,
  RiesgoCita,
} from '../../application/consultar-riesgo.service';
import type { MotivoRiesgo, NivelRiesgo } from '../../domain/regla-riesgo';
import type { SugerenciaRiesgo } from '../../domain/sugerencia';

/**
 * El riesgo de una cita (US-07.02). **Sin puntos** (ADR-14 §5.g) y **sin
 * datos del paciente** (plan R5): el frontend cruza por `citaId` con la agenda
 * (`GET /api/citas?desde&hasta`). Motivos y sugerencia son códigos; el texto
 * lo pone el frontend, siempre sobre la cita ("citas en riesgo").
 */
export class RiesgoCitaDto {
  citaId: string;
  inicio: Date;
  nivel: NivelRiesgo;
  /** En el orden de las reglas. Puede ir vacío (nivel `bajo`). */
  motivos: MotivoRiesgo[];
  /** `null` en `bajo`. */
  sugerencia: SugerenciaRiesgo | null;

  /** Copia campo por campo: nada que no esté aquí sale por la API. */
  static desde(cita: RiesgoCita): RiesgoCitaDto {
    const dto = new RiesgoCitaDto();
    dto.citaId = cita.citaId;
    dto.inicio = cita.inicio;
    dto.nivel = cita.nivel;
    dto.motivos = [...cita.motivos];
    dto.sugerencia = cita.sugerencia;
    return dto;
  }
}

/** Respuesta de `GET /api/riesgo/citas` (US-07.02). */
export class RiesgoCitasDto {
  /** `false` con `RIESGO_CITA_ACTIVO=false`: el frontend no muestra nada. */
  activo: boolean;
  /** El "ahora" del cálculo. */
  evaluadoEn: Date;
  /** Alto → medio → bajo; dentro de cada nivel, por `inicio`. */
  citas: RiesgoCitaDto[];

  static desde(resultado: ResultadoRiesgoCitas): RiesgoCitasDto {
    const dto = new RiesgoCitasDto();
    dto.activo = resultado.activo;
    dto.evaluadoEn = resultado.evaluadoEn;
    dto.citas = resultado.citas.map((c) => RiesgoCitaDto.desde(c));
    return dto;
  }
}
