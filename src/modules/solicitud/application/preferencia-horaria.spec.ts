import { aPreferenciaHoraria } from './preferencia-horaria';

describe('aPreferenciaHoraria', () => {
  // El texto de `aPreferenciaHoraria` del frontend (`toSolicitudRequest.ts`).
  it.each([
    ['2025-09-18', '10:00', 'jueves, 18 de septiembre a las 10:00'],
    ['2026-01-01', '07:00', 'jueves, 1 de enero a las 07:00'],
    ['2026-09-05', '21:00', 'sábado, 5 de septiembre a las 21:00'],
  ])('%s %s → %s', (fecha, hora, esperado) => {
    expect(aPreferenciaHoraria(fecha, hora)).toBe(esperado);
  });

  it('calza con la expresión con que la bandeja lee la hora', () => {
    // `useAceptarSolicitud.ts` (frontend).
    const lee =
      /(\d{1,2}) de ([a-záéíóú]+)(?: de (\d{4}))? a las (\d{1,2}):(\d{2})/i;
    expect(
      lee.exec(aPreferenciaHoraria('2026-12-03', '09:30'))?.slice(1),
    ).toEqual(['3', 'diciembre', undefined, '09', '30']);
  });
});
