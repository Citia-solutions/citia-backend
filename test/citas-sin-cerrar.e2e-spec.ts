import request from 'supertest';

import { RolUsuario } from '../src/modules/usuario/domain/usuario.entity';
import {
  AppCitasE2e,
  levantarAppCitas,
  Profesional,
} from './support/app-citas-e2e';

const HORA = 3_600_000;
const DIA = 24 * HORA;

interface DashboardBody {
  id: string;
  pacienteNombre: string;
  fecha: string;
  hora: string;
  inicio: string;
  duracionMin: number;
  tipoConsulta: string;
  estado: string;
}

/**
 * E2E de `GET /api/citas/sin-cerrar` (US-08, F6; DT-30 punto 3): las citas
 * `pendiente` o `confirmada` ya empezadas (`inicio ≤ ahora`) del profesional
 * del token, de la más reciente a la más antigua, hasta 100, con la forma de
 * la agenda (`CitaDashboardDto`).
 *
 *  - entran pendiente y confirmada pasadas (también muy antiguas); no entran
 *    las futuras, las cerradas, las canceladas, las de otro profesional de la
 *    misma clínica ni las de otra clínica;
 *  - al marcarla, desaparece; tope de 100 (las más recientes);
 *  - `sin-cerrar` no se lee como `:id` (200, no 400); sin token → 401.
 *
 * ⚠️ REQUIERE PostgreSQL real (vars TEST_DB_*) con synchronize/dropSchema.
 */
