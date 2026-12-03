// Entorno de `test/riesgo-citas.e2e-spec.ts`: se importa por su efecto,
// DESPUÉS de `entorno-app-e2e` y ANTES que `AppModule` (el `ConfigModule` de
// `AppModule` valida el entorno al importarse).
//
// `RIESGO_CITA_ACTIVO` está prendido por defecto (plan US-07.02 R8), pero un
// `.env` local con `false` no debe cambiar el resultado de la e2e: se fija
// explícito. El caso apagado arma su propia app con el valor en `false`.
process.env.RIESGO_CITA_ACTIVO = 'true';

export {};
