import { EntityManager } from 'typeorm';

import { PgCandadoTarea } from './pg-candado-tarea';

/** Sin base: SQL y parámetros. El candado real lo prueba la integración. */
describe('PgCandadoTarea', () => {
  let tx: { query: jest.Mock<Promise<unknown>, [string, unknown[]?]> };
  let candado: PgCandadoTarea;

  const comoTx = () => tx as unknown as EntityManager;

  beforeEach(() => {
    tx = {
      query: jest
        .fn<Promise<unknown>, [string, unknown[]?]>()
        .mockResolvedValue([{ obtenido: true }]),
    };
    candado = new PgCandadoTarea();
  });

  it('debería pedir el candado de transacción con la clave hasheada en SQL', async () => {
    // Act
    const tomado = await candado.tomar('riesgo.evaluacion', comoTx());

    // Assert
    expect(tomado).toBe(true);
    expect(tx.query).toHaveBeenCalledWith(
      'SELECT pg_try_advisory_xact_lock(hashtext($1)) AS "obtenido"',
      ['riesgo.evaluacion'],
    );
  });

  it.each([[[{ obtenido: false }]], [[]], [undefined]])(
    'debería devolver false si la base no lo da (%j)',
    async (respuesta) => {
      // Arrange
      tx.query.mockResolvedValueOnce(respuesta);

      // Act / Assert
      await expect(candado.tomar('riesgo.evaluacion', comoTx())).resolves.toBe(
        false,
      );
    },
  );

  it('debería lanzar sin transacción, sin consultar', async () => {
    await expect(candado.tomar('riesgo.evaluacion', undefined)).rejects.toThrow(
      'CandadoTarea.tomar requiere una transacción',
    );
    expect(tx.query).not.toHaveBeenCalled();
  });

  it('debería rechazar una clave vacía', async () => {
    await expect(candado.tomar('  ', comoTx())).rejects.toThrow(RangeError);
    expect(tx.query).not.toHaveBeenCalled();
  });
});