describe('Citas sin cerrar (e2e)', () => {
  let h: AppCitasE2e;
  let a: Profesional;
  let b: Profesional;

  const sinCerrar = (token: string | null) => {
    const req = request(h.server()).get('/api/citas/sin-cerrar');
    return token ? req.set('Authorization', `Bearer ${token}`) : req;
  };
  const patch = (token: string, ruta: string) =>
    request(h.server())
      .patch(ruta)
      .set('Authorization', `Bearer ${token}`)
      .send({});
  const hace = (ms: number): Date => new Date(Date.now() - ms);

  // Las que deben salir, de la más reciente a la más antigua.
  let esperadas: string[];
  let pacienteA: string;

  beforeAll(async () => {
    h = await levantarAppCitas();
    a = await h.registrarYEntrar({
      nombreTenant: 'Clinica Sin Cerrar A',
      email: 'dra@sin-cerrar-a.cl',
      password: 'password1234',
      nombreCompleto: 'Dra. Sin Cerrar A',
    });
    b = await h.registrarYEntrar({
      nombreTenant: 'Clinica Sin Cerrar B',
      email: 'dra@sin-cerrar-b.cl',
      password: 'password1234',
      nombreCompleto: 'Dra. Sin Cerrar B',
    });

    // Entran:
    const pendienteReciente = await h.crearCita(a.token, {
      inicio: hace(HORA),
    });
    pacienteA = pendienteReciente.pacienteId;
    const confirmada = await h.crearCita(a.token, {
      pacienteId: pacienteA,
      inicio: hace(DIA),
    });
    await patch(a.token, `/api/citas/${confirmada.id}/confirmar`).expect(200);
    const antigua = await h.crearCita(a.token, {
      pacienteId: pacienteA,
      inicio: hace(400 * DIA),
    });
    esperadas = [pendienteReciente.id, confirmada.id, antigua.id];

    // No entran:
    // - futura;
    await h.crearCita(a.token, { pacienteId: pacienteA });
    // - cerradas (asistio, no_asistio, ghosting) y cancelada;
    const asistio = await h.crearCita(a.token, {
      pacienteId: pacienteA,
      inicio: hace(2 * HORA),
    });
    await patch(a.token, `/api/citas/${asistio.id}/asistencia`).expect(200);
    const ghosting = await h.crearCita(a.token, {
      pacienteId: pacienteA,
      inicio: hace(3 * HORA),
    });
    await patch(a.token, `/api/citas/${ghosting.id}/inasistencia`).expect(200);
    const noAsistio = await h.crearCita(a.token, {
      pacienteId: pacienteA,
      inicio: hace(4 * HORA),
    });
    await patch(a.token, `/api/citas/${noAsistio.id}/confirmar`).expect(200);
    await patch(a.token, `/api/citas/${noAsistio.id}/inasistencia`).expect(200);
    const cancelada = await h.crearCita(a.token, {
      pacienteId: pacienteA,
      inicio: hace(5 * HORA),
    });
    await patch(a.token, `/api/citas/${cancelada.id}/cancelar`).expect(200);
    // - de otro profesional de la MISMA clínica (sembrado por SQL: el
    //   registro HTTP crea una clínica por usuario);
    const [{ id: otroUsuario }] = await h.datos.query<{ id: string }[]>(
      `INSERT INTO usuarios (email, password_hash, nombre_completo, rol, tenant_id)
       VALUES ('otra@sin-cerrar-a.cl', '$2b$10$hash-de-prueba', 'Otra Dra.', $2, $1)
       RETURNING id::text AS id`,
      [a.tenantId, RolUsuario.PROFESIONAL],
    );
    await h.datos.query(
      `INSERT INTO citas
         (inicio, duracion_min, tipo_consulta, estado, tenant_id, paciente_id, usuario_id)
       VALUES (now() - interval '30 minutes', 45, 'Control', 'pendiente', $1, $2, $3)`,
      [a.tenantId, pacienteA, otroUsuario],
    );
    // - de otra clínica.
    await h.crearCita(b.token, { inicio: hace(HORA) });
  });

  afterAll(async () => {
    await h?.app.close();
  });

  it('debería devolver solo las pendiente|confirmada ya empezadas del profesional del token, inicio desc', async () => {
    // Act
    const res = await sinCerrar(a.token).expect(200);

    // Assert
    const lista = res.body as DashboardBody[];
    expect(lista.map((c) => c.id)).toEqual(esperadas);
    expect(lista.map((c) => c.estado)).toEqual([
      'pendiente',
      'confirmada',
      'pendiente',
    ]);
  });

  it('cada fila tiene la forma de la agenda (CitaDashboardDto), sin datos de contacto', async () => {
    // Act
    const [fila] = (await sinCerrar(a.token).expect(200))
      .body as DashboardBody[];

    // Assert
    expect(Object.keys(fila).sort()).toEqual([
      'duracionMin',
      'estado',
      'fecha',
      'hora',
      'id',
      'inicio',
      'pacienteNombre',
      'tipoConsulta',
    ]);
    expect(fila.pacienteNombre).toMatch(/^Paciente /);
    expect(fila.fecha).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(fila.hora).toMatch(/^\d{2}:\d{2}$/);
  });

  it('la otra clínica solo ve la suya', async () => {
    const lista = (await sinCerrar(b.token).expect(200))
      .body as DashboardBody[];
    expect(lista).toHaveLength(1);
    expect(esperadas).not.toContain(lista[0].id);
  });

  it('al marcar una (asistencia), desaparece de la lista', async () => {
    // Act
    await patch(a.token, `/api/citas/${esperadas[0]}/asistencia`).expect(200);

    // Assert
    const ids = (
      (await sinCerrar(a.token).expect(200)).body as DashboardBody[]
    ).map((c) => c.id);
    expect(ids).toEqual(esperadas.slice(1));
  });

  it('"sin-cerrar" no se lee como :id (no es un 400 de UUID)', async () => {
    await sinCerrar(a.token).expect(200);
    // Control: un id cualquiera sí pasa por ParseUUIDPipe.
    await request(h.server())
      .get('/api/citas/sin-cerrarr')
      .set('Authorization', `Bearer ${a.token}`)
      .expect(400);
  });

  it('debería devolver 401 sin token o con un token inválido', async () => {
    await sinCerrar(null).expect(401);
    await sinCerrar('token-corrupto').expect(401);
  });

  it('tope de 100: devuelve las 100 más recientes', async () => {
    // Arrange — 105 pendientes más, ya empezadas, una por minuto hacia atrás
    // (más recientes que las de antes, salvo la antigua).
    await h.datos.query(
      `INSERT INTO citas
         (inicio, duracion_min, tipo_consulta, estado, tenant_id, paciente_id, usuario_id)
       SELECT now() - interval '2 hours' - (g * interval '1 minute'),
              45, 'Control', 'pendiente', $1, $2, $3
         FROM generate_series(1, 105) AS g`,
      [a.tenantId, pacienteA, a.usuarioId],
    );
    const [{ n }] = await h.datos.query<{ n: number }[]>(
      `SELECT count(*)::int AS n FROM citas
        WHERE usuario_id = $1 AND estado::text IN ('pendiente', 'confirmada')
          AND inicio <= now()`,
      [a.usuarioId],
    );
    expect(n).toBe(107);

    // Act
    const lista = (await sinCerrar(a.token).expect(200))
      .body as DashboardBody[];

    // Assert
    expect(lista).toHaveLength(100);
    const inicios = lista.map((c) => new Date(c.inicio).getTime());
    expect([...inicios].sort((x, y) => y - x)).toEqual(inicios);
    // La confirmada (hace 1 día) y la antigua quedan fuera: hay 100 más recientes.
    expect(lista.map((c) => c.id)).not.toContain(esperadas[1]);
    expect(lista.map((c) => c.id)).not.toContain(esperadas[2]);
  });
});
