import request from 'supertest';

import {
  AppCitasE2e,
  levantarAppCitas,
  Profesional,
} from './support/app-citas-e2e';

const DIA = 86_400_000;
const VENTANA_MS = 365 * DIA;

interface FichaBody {
  id: string;
  nombre: string;
  rut: string | null;
  telefono: string;
  correo: string | null;
  contadores: {
    desde: string;
    cambiosPedidosPorPaciente: number;
    noConfirmoNiLlego: number;
  };
}

interface CitasPacienteBody {
  citas: {
    id: string;
    inicio: string;
    fecha: string;
    hora: string;
    duracionMin: number;
    tipoConsulta: string;
    estado: string;
  }[];
  pagina: number;
  porPagina: number;
  total: number;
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
 * E2E de la ficha del paciente (US-08, F1–F4): `GET /api/pacientes/:id` y
 * `GET /api/pacientes/:id/citas?pagina`, con la pila HTTP real (JWT,
 * `ParseUUIDPipe`, `ValidationPipe`) y PostgreSQL.
 *
 *  - la ficha con los dos contadores armados por HTTP (reagendar con y sin
 *    `pedidoPor`, inasistencias, un ghosting corregido a asistió) y un dato
 *    viejo por SQL (hace 366 días, no cuenta);
 *  - el historial de a 20, `inicio` desc, página 2 y fuera de rango;
 *  - matriz de aislamiento: otro tenant → 404 uniforme (el mismo cuerpo que un
 *    id inexistente), sin token → 401, UUID inválido → 400, `pagina` inválida
 *    → 400;
 *  - las rutas de `paciente` (`PATCH /pacientes/:id`) siguen funcionando.
 *
 * ⚠️ REQUIERE PostgreSQL real (vars TEST_DB_*) con synchronize/dropSchema.
 */
describe('Ficha del paciente (e2e)', () => {
  let h: AppCitasE2e;
  let a: Profesional;
  let b: Profesional;

  const get = (token: string | null, ruta: string) => {
    const req = request(h.server()).get(ruta);
    return token ? req.set('Authorization', `Bearer ${token}`) : req;
  };
  const patch = (token: string, ruta: string, body: object = {}) =>
    request(h.server())
      .patch(ruta)
      .set('Authorization', `Bearer ${token}`)
      .send(body);

  // El paciente de la ficha y su historial.
  let pacienteId: string;
  let idsMasNuevaPrimero: string[];

  beforeAll(async () => {
    h = await levantarAppCitas();
    a = await h.registrarYEntrar({
      nombreTenant: 'Clinica Ficha A',
      email: 'dra@ficha-a.cl',
      password: 'password1234',
      nombreCompleto: 'Dra. Ficha A',
    });
    b = await h.registrarYEntrar({
      nombreTenant: 'Clinica Ficha B',
      email: 'dra@ficha-b.cl',
      password: 'password1234',
      nombreCompleto: 'Dra. Ficha B',
    });

    // --- Contadores, por HTTP ---
    // 1) Una cita futura reagendada a pedido del paciente (cuenta) y otra vez
    //    sin decir quién lo pidió (vacío = profesional, no cuenta).
    const primera = await h.crearCita(a.token, { correo: 'ficha@correo.cl' });
    pacienteId = primera.pacienteId;
    await patch(a.token, `/api/citas/${primera.id}/reagendar`, {
      inicio: new Date(Date.now() + 40 * DIA).toISOString(),
      pedidoPor: 'paciente',
    }).expect(200);
    await patch(a.token, `/api/citas/${primera.id}/reagendar`, {
      inicio: new Date(Date.now() + 41 * DIA).toISOString(),
    }).expect(200);
    // 2) Otra reagendada a pedido del profesional (no cuenta).
    const segunda = await h.crearCita(a.token, { pacienteId });
    await patch(a.token, `/api/citas/${segunda.id}/reagendar`, {
      inicio: new Date(Date.now() + 42 * DIA).toISOString(),
      pedidoPor: 'profesional',
    }).expect(200);
    // 3) Una pendiente que ya pasó, marcada No asistió → ghosting (cuenta).
    const ghosting = await h.crearCita(a.token, {
      pacienteId,
      inicio: new Date(Date.now() - 3 * DIA),
    });
    await patch(a.token, `/api/citas/${ghosting.id}/inasistencia`).expect(200);
    // 4) Una confirmada que pasó, marcada No asistió → no_asistio (no cuenta).
    const noAsistio = await h.crearCita(a.token, {
      pacienteId,
      inicio: new Date(Date.now() - 4 * DIA),
    });
    await patch(a.token, `/api/citas/${noAsistio.id}/confirmar`).expect(200);
    await patch(a.token, `/api/citas/${noAsistio.id}/inasistencia`).expect(200);
    // 5) Un ghosting corregido a asistió (estado actual asistio: no cuenta).
    const corregida = await h.crearCita(a.token, {
      pacienteId,
      inicio: new Date(Date.now() - 5 * DIA),
    });
    await patch(a.token, `/api/citas/${corregida.id}/inasistencia`).expect(200);
    await patch(a.token, `/api/citas/${corregida.id}/corregir-cierre`, {
      desenlace: 'asistio',
    }).expect(200);
    // 6) Un dato viejo: un reagendamiento pedido por el paciente hace 366 días
    //    y un ghosting de hace 366 días (no cuentan).
    const vieja = await h.crearCita(a.token, {
      pacienteId,
      inicio: new Date(Date.now() - 366 * DIA),
    });
    await h.datos.query(
      `INSERT INTO cambios_cita
         (cita_id, tenant_id, tipo, actor_tipo, pedido_por, ocurrido_en)
       VALUES ($1, $2, 'reagendada', 'profesional', 'paciente',
               now() - interval '366 days')`,
      [vieja.id, a.tenantId],
    );
    await h.datos.query(`UPDATE citas SET estado = 'ghosting' WHERE id = $1`, [
      vieja.id,
    ]);

    // --- Historial: hasta 23 citas del paciente en total ---
    const [{ n }] = await h.datos.query<{ n: number }[]>(
      'SELECT count(*)::int AS n FROM citas WHERE paciente_id = $1',
      [pacienteId],
    );
    for (let i = n; i < 23; i++) {
      await h.crearCita(a.token, {
        pacienteId,
        inicio: new Date(Date.now() + (60 + i) * DIA),
      });
    }
    idsMasNuevaPrimero = (
      await h.datos.query<{ id: string }[]>(
        `SELECT id::text AS id FROM citas WHERE paciente_id = $1
          ORDER BY inicio DESC, id DESC`,
        [pacienteId],
      )
    ).map((f) => f.id);
  });

  afterAll(async () => {
    await h?.app.close();
  });

  // ---------------------------------------------------------------------------
  describe('GET /api/pacientes/:id', () => {
    it('debería devolver 200 con el contacto y los dos contadores de los últimos 365 días, sin consentimiento ni tenantId', async () => {
      // Act
      const antes = Date.now();
      const res = await get(a.token, `/api/pacientes/${pacienteId}`).expect(
        200,
      );
      const despues = Date.now();

      // Assert
      const ficha = res.body as FichaBody;
      expect(Object.keys(ficha).sort()).toEqual([
        'contadores',
        'correo',
        'id',
        'nombre',
        'rut',
        'telefono',
      ]);
      expect(ficha).toMatchObject({
        id: pacienteId,
        correo: 'ficha@correo.cl',
        telefono: '+56 9 1234 5678',
        rut: null,
      });
      expect(ficha.contadores).toEqual({
        desde: expect.any(String) as unknown,
        cambiosPedidosPorPaciente: 1,
        noConfirmoNiLlego: 1,
      });
      const desde = new Date(ficha.contadores.desde).getTime();
      expect(desde).toBeGreaterThanOrEqual(antes - VENTANA_MS);
      expect(desde).toBeLessThanOrEqual(despues - VENTANA_MS);
      expect(JSON.stringify(ficha)).not.toMatch(/consentimiento|tenantId/);
    });

    it('debería devolver 404 con un paciente de otra clínica, con el mismo cuerpo que un id inexistente', async () => {
      // Act
      const ajeno = await get(b.token, `/api/pacientes/${pacienteId}`).expect(
        404,
      );
      const inexistente = await get(
        a.token,
        '/api/pacientes/00000000-0000-4000-8000-000000000000',
      ).expect(404);

      // Assert
      // El mensaje repite el id PEDIDO (el mismo texto en los dos casos).
      expect(sinId(ajeno.body)).toEqual(sinId(inexistente.body));
    });

    it('debería devolver 400 con un id que no es UUID', async () => {
      await get(a.token, '/api/pacientes/no-es-uuid').expect(400);
    });

    it('debería devolver 401 sin token o con un token inválido', async () => {
      await get(null, `/api/pacientes/${pacienteId}`).expect(401);
      await get('token-corrupto', `/api/pacientes/${pacienteId}`).expect(401);
    });
  });

  // ---------------------------------------------------------------------------
  describe('GET /api/pacientes/:id/citas', () => {
    it('sin pagina: la página 1 trae las 20 más nuevas (inicio desc) con su forma y el total', async () => {
      // Act
      const res = await get(
        a.token,
        `/api/pacientes/${pacienteId}/citas`,
      ).expect(200);

      // Assert
      const body = res.body as CitasPacienteBody;
      expect(body).toMatchObject({ pagina: 1, porPagina: 20, total: 23 });
      expect(body.citas.map((c) => c.id)).toEqual(
        idsMasNuevaPrimero.slice(0, 20),
      );
      expect(Object.keys(body.citas[0]).sort()).toEqual([
        'duracionMin',
        'estado',
        'fecha',
        'hora',
        'id',
        'inicio',
        'tipoConsulta',
      ]);
      expect(body.citas[0].fecha).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(body.citas[0].hora).toMatch(/^\d{2}:\d{2}$/);
    });

    it('?pagina=2 trae las 3 siguientes; ?pagina=3, ninguna con el total', async () => {
      // Act
      const p2 = await get(
        a.token,
        `/api/pacientes/${pacienteId}/citas?pagina=2`,
      ).expect(200);
      const p3 = await get(
        a.token,
        `/api/pacientes/${pacienteId}/citas?pagina=3`,
      ).expect(200);

      // Assert
      const cuerpo2 = p2.body as CitasPacienteBody;
      expect(cuerpo2).toMatchObject({ pagina: 2, porPagina: 20, total: 23 });
      expect(cuerpo2.citas.map((c) => c.id)).toEqual(
        idsMasNuevaPrimero.slice(20),
      );
      expect(p3.body).toEqual({
        citas: [],
        pagina: 3,
        porPagina: 20,
        total: 23,
      });
    });

    it('incluye las citas cerradas con su estado actual (la corregida, como asistio)', async () => {
      // Act
      const res = await get(
        a.token,
        `/api/pacientes/${pacienteId}/citas`,
      ).expect(200);
      const p2 = await get(
        a.token,
        `/api/pacientes/${pacienteId}/citas?pagina=2`,
      ).expect(200);

      // Assert
      const estados = [
        ...(res.body as CitasPacienteBody).citas,
        ...(p2.body as CitasPacienteBody).citas,
      ].map((c) => c.estado);
      expect(estados).toEqual(
        expect.arrayContaining(['asistio', 'ghosting', 'no_asistio']),
      );
    });

    it.each(['0', 'x', '10001', '1.5', '-1'])(
      'debería devolver 400 con pagina=%p',
      async (pagina) => {
        await get(
          a.token,
          `/api/pacientes/${pacienteId}/citas?pagina=${pagina}`,
        ).expect(400);
      },
    );

    it('aislamiento: otro tenant → 404 (como un inexistente); UUID inválido → 400; sin token → 401', async () => {
      const ajeno = await get(
        b.token,
        `/api/pacientes/${pacienteId}/citas`,
      ).expect(404);
      const inexistente = await get(
        a.token,
        '/api/pacientes/00000000-0000-4000-8000-000000000000/citas',
      ).expect(404);
      // El mensaje repite el id PEDIDO (el mismo texto en los dos casos).
      expect(sinId(ajeno.body)).toEqual(sinId(inexistente.body));
      await get(a.token, '/api/pacientes/no-es-uuid/citas').expect(400);
      await get(null, `/api/pacientes/${pacienteId}/citas`).expect(401);
    });
  });

  // ---------------------------------------------------------------------------
  describe('convivencia con el módulo paciente', () => {
    it('PATCH /api/pacientes/:id sigue en PacientesController y la ficha refleja el cambio', async () => {
      // Act
      await patch(a.token, `/api/pacientes/${pacienteId}`, {
        telefono: '+56 9 9999 0000',
      }).expect(200);
      const ficha = await get(a.token, `/api/pacientes/${pacienteId}`).expect(
        200,
      );

      // Assert
      expect((ficha.body as FichaBody).telefono).toBe('+56 9 9999 0000');
    });
  });
});
