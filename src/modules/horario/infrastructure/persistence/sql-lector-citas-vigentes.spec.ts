import { DataSource } from 'typeorm';

import { SqlLectorCitasVigentes } from './sql-lector-citas-vigentes';

/** Parámetros y conexión. Las condiciones las cubre la prueba de integración. */
describe('SqlLectorCitasVigentes', () => {
  const TENANT = '7e000000-0000-4000-8000-000000000001';
  const USUARIO = '05000000-0000-4000-8000-000000000001';
  const DESDE = new Date('2026-12-21T03:00:00.000Z');
  const HASTA = new Date('2026-12-28T03:00:00.000Z');
  const VENTANA = {
    inicio: new Date('2026-12-22T12:00:00.000Z'),
    duracionMin: 45,
  };

  const conexion = () => ({
    query: jest
      .fn<Promise<unknown>, [string, unknown[]?]>()
      .mockResolvedValue([VENTANA]),
  });
  let base: ReturnType<typeof conexion>;
  let lector: SqlLectorCitasVigentes;

  beforeEach(() => {
    base = conexion();
    lector = new SqlLectorCitasVigentes({
      manager: base,
    } as unknown as DataSource);
  });

  it('debería filtrar por tenant, profesional, rango y estados vigentes', async () => {
    const citas = await lector.entre(TENANT, USUARIO, DESDE, HASTA);

    expect(base.query.mock.calls[0][1]).toEqual([
      TENANT,
      USUARIO,
      DESDE,
      HASTA,
      ['pendiente', 'confirmada'],
    ]);
    expect(citas).toEqual([VENTANA]);
  });

  it('debería pasar null como tope abierto y usar la transacción si llega', async () => {
    const tx = conexion();

    await lector.entre(TENANT, USUARIO, DESDE, null, tx);

    expect(tx.query.mock.calls[0][1]?.[3]).toBeNull();
    expect(base.query).not.toHaveBeenCalled();
  });
});
