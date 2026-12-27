import {
  AlertaRepositoryEnMemoria,
  LectorAlertasEnMemoria,
} from '../../../../test/support/alertas-en-memoria';
import { NuevaAlerta, TipoAlerta } from '../domain/alerta';
import { AlertasService } from './alertas.service';
import { CursorAlertasInvalidoError } from './cursor-alertas';

const TX = { soy: 'tx' };
const AHORA = new Date('2026-12-28T12:00:00.000Z');
const YO = { tenantId: 'tenant-1', usuarioId: 'yo' };
const COLEGA = { tenantId: 'tenant-1', usuarioId: 'colega' };
const TODAS = { soloNoLeidas: false, limite: 30 };

describe('AlertasService (US-05)', () => {
  let repo: AlertaRepositoryEnMemoria;
  let lector: LectorAlertasEnMemoria;
  let service: AlertasService;
  let n = 0;

  const sembrar = async (extra: Partial<NuevaAlerta> = {}): Promise<string> => {
    n++;
    await repo.crear(
      [
        {
          ...YO,
          tipo: TipoAlerta.CITA_CANCELADA,
          eventoId: `evento-${n}`,
          citaId: 'cita-1',
          solicitudId: null,
          inicioCita: null,
          ocurridaEn: new Date(Date.UTC(2026, 11, 27, 15, n)),
          leidaEn: null,
          ...extra,
        },
      ],
      TX,
    );
    return repo.filas[repo.filas.length - 1].id;
  };

  beforeEach(() => {
    n = 0;
    repo = new AlertaRepositoryEnMemoria();
    lector = new LectorAlertasEnMemoria();
    lector.citas.set('tenant-1/cita-1', 'Ana de la cita');
    lector.solicitudes.set('tenant-1/solicitud-1', 'Beto de la solicitud');
    service = new AlertasService(repo, lector, () => AHORA);
  });

  describe('listar', () => {
    it('recorre todo por páginas, sin repetir ni saltar, también con fechas iguales', async () => {
      // Arrange — siete, tres de ellas del mismo instante
      const mismo = new Date('2026-12-27T15:03:00.000Z');
      for (let i = 0; i < 7; i++) {
        await sembrar(i >= 2 && i <= 4 ? { ocurridaEn: mismo } : {});
      }
      const completa = await service.listar(YO, TODAS);

      // Act
      const vistas: string[] = [];
      const tamanos: number[] = [];
      let cursor: string | undefined;
      do {
        const pagina = await service.listar(YO, {
          soloNoLeidas: false,
          limite: 3,
          cursor,
        });
        vistas.push(...pagina.alertas.map((a) => a.alerta.id));
        tamanos.push(pagina.alertas.length);
        cursor = pagina.siguienteCursor ?? undefined;
      } while (cursor !== undefined);

      // Assert
      expect(tamanos).toEqual([3, 3, 1]);
      expect(vistas).toEqual(completa.alertas.map((a) => a.alerta.id));
      expect(completa.siguienteCursor).toBeNull();
    });

    it('con justo `limite` alertas no anuncia otra página', async () => {
      await sembrar();
      await sembrar();
      const pagina = await service.listar(YO, { ...TODAS, limite: 2 });
      expect(pagina.alertas).toHaveLength(2);
      expect(pagina.siguienteCursor).toBeNull();
    });

    it('sin alertas: lista vacía, sin cursor y sin leer nombres', async () => {
      const porCita = jest.spyOn(lector, 'nombresPorCita');
      const porSolicitud = jest.spyOn(lector, 'nombresPorSolicitud');
      expect(await service.listar(YO, TODAS)).toEqual({
        alertas: [],
        siguienteCursor: null,
      });
      expect(porCita).not.toHaveBeenCalled();
      expect(porSolicitud).not.toHaveBeenCalled();
    });

    it('soloNoLeidas y solo las del destinatario', async () => {
      await sembrar({ leidaEn: AHORA });
      const mia = await sembrar();
      await sembrar(COLEGA);
      await sembrar({ tenantId: 'tenant-2' });

      const pagina = await service.listar(YO, { ...TODAS, soloNoLeidas: true });
      expect(pagina.alertas.map((a) => a.alerta.id)).toEqual([mia]);
    });

    it('un cursor inválido: CursorAlertasInvalidoError, sin consultar', async () => {
      const listar = jest.spyOn(repo, 'listar');
      await expect(
        service.listar(YO, { ...TODAS, cursor: 'hola' }),
      ).rejects.toBeInstanceOf(CursorAlertasInvalidoError);
      expect(listar).not.toHaveBeenCalled();
    });

    it('el nombre sale de la cita si hay cita, si no de la solicitud, y null si no aparece', async () => {
      // Arrange — de la más antigua a la más reciente
      await sembrar();
      await sembrar({
        tipo: TipoAlerta.OTRA_HORA_SOLICITADA,
        solicitudId: 'solicitud-1',
      });
      await sembrar({
        tipo: TipoAlerta.SOLICITUD_RECIBIDA,
        citaId: null,
        solicitudId: 'solicitud-1',
      });
      await sembrar({ citaId: 'cita-borrada' });
      const porCita = jest.spyOn(lector, 'nombresPorCita');
      const porSolicitud = jest.spyOn(lector, 'nombresPorSolicitud');

      // Act
      const { alertas } = await service.listar(YO, TODAS);

      // Assert — la más reciente primero; un lote por tabla, sin ids repetidos
      expect(alertas.map((a) => a.pacienteNombre)).toEqual([
        null,
        'Beto de la solicitud',
        'Ana de la cita',
        'Ana de la cita',
      ]);
      expect(porCita).toHaveBeenCalledTimes(1);
      expect(porCita).toHaveBeenCalledWith('tenant-1', [
        'cita-borrada',
        'cita-1',
      ]);
      expect(porSolicitud).toHaveBeenCalledTimes(1);
      expect(porSolicitud).toHaveBeenCalledWith('tenant-1', ['solicitud-1']);
    });

    it('cita_riesgo_alto: el nombre no se pide', async () => {
      // Arrange
      await sembrar({
        tipo: TipoAlerta.CITA_RIESGO_ALTO,
        inicioCita: AHORA,
      });
      const porCita = jest.spyOn(lector, 'nombresPorCita');

      // Act
      const { alertas } = await service.listar(YO, TODAS);

      // Assert
      expect(alertas.map((a) => a.pacienteNombre)).toEqual([null]);
      expect(porCita).not.toHaveBeenCalled();
    });

    it('cita_riesgo_alto: tampoco sale si otra alerta de la misma cita trae el nombre', async () => {
      await sembrar();
      await sembrar({
        tipo: TipoAlerta.CITA_RIESGO_ALTO,
        inicioCita: AHORA,
      });
      const { alertas } = await service.listar(YO, TODAS);
      expect(alertas.map((a) => a.pacienteNombre)).toEqual([
        null,
        'Ana de la cita',
      ]);
    });
  });

  it('resumen: cuántas sin leer, la última leída o no, y la última sin leer que suena', async () => {
    expect(await service.resumen(YO)).toEqual({
      noLeidas: 0,
      ultimaEn: null,
      ultimoAvisoEn: null,
    });
    await sembrar();
    await sembrar({ tipo: TipoAlerta.CITA_CONFIRMADA });
    await sembrar({ leidaEn: AHORA });
    expect(await service.resumen(YO)).toEqual({
      noLeidas: 2,
      ultimaEn: new Date('2026-12-27T15:03:00.000Z'),
      ultimoAvisoEn: new Date('2026-12-27T15:01:00.000Z'),
    });
  });

  describe('marcarLeidas', () => {
    it('marca las propias, ignora las ajenas y devuelve cuántas quedan', async () => {
      // Arrange
      const mia = await sembrar();
      await sembrar();
      const ajena = await sembrar(COLEGA);

      // Act
      const resultado = await service.marcarLeidas(YO, [
        mia,
        mia,
        ajena,
        'no-existe',
      ]);

      // Assert
      expect(resultado).toEqual({ noLeidas: 1 });
      const leidaEn = (id: string) =>
        repo.filas.find((a) => a.id === id)?.leidaEn;
      expect(leidaEn(mia)).toEqual(AHORA);
      expect(leidaEn(ajena)).toBeNull();
    });
  });

  describe('marcarHasta', () => {
    it('incluye la de ese instante y deja fuera la que llegó después', async () => {
      await sembrar();
      await sembrar();
      const nueva = await sembrar();

      expect(
        await service.marcarHasta(YO, new Date('2026-12-27T15:02:00.000Z')),
      ).toEqual({ noLeidas: 1 });
      expect(
        repo.filas.filter((a) => a.leidaEn === null).map((a) => a.id),
      ).toEqual([nueva]);
    });
  });
});
