import { ConfigService } from '@nestjs/config';

/** El interruptor del riesgo de la cita (plan US-07.02 R8, ADR-14 E11). */
export const VARIABLE_RIESGO_CITA_ACTIVO = 'RIESGO_CITA_ACTIVO';

/**
 * `RIESGO_CITA_ACTIVO`, **prendido por defecto** (también en producción y en
 * los tests): solo un apagado explícito lo apaga. Se lee UNA vez al arrancar.
 *
 * Con la app real la valida `validarEntorno` (`l.booleano(…, true)`) y el
 * valor ya es un booleano. Si llega cruda (un módulo de prueba con un
 * `ConfigModule` sin `validate`), se aceptan también los textos `false` y `0`
 * (los mismos que admite `l.booleano`). Un valor desconocido no apaga nada:
 * detener el arranque es tarea de la validación del entorno.
 *
 * La usan `RiesgoModule` (la ruta) y el planificador de `riesgo.evaluacion`.
 */
export function riesgoCitaActivo(config: ConfigService): boolean {
  const valor = config.get<unknown>(VARIABLE_RIESGO_CITA_ACTIVO);
  if (valor === false) return false;
  if (typeof valor === 'string') {
    const texto = valor.trim().toLowerCase();
    return texto !== 'false' && texto !== '0';
  }
  return true;
}
