import {
  AlertaRepositoryEnMemoria,
  CanalPushFalso,
  DispositivoRepositoryEnMemoria,
  EnvioAlertaRepositoryEnMemoria,
  LectorAlertasEnMemoria,
} from '../../../../test/support/alertas-en-memoria';
import { EventoEntregado } from '../../../shared/application/suscriptor-eventos';
import { SuscriptorAlertas } from './suscriptor-alertas';

/**
 * Desorden (DT-32): el outbox entrega al menos una vez y sin orden. El mismo
 * grupo de hechos, en TODAS las permutaciones y con repeticiones, tiene que
 * dejar las mismas alertas con el mismo estado leído, y los mismos avisos por
 * enviar. Un envío de una alerta ya leída no cuenta: el job lo omite, y que
 * exista o no depende de si la solicitud se resolvió antes de entregar su hecho.
 *
 * `solicitudPorResponder` lee la base, no los hechos: la respuesta del
 * profesional se confirma ANTES de que su hecho se pueda entregar, pero puede
 * confirmarse antes o después de que se entregue el de la solicitud. Se
 * prueban los dos extremos: ya resuelta al empezar (la base en su estado
 * final) y resuelta justo antes de entregar su hecho.
 */

const TX = { soy: 'tx' };
const TENANT = 'tenant-1';
const PACIENTE = { tipo: 'paciente', id: 'enlace-1' };
const NUEVA = 'solicitud-nueva';
const OTRA_HORA = 'solicitud-otra-hora';

const hecho = (
  id: string,
  minuto: number,
  nombre: string,
  payload: Record<string, unknown>,
): EventoEntregado => ({
  id,
  nombre,
  tenantId: TENANT,
  ocurridoEn: new Date(Date.UTC(2026, 11, 27, 15, minuto)),
  payload,
});
const cita = {
  citaId: 'cita-1',
  usuarioId: 'duenio',
  inicio: '2026-12-29T18:00:00.000Z',
  actor: PACIENTE,
};

const GRUPO: readonly EventoEntregado[] = [
  hecho('e1', 1, 'SolicitudCitaRecibida', { solicitudId: NUEVA }),
  hecho('e2', 2, 'CitaConfirmada', cita),
  hecho('e3', 3, 'ReagendamientoSolicitado', {
    ...cita,
    solicitudId: OTRA_HORA,
  }),
  hecho('e4', 4, 'SolicitudCitaAceptada', {
    solicitudId: NUEVA,
    citaId: 'cita-2',
    usuarioId: 'duenio',
  }),
  hecho('e5', 5, 'SolicitudCitaRechazada', {
    solicitudId: OTRA_HORA,
    usuarioId: 'duenio',
  }),
  hecho('e6', 6, 'CitaCancelada', cita),
];

const ESPERADO = [
  'colega e1 solicitud_recibida leida',
  'duenio e1 solicitud_recibida leida',
  'duenio e2 cita_confirmada sin leer',
  'duenio e3 otra_hora_solicitada leida',
  'duenio e6 cita_cancelada sin leer, avisa a 1',
];

function permutaciones<T>(lista: readonly T[]): T[][] {
  if (lista.length <= 1) return [[...lista]];
  return lista.flatMap((primero, i) =>
    permutaciones([...lista.slice(0, i), ...lista.slice(i + 1)]).map(
      (resto) => [primero, ...resto],
    ),
  );
}

