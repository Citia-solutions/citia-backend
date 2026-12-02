import { MotivoRecordatorio } from '../../recordatorio/domain/recordatorio.entity';
import { DIA_MS, HORA_MS, PARAMETROS_RIESGO } from './parametros-riesgo';
import { MOTIVOS_RIESGO } from './regla-riesgo';

describe('PARAMETROS_RIESGO (US-07.02, ADR-14 §5.b y E4)', () => {
  const P = PARAMETROS_RIESGO;

  it('la versión es una fecha YYYY-MM-DD que cabe en version_parametros', () => {
    expect(P.version).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(Number.isNaN(Date.parse(`${P.version}T00:00:00Z`))).toBe(false);
    expect(P.version.length).toBeLessThanOrEqual(20);
  });

  it('pesos y umbrales son los de ADR-14 §5.b (calibrar = cambiar aquí y la versión)', () => {
    expect(P.pesos).toEqual({
      reserva_lejana: 1,
      reagendada_por_paciente: 1,
      recordatorio_no_entregado: 3,
      enlace_sin_abrir: 1,
      sin_confirmar: 1,
      confirmada: -4,
    });
    expect(P.umbrales).toEqual({ bajoHasta: 0, altoDesde: 4 });
  });

  it('hay un peso por cada motivo', () => {
    expect(Object.keys(P.pesos).sort()).toEqual([...MOTIVOS_RIESGO].sort());
  });

  it('plazos de E4, en ms entre instantes', () => {
    expect(P.reservaLejanaMs).toBe(14 * 24 * 60 * 60 * 1000);
    expect(P.reagendamientosMinimos).toBe(2);
    expect(P.sinAbrirTrasEntregaMs).toBe(12 * HORA_MS);
    expect(P.sinConfirmarAntesMs).toBe(3 * HORA_MS);
    expect(P.ventanaBarridoMs).toBe(7 * DIA_MS);
  });

  it('cada motivo de motivosFalla existe en MotivoRecordatorio', () => {
    const existentes: readonly string[] = Object.values(MotivoRecordatorio);
    const fallas = [...P.motivosFalla.fallido, ...P.motivosFalla.omitido];
    expect(fallas.filter((m) => !existentes.includes(m))).toEqual([]);
  });

  it('las no-fallas de E4 no están en motivosFalla', () => {
    const fallas: readonly string[] = [
      ...P.motivosFalla.fallido,
      ...P.motivosFalla.omitido,
    ];
    for (const noFalla of [
      MotivoRecordatorio.CREADA_TARDE,
      MotivoRecordatorio.FUSIONADO,
      MotivoRecordatorio.SIN_CONSENTIMIENTO,
      MotivoRecordatorio.CITA_TERMINAL,
      MotivoRecordatorio.REPROGRAMADO,
      MotivoRecordatorio.DESACTIVADO,
    ]) {
      expect(fallas).not.toContain(noFalla);
    }
  });
});
