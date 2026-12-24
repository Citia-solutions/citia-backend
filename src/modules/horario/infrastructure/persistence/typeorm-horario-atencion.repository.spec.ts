import { DataSource, EntityManager } from 'typeorm';

import { SemanaHabitual } from '../../domain/horario-atencion';
import { TypeOrmHorarioAtencionRepository } from './typeorm-horario-atencion.repository';

/**
 * Adaptador SIN base de datos: parámetros, mapeo y validación. El
 * comportamiento contra el esquema real lo cubre
 * `horario-persistencia.integration.spec.ts`.
 */
describe('TypeOrmHorarioAtencionRepository', () => {
  const TENANT = '7e000000-0000-4000-8000-000000000001';
  const USUARIO = '05000000-0000-4000-8000-000000000001';
  const OTRO = '05000000-0000-4000-8000-000000000002';
  const RANGO = { desde: '2026-12-21', hasta: '2026-12-27' };
  const MANANA = [{ desde: '09:00', hasta: '13:00' }];
  const SEMANA: SemanaHabitual = [
    MANANA,
    MANANA,
    MANANA,
    MANANA,
    MANANA,
    [],
    [],
  ];

  type Conexion = { query: jest.Mock<Promise<unknown>, [string, unknown[]?]> };
  const conexion = (): Conexion => ({
    query: jest
      .fn<Promise<unknown>, [string, unknown[]?]>()
      .mockResolvedValue([]),
  });

  let base: Conexion;
  let tx: Conexion;
  let repositorio: TypeOrmHorarioAtencionRepository;

  const comoTx = () => tx as unknown as EntityManager;
  const sql = (c: Conexion, i = 0): string =>
    c.query.mock.calls[i][0].replace(/\s+/g, ' ').trim();

  beforeEach(() => {
    base = conexion();
    tx = conexion();
    repositorio = new TypeOrmHorarioAtencionRepository({
      manager: base,
    } as unknown as DataSource);
  });

  describe('lecturas', () => {
    it('obtener debería filtrar por tenant, profesional y rango, con la conexión de siempre', async () => {
      await repositorio.obtener(TENANT, USUARIO, RANGO);

      expect(base.query).toHaveBeenCalledTimes(1);
      expect(base.query.mock.calls[0][1]).toEqual([
        TENANT,
        USUARIO,
        RANGO.desde,
        RANGO.hasta,
      ]);
      expect(sql(base)).toContain(`to_char(f."fecha", 'YYYY-MM-DD')`);
    });

    it('debería usar la transacción si llega', async () => {
      await repositorio.obtener(TENANT, USUARIO, RANGO, comoTx());
      await repositorio.obtenerDeOrganizacion(TENANT, RANGO, comoTx());

      expect(tx.query).toHaveBeenCalledTimes(2);
      expect(base.query).not.toHaveBeenCalled();
    });

    it('sin filas debería devolver un horario sin configurar', async () => {
      const horario = await repositorio.obtener(TENANT, USUARIO, RANGO);

      expect(horario.habitual).toBeNull();
      expect(horario.porFecha.size).toBe(0);
    });

    it('debería armar el habitual y las fechas, también las cerradas', async () => {
      base.query.mockResolvedValue([
        { usuarioId: USUARIO, fecha: '2026-12-22', valor: MANANA },
        { usuarioId: USUARIO, fecha: '2026-12-25', valor: [] },
        { usuarioId: USUARIO, fecha: null, valor: SEMANA },
      ]);

      const horario = await repositorio.obtener(TENANT, USUARIO, RANGO);

      expect(horario.habitual).toEqual(SEMANA);
      expect([...horario.porFecha]).toEqual([
        ['2026-12-22', MANANA],
        ['2026-12-25', []],
      ]);
    });

    it('obtenerDeOrganizacion debería ir sin profesional ni tope y agrupar por profesional', async () => {
      base.query.mockResolvedValue([
        { usuarioId: USUARIO, fecha: null, valor: SEMANA },
        { usuarioId: OTRO, fecha: '2026-12-22', valor: MANANA },
      ]);

      const horarios = await repositorio.obtenerDeOrganizacion(TENANT, {
        desde: RANGO.desde,
        hasta: null,
      });

      expect(base.query.mock.calls[0][1]).toEqual([
        TENANT,
        null,
        RANGO.desde,
        null,
      ]);
      expect(horarios).toHaveLength(2);
      expect(horarios[0].habitual).toEqual(SEMANA);
      expect(horarios[0].porFecha.size).toBe(0);
      expect(horarios[1].habitual).toBeNull();
      expect(horarios[1].porFecha.get('2026-12-22')).toEqual(MANANA);
    });
  });

  describe('escrituras', () => {
    it.each<[string, () => Promise<void>]>([
      [
        'guardarHabitual',
        () => repositorio.guardarHabitual(TENANT, USUARIO, SEMANA, undefined),
      ],
      [
        'reemplazarFechas',
        () =>
          repositorio.reemplazarFechas(TENANT, USUARIO, RANGO, [], undefined),
      ],
    ])('%s sin tx debería lanzar', async (operacion, fn) => {
      await expect(fn()).rejects.toThrow(
        `HorarioAtencionRepository.${operacion} requiere una transacción`,
      );
      expect(base.query).not.toHaveBeenCalled();
    });

    it('guardarHabitual debería hacer upsert con la semana como JSON, sin tocar creado_en', async () => {
      await repositorio.guardarHabitual(TENANT, USUARIO, SEMANA, comoTx());

      expect(sql(tx)).toContain(
        'ON CONFLICT ("tenant_id", "usuario_id") DO UPDATE',
      );
      expect(sql(tx)).toContain('"actualizado_en" = now()');
      expect(sql(tx)).not.toContain('"creado_en"');
      expect(tx.query.mock.calls[0][1]).toEqual([
        TENANT,
        USUARIO,
        JSON.stringify(SEMANA),
      ]);
    });

    it('reemplazarFechas debería tomar el candado, borrar las que no vienen y hacer upsert', async () => {
      await repositorio.reemplazarFechas(
        TENANT,
        USUARIO,
        RANGO,
        [
          { fecha: '2026-12-22', tramos: MANANA },
          { fecha: '2026-12-25', tramos: [] },
        ],
        comoTx(),
      );

      expect(tx.query).toHaveBeenCalledTimes(3);
      expect(sql(tx, 0)).toContain('pg_advisory_xact_lock');
      expect(tx.query.mock.calls[0][1]).toEqual([
        `horario.fechas:${TENANT}:${USUARIO}`,
      ]);
      expect(sql(tx, 1)).toMatch(/^DELETE FROM "horarios_atencion_fechas"/);
      expect(tx.query.mock.calls[1][1]).toEqual([
        TENANT,
        USUARIO,
        RANGO.desde,
        RANGO.hasta,
        ['2026-12-22', '2026-12-25'],
      ]);
      expect(sql(tx, 2)).toContain(
        'ON CONFLICT ("tenant_id", "usuario_id", "fecha") DO UPDATE',
      );
      expect(tx.query.mock.calls[2][1]).toEqual([
        TENANT,
        USUARIO,
        JSON.stringify([
          { fecha: '2026-12-22', tramos: MANANA },
          { fecha: '2026-12-25', tramos: [] },
        ]),
      ]);
    });

    it('reemplazarFechas sin días debería solo borrar', async () => {
      await repositorio.reemplazarFechas(TENANT, USUARIO, RANGO, [], comoTx());

      expect(tx.query).toHaveBeenCalledTimes(2);
      expect(sql(tx, 1)).toMatch(/^DELETE FROM/);
    });

    it.each([
      ['fuera del rango', RANGO, ['2026-12-28']],
      ['repetidas', RANGO, ['2026-12-22', '2026-12-22']],
      ['inválida', RANGO, ['22-12-2026']],
      ['invertido', { desde: '2026-12-27', hasta: '2026-12-21' }, []],
    ])(
      'reemplazarFechas debería rechazar (%s) antes de escribir',
      async (detalle, rango, fechas) => {
        await expect(
          repositorio.reemplazarFechas(
            TENANT,
            USUARIO,
            rango,
            fechas.map((fecha) => ({ fecha, tramos: MANANA })),
            comoTx(),
          ),
        ).rejects.toThrow(detalle);
        expect(tx.query).not.toHaveBeenCalled();
      },
    );
  });
});