/** Entrega los hechos en ese orden y devuelve lo que quedó, sin el orden de inserción. */
async function entregar(
  orden: readonly EventoEntregado[],
  resueltasAlEmpezar: boolean,
): Promise<string[]> {
  const alertas = new AlertaRepositoryEnMemoria();
  const lector = new LectorAlertasEnMemoria();
  lector.usuarios.set(TENANT, ['duenio', 'colega']);
  if (!resueltasAlEmpezar) {
    lector.porResponder.add(`${TENANT}/${NUEVA}`);
    lector.porResponder.add(`${TENANT}/${OTRA_HORA}`);
  }
  const dispositivos = new DispositivoRepositoryEnMemoria();
  for (const usuarioId of ['duenio', 'colega']) {
    await dispositivos.verificar(
      {
        tenantId: TENANT,
        usuarioId,
        endpoint: `https://fcm.googleapis.com/fcm/send/${usuarioId}`,
        claveP256dh: 'p',
        claveAuth: 'a',
        nombre: 'Chrome',
      },
      new Date(),
      TX,
    );
  }
  const envios = new EnvioAlertaRepositoryEnMemoria(alertas, dispositivos);
  const suscriptor = new SuscriptorAlertas(
    alertas,
    lector,
    envios,
    new CanalPushFalso(),
  );
  for (const evento of orden) {
    if (/Aceptada|Rechazada|Descartada/.test(evento.nombre)) {
      lector.porResponder.delete(
        `${TENANT}/${evento.payload.solicitudId as string}`,
      );
    }
    await suscriptor.manejar(evento, TX);
  }
  return alertas.filas
    .map((a) => {
      const base = `${a.usuarioId} ${a.eventoId} ${a.tipo}`;
      if (a.leidaEn !== null) return `${base} leida`;
      const avisos = envios.filas.filter((e) => e.alertaId === a.id).length;
      return `${base} sin leer${avisos > 0 ? `, avisa a ${avisos}` : ''}`;
    })
    .sort();
}

describe('SuscriptorAlertas: desorden y repeticiones (DT-32)', () => {
  const ordenes = permutaciones(GRUPO);

  it('revisa las 720 permutaciones (el test no es vacío)', () => {
    expect(new Set(ordenes.map((o) => o.map((e) => e.id).join())).size).toBe(
      720,
    );
  });

  describe.each([
    ['la base ya en su estado final', true],
    ['cada solicitud resuelta justo antes de entregar su hecho', false],
  ])('%s', (_caso, resueltasAlEmpezar) => {
    it.each<[string, (o: EventoEntregado[]) => EventoEntregado[]]>([
      ['cada hecho una vez', (o) => o],
      ['cada hecho dos veces seguidas', (o) => o.flatMap((e) => [e, e])],
      ['el grupo entero otra vez, en el mismo orden', (o) => [...o, ...o]],
      ['el grupo entero otra vez, al revés', (o) => [...o, ...o.toReversed()]],
    ])('en todos los órdenes, %s', async (_repeticion, repetir) => {
      // Act
      const distintos = new Set<string>();
      for (const orden of ordenes) {
        const quedo = await entregar(repetir(orden), resueltasAlEmpezar);
        distintos.add(quedo.join('\n'));
      }

      // Assert — un solo resultado posible, y es el esperado
      expect([...distintos]).toEqual([ESPERADO.join('\n')]);
    });
  });

  // El paciente pide otra hora y después cancela, o el profesional mueve la
  // cita desde el voucher: `SuscriptorSolicitudes` cierra la petición y publica
  // su hecho.
  it.each(['SolicitudCitaDescartada', 'SolicitudCitaAceptada'])(
    'petición cerrada fuera de la bandeja (%s): queda leída en todos los órdenes',
    async (cierre) => {
      // Arrange
      const grupo = [
        ...GRUPO.filter((e) => ['e3', 'e6'].includes(e.id)),
        hecho('e7', 7, cierre, { solicitudId: OTRA_HORA, citaId: 'cita-1' }),
      ];

      // Act
      const resultados = await Promise.all(
        permutaciones(grupo).flatMap((orden) =>
          [true, false].map((resuelta) =>
            entregar([...orden, ...orden], resuelta),
          ),
        ),
      );

      // Assert
      expect(resultados).toHaveLength(12);
      for (const resultado of resultados) {
        expect(resultado).toEqual([
          'duenio e3 otra_hora_solicitada leida',
          'duenio e6 cita_cancelada sin leer, avisa a 1',
        ]);
      }
    },
  );
});
