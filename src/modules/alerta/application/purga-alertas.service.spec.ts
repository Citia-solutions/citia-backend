import { AlertaRepositoryEnMemoria } from '../../../../test/support/alertas-en-memoria';
import { ContadorTransacciones } from '../../../../test/support/in-memory-repositories';
import { PurgaAlertasService } from './purga-alertas.service';

describe('PurgaAlertasService (US-05)', () => {
  const AHORA = new Date('2026-12-27T07:20:00.000Z');

  it('borra las de más de 90 días, en una transacción', async () => {
    // Arrange
    const repo = new AlertaRepositoryEnMemoria();
    const purgar = jest
      .spyOn(repo, 'purgar')
      .mockResolvedValue({ ejecutada: true, borradas: 3 });
    const tx = new ContadorTransacciones();

    // Act
    const resultado = await new PurgaAlertasService(
      tx,
      repo,
      () => AHORA,
    ).ejecutar();

    // Assert
    expect(resultado).toEqual({ ejecutada: true, borradas: 3 });
    expect(tx.abiertas).toBe(1);
    expect(purgar).toHaveBeenCalledWith(
      new Date('2026-09-28T07:20:00.000Z'),
      tx.ultimoContexto,
    );
  });
});
