import { MotivoRiesgo, NivelRiesgo } from './regla-riesgo';
import { sugerir, SugerenciaRiesgo } from './sugerencia';

describe('sugerir (plan US-07.02 R6, ADR-14 E7)', () => {
  it.each<[NivelRiesgo, MotivoRiesgo[], SugerenciaRiesgo | null]>([
    [
      'alto',
      ['recordatorio_no_entregado', 'sin_confirmar'],
      'llamar_o_sobrecupo',
    ],
    ['alto', ['reserva_lejana'], 'llamar_o_sobrecupo'],
    ['medio', ['recordatorio_no_entregado'], 'contactar_por_otro_medio'],
    [
      'medio',
      ['reserva_lejana', 'recordatorio_no_entregado'],
      'contactar_por_otro_medio',
    ],
    ['medio', ['enlace_sin_abrir', 'sin_confirmar'], 'pedir_confirmacion'],
    ['medio', [], 'pedir_confirmacion'],
    ['bajo', [], null],
    ['bajo', ['recordatorio_no_entregado', 'confirmada'], null],
  ])('%s con %j → %s', (nivel, motivos, esperada) => {
    expect(sugerir(nivel, motivos)).toBe(esperada);
  });
});
