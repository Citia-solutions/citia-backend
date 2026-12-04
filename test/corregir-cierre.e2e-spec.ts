import request from 'supertest';

import {
  AppCitasE2e,
  levantarAppCitas,
  Profesional,
} from './support/app-citas-e2e';

const DIA = 86_400_000;
const SIETE_DIAS = 7 * DIA;
const MENSAJE_PLAZO = 'El cierre ya no se puede corregir: pasaron 7 días';
const INEXISTENTE = '00000000-0000-4000-8000-000000000000';

interface DetalleBody {
  id: string;
  estado: string;
  accionesPermitidas: string[];
  corregibleHasta: string | null;
}

interface CambioBody {
  [clave: string]: unknown;
  tipo: string;
  estadoAnterior: string | null;
  estadoNuevo: string | null;
  actorTipo: string;
  motivo: string | null;
  correccion: boolean;
  ocurridoEn: string;
}

interface ErrorBody {
  statusCode: number;
  message: string | string[];
}

/** El cuerpo de un 404 con el id pedido reemplazado (para compararlos). */
const sinId = (cuerpo: unknown): unknown =>
  JSON.parse(
    JSON.stringify(cuerpo).replace(
      /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/g,
      '<id>',
    ),
  ) as unknown;

/**
 * E2E de la corrección de un cierre (US-08, DT-48; ADR-14 E9):
 * `PATCH /api/citas/:id/corregir-cierre`, el voucher con `corregibleHasta` y
 * la acción `corregirCierre`, y `GET /api/citas/:id/historial` con el DTO
 * nuevo (`CambioCitaDto`: sin `tenantId`, `actorId` ni `citaId`, con
 * `correccion`).
 *
 *  - marcar No asistió y corregir a Asistió → 200; el voucher trae
 *    `corregibleHasta` = primer cierre + 7 días;
 *  - mover el primer cierre 8 días atrás por SQL → 409 con el mensaje fijo;
 *  - una cancelada, una vigente o el mismo desenlace → 409;
 *  - 400 (desenlace, motivo de 301, UUID), 401 sin token, 404 de otro tenant
 *    (el mismo cuerpo que un id inexistente) sin escribir nada.
 *
 * Reloj real: las citas se crean ya empezadas (`inicio` en el pasado).
 *
 * ⚠️ REQUIERE PostgreSQL real (vars TEST_DB_*) con synchronize/dropSchema.
 */
describe('Corrección de un cierre (e2e)', () => {
  let h: AppCitasE2e;
  let a: Profesional;
  let b: Profesional;

  const get = (token: string | null, ruta: string) => {
    const req = request(h.server()).get(ruta);
    return token ? req.set('Authorization', `Bearer ${token}`) : req;
  };
  const patch = (token: string | null, ruta: string, body: object = {}) => {
    const req = request(h.server()).patch(ruta);
    return (token ? req.set('Authorization', `Bearer ${token}`) : req).send(
      body,
    );
  };
  const corregir = (token: string | null, citaId: string, body: object) =>
    patch(token, `/api/citas/${citaId}/corregir-cierre`, body);

  /** Una cita confirmada que ya empezó, marcada No asistió → `no_asistio`. */
  const citaNoAsistio = async (): Promise<string> => {
    const { id } = await h.crearCita(a.token, {
      inicio: new Date(Date.now() - 2 * 3_600_000),
    });
    await patch(a.token, `/api/citas/${id}/confirmar`).expect(200);
    await patch(a.token, `/api/citas/${id}/inasistencia`).expect(200);
    return id;
  };

  const primerCierreDe = async (citaId: string): Promise<Date> => {
    const [{ ocurridoEn }] = await h.datos.query<{ ocurridoEn: Date }[]>(
      `SELECT ocurrido_en AS "ocurridoEn" FROM cambios_cita
        WHERE cita_id = $1 AND tipo::text IN ('asistio', 'no_asistio', 'ghosting')
        ORDER BY ocurrido_en, id LIMIT 1`,
      [citaId],
    );
    return ocurridoEn;
  };

  const filasDe = async (citaId: string): Promise<number> => {
    const [{ n }] = await h.datos.query<{ n: number }[]>(
      'SELECT count(*)::int AS n FROM cambios_cita WHERE cita_id = $1',
      [citaId],
    );
    return n;
  };

  beforeAll(async () => {
    h = await levantarAppCitas();
    a = await h.registrarYEntrar({
      nombreTenant: 'Clinica Correccion A',
      email: 'dra@correccion-a.cl',
      password: 'password1234',
      nombreCompleto: 'Dra. Corrección A',
    });
    b = await h.registrarYEntrar({
      nombreTenant: 'Clinica Correccion B',
      email: 'dra@correccion-b.cl',
      password: 'password1234',
      nombreCompleto: 'Dra. Corrección B',
    });
  });

  afterAll(async () => {
    await h?.app.close();
  });

  // ---------------------------------------------------------------------------
  describe('el camino feliz', () => {
    it('debería corregir No asistió a Asistió (200, sin avisos) y el voucher trae corregibleHasta y la acción', async () => {
      // Arrange
      const citaId = await citaNoAsistio();
      const voucherAntes = await get(a.token, `/api/citas/${citaId}`).expect(
        200,
      );
      const esperado = new Date(
        (await primerCierreDe(citaId)).getTime() + SIETE_DIAS,
      ).toISOString();

      // Act
      const res = await corregir(a.token, citaId, {
        desenlace: 'asistio',
        motivo: 'Sí vino',
      }).expect(200);

      // Assert
      expect(res.body).toMatchObject({ id: citaId, estado: 'asistio' });
      expect(res.body).not.toHaveProperty('avisos');
      const antes = voucherAntes.body as DetalleBody;
      expect(antes.estado).toBe('no_asistio');
      expect(antes.corregibleHasta).toBe(esperado);
      expect(antes.accionesPermitidas).toEqual(['corregirCierre']);
      // Después de corregir: el mismo plazo (no se alarga).
      const despues = (await get(a.token, `/api/citas/${citaId}`).expect(200))
        .body as DetalleBody;
      expect(despues.estado).toBe('asistio');
      expect(despues.corregibleHasta).toBe(esperado);
      expect(despues.accionesPermitidas).toEqual(['corregirCierre']);
    });

    it('GET /historial: CambioCitaDto sin tenantId, actorId ni citaId, con correccion solo en la fila nueva', async () => {
      // Arrange
      const citaId = await citaNoAsistio();
      await corregir(a.token, citaId, {
        desenlace: 'asistio',
        motivo: 'Llegó tarde, pero llegó',
      }).expect(200);

      // Act
      const res = await get(a.token, `/api/citas/${citaId}/historial`).expect(
        200,
      );

      // Assert
      const historial = res.body as CambioBody[];
      expect(historial.map((c) => [c.tipo, c.correccion])).toEqual([
        ['creada', false],
        ['confirmada', false],
        ['no_asistio', false],
        ['asistio', true],
      ]);
      for (const cambio of historial) {
        expect(Object.keys(cambio).sort()).toEqual([
          'actorTipo',
          'correccion',
          'estadoAnterior',
          'estadoNuevo',
          'id',
          'inicioAnterior',
          'inicioNuevo',
          'motivo',
          'ocurridoEn',
          'pedidoPor',
          'tipo',
        ]);
      }
      expect(historial[3]).toMatchObject({
        estadoAnterior: 'no_asistio',
        estadoNuevo: 'asistio',
        actorTipo: 'profesional',
        motivo: 'Llegó tarde, pero llegó',
      });
      // La fila original sigue ahí, sin tocar.
      expect(historial[2]).toMatchObject({
        estadoAnterior: 'confirmada',
        estadoNuevo: 'no_asistio',
        correccion: false,
      });
    });

    it('"No asistió" sobre una corregida vuelve a no_asistio (el primer cierre fue desde confirmada)', async () => {
      // Arrange
      const citaId = await citaNoAsistio();
      await corregir(a.token, citaId, { desenlace: 'asistio' }).expect(200);

      // Act
      const res = await corregir(a.token, citaId, {
        desenlace: 'no_asistio',
      }).expect(200);

      // Assert
      expect((res.body as { estado: string }).estado).toBe('no_asistio');
    });
  });

  // ---------------------------------------------------------------------------
  describe('409', () => {
    it('debería devolver 409 con el mensaje fijo si el primer cierre fue hace 8 días, sin escribir nada', async () => {
      // Arrange
      const citaId = await citaNoAsistio();
      await h.datos.query(
        `UPDATE cambios_cita SET ocurrido_en = ocurrido_en - interval '8 days'
          WHERE cita_id = $1 AND tipo::text = 'no_asistio'`,
        [citaId],
      );
      const filas = await filasDe(citaId);

      // Act
      const res = await corregir(a.token, citaId, {
        desenlace: 'asistio',
      }).expect(409);

      // Assert
      expect((res.body as ErrorBody).message).toBe(MENSAJE_PLAZO);
      expect(await filasDe(citaId)).toBe(filas);
      const voucher = (await get(a.token, `/api/citas/${citaId}`).expect(200))
        .body as DetalleBody;
      expect(voucher.estado).toBe('no_asistio');
      expect(voucher.accionesPermitidas).toEqual([]);
      expect(new Date(voucher.corregibleHasta!).getTime()).toBeLessThan(
        Date.now(),
      );
    });

    it('debería devolver 409 con una cancelada (nunca se corrige) y su voucher no trae corregibleHasta', async () => {
      // Arrange
      const { id } = await h.crearCita(a.token);
      await patch(a.token, `/api/citas/${id}/cancelar`).expect(200);

      // Act & Assert
      await corregir(a.token, id, { desenlace: 'asistio' }).expect(409);
      const voucher = (await get(a.token, `/api/citas/${id}`).expect(200))
        .body as DetalleBody;
      expect(voucher.corregibleHasta).toBeNull();
      expect(voucher.accionesPermitidas).not.toContain('corregirCierre');
    });

    it('debería devolver 409 con una cita vigente (pendiente) y con el mismo desenlace que ya tiene', async () => {
      // Arrange
      const { id: vigente } = await h.crearCita(a.token);
      const cerrada = await citaNoAsistio();

      // Act & Assert
      await corregir(a.token, vigente, { desenlace: 'asistio' }).expect(409);
      await corregir(a.token, cerrada, { desenlace: 'no_asistio' }).expect(409);
      expect(
        (
          (await get(a.token, `/api/citas/${vigente}`).expect(200))
            .body as DetalleBody
        ).corregibleHasta,
      ).toBeNull();
    });
  });

  // ---------------------------------------------------------------------------
  describe('validación y aislamiento', () => {
    it.each([
      ['sin desenlace', {}],
      ['desenlace desconocido', { desenlace: 'ghosting' }],
      ['desenlace en mayúsculas', { desenlace: 'ASISTIO' }],
      [
        'motivo de 301 caracteres',
        { desenlace: 'asistio', motivo: 'x'.repeat(301) },
      ],
      ['motivo que no es texto', { desenlace: 'asistio', motivo: 42 }],
    ])('debería devolver 400 con %s', async (_caso, body) => {
      const citaId = await citaNoAsistio();
      await corregir(a.token, citaId, body).expect(400);
      expect(await filasDe(citaId)).toBe(3);
    });

    it('acepta un motivo de 300 caracteres', async () => {
      const citaId = await citaNoAsistio();
      await corregir(a.token, citaId, {
        desenlace: 'asistio',
        motivo: 'x'.repeat(300),
      }).expect(200);
    });

    it('debería devolver 400 con un id que no es UUID (corregir e historial)', async () => {
      await corregir(a.token, 'no-es-uuid', { desenlace: 'asistio' }).expect(
        400,
      );
      await get(a.token, '/api/citas/no-es-uuid/historial').expect(400);
    });

    it('debería devolver 401 sin token (corregir e historial)', async () => {
      const citaId = await citaNoAsistio();
      await corregir(null, citaId, { desenlace: 'asistio' }).expect(401);
      await get(null, `/api/citas/${citaId}/historial`).expect(401);
    });

    it('otro tenant → 404 con el mismo cuerpo que un id inexistente, sin corregir nada (corregir e historial)', async () => {
      // Arrange
      const citaId = await citaNoAsistio();

      // Act
      const ajeno = await corregir(b.token, citaId, {
        desenlace: 'asistio',
      }).expect(404);
      const inexistente = await corregir(a.token, INEXISTENTE, {
        desenlace: 'asistio',
      }).expect(404);
      const historialAjeno = await get(
        b.token,
        `/api/citas/${citaId}/historial`,
      ).expect(404);
      const historialInexistente = await get(
        a.token,
        `/api/citas/${INEXISTENTE}/historial`,
      ).expect(404);

      // Assert
      expect(sinId(ajeno.body)).toEqual(sinId(inexistente.body));
      expect(sinId(historialAjeno.body)).toEqual(
        sinId(historialInexistente.body),
      );
      expect(await filasDe(citaId)).toBe(3);
      expect(
        (
          (await get(a.token, `/api/citas/${citaId}`).expect(200))
            .body as DetalleBody
        ).estado,
      ).toBe('no_asistio');
    });
  });
});
