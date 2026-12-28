import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

import * as ts from 'typescript';

/**
 * ADR-17 como test (US-07.02; cierra DT-50): los lectores SQL de solo lectura
 * sobre tablas de OTRO módulo, su inventario y sus reglas. Unitario, sin base:
 * lee el código fuente.
 *
 * Qué mira: los textos SQL (literales de cadena y plantillas que tienen una
 * palabra clave SQL y un identificador entre comillas dobles, como escribe el
 * repo) de todo `.ts` (sin `*.spec.ts`) bajo `src/modules/<m>/infrastructure/`
 * y `src/shared/infrastructure/`. Los comentarios no cuentan: el código se lee
 * con el parser de TypeScript y solo se toman los literales.
 *
 * Falla si (ADR-17 §2):
 *  1. una tabla no está en el mapa de dueños (tabla nueva: hay que declararla);
 *  2. un archivo nombra una tabla ajena y no es un `sql-*.ts` del inventario,
 *     o la tabla no está en su lista;
 *  3. escribe (`UPDATE`, `INTO`, `DELETE FROM`) una tabla ajena, o bloquea
 *     (`FOR [NO KEY] UPDATE`, `FOR [KEY] SHARE`) una tabla ajena;
 *  4. hay `SELECT *` o `<alias>.*`;
 *  5. hay un `sql-*.ts` fuera del inventario (o el inventario declara de más).
 * Y además:
 *  6. una tabla escrita sin comillas tras `FROM`/`JOIN`/`UPDATE`/`INTO` (el
 *     test solo ve identificadores entre comillas: así no pasa en falso);
 *  7. ADR-14 decisión 7: el SQL de `src/modules/riesgo/` no nombra `pacientes`
 *     ni columnas de la persona (la regla de imports vive en
 *     `arquitectura.spec.ts`);
 *  8. el mapa de dueños coincide con los `@Entity('<tabla>')` de cada módulo.
 *
 * Límites (ADR-17, consecuencias): es estático y por texto; no ve SQL armado
 * con el nombre de la tabla en una variable ni columnas renombradas (eso lo
 * cazan las pruebas de integración de cada lector).
 */

const RAIZ = __dirname;

/** Dueño de cada tabla (ADR-17 §2). Una tabla nueva entra aquí. */
const DUENOS: Readonly<Record<string, string>> = {
  tenants: 'tenant',
  usuarios: 'usuario',
  pacientes: 'paciente',
  aceptaciones_terminos: 'paciente',
  citas: 'cita',
  cambios_cita: 'cita',
  enlaces_cita: 'cita',
  solicitudes_cita: 'solicitud',
  recordatorios: 'recordatorio',
  configuraciones_recordatorio: 'recordatorio',
  supresiones_correo: 'recordatorio',
  eventos_salida: 'shared',
  mensajes_soporte: 'soporte',
  evaluaciones_riesgo: 'riesgo',
  horarios_atencion: 'horario',
  horarios_atencion_fechas: 'horario',
  alertas: 'alerta',
  alertas_dispositivos: 'alerta',
  alertas_envios: 'alerta',
};

/**
 * Inventario de lectores SQL (ADR-17 §1 regla 6 y §2): archivo → tablas
 * AJENAS que puede leer. Las propias del módulo no se declaran. Un lector
 * nuevo de tablas ajenas, o una tabla ajena nueva en uno existente, se
 * declara aquí y en el `CLAUDE.md` del módulo dueño.
 */
const INVENTARIO: Readonly<Record<string, readonly string[]>> = {
  // ADR-13 §1: el respaldo y la reconciliación de recordatorios.
  'modules/recordatorio/infrastructure/persistence/sql-lector-citas.ts': [
    'citas',
    'pacientes',
    'usuarios',
    'tenants',
  ],
  // US-07.01, job G1.
  'modules/cita/infrastructure/persistence/sql-candidatas-ghosting.ts': [
    'recordatorios',
    'solicitudes_cita',
  ],
  // Fase 3: nombres del profesional y la organización para el portal.
  'modules/portal-paciente/infrastructure/persistence/sql-lector-nombres-cita.ts':
    ['usuarios', 'tenants'],
  // US-07.02: señales del riesgo de la cita (ADR-14 E8).
  'modules/riesgo/infrastructure/persistence/sql-lector-senales.ts': [
    'citas',
    'cambios_cita',
    'recordatorios',
    'enlaces_cita',
  ],
  // ADR-18: citas vigentes que quedan fuera del horario recién guardado.
  'modules/horario/infrastructure/persistence/sql-lector-citas-vigentes.ts': [
    'citas',
  ],
  // ADR-19: destinatarios, solicitud por responder y el nombre al listar.
  'modules/alerta/infrastructure/persistence/sql-lector-alertas.ts': [
    'usuarios',
    'citas',
    'pacientes',
    'solicitudes_cita',
  ],
  // US-08: ficha del paciente. Solo tablas propias de `cita`; está aquí
  // porque todo `sql-*.ts` va en el inventario (regla 5).
  'modules/cita/infrastructure/persistence/sql-lector-historial-paciente.ts':
    [],
};

/** ADR-14 decisión 7 y E8: lo que el SQL de `riesgo` nunca nombra. */
const TABLAS_PROHIBIDAS_RIESGO: readonly string[] = ['pacientes'];
const COLUMNAS_PROHIBIDAS_RIESGO: readonly string[] = [
  'tipo_consulta',
  'nombre',
  'rut',
  'telefono',
  'correo',
  'fecha_nacimiento',
  'sexo',
  'genero',
  'comuna',
  'direccion',
  'prevision',
  'nacionalidad',
];

/** Palabras que pueden seguir a `FROM`/`JOIN`/`UPDATE`/`INTO` sin ser tabla. */
const NO_SON_TABLA = new Set([
  'LATERAL',
  'ONLY',
  'SET', // ON CONFLICT … DO UPDATE SET
  'OF', // FOR UPDATE OF c
  'SKIP',
  'NOWAIT',
  'NULL', // IS DISTINCT FROM NULL
]);

/** Palabras que pueden seguir a la tabla sin ser su alias. */
const NO_SON_ALIAS = new Set(
  [
    'AS',
    'WHERE',
    'ON',
    'USING',
    'JOIN',
    'INNER',
    'LEFT',
    'RIGHT',
    'FULL',
    'CROSS',
    'NATURAL',
    'SET',
    'VALUES',
    'DEFAULT',
    'SELECT',
    'ORDER',
    'GROUP',
    'HAVING',
    'LIMIT',
    'OFFSET',
    'FOR',
    'RETURNING',
    'UNION',
    'EXCEPT',
    'INTERSECT',
    'WINDOW',
    'OVERRIDING',
  ].map((p) => p.toLowerCase()),
);

interface ArchivoFuente {
  /** Relativa a `src/`, con `/`. */
  ruta: string;
  codigo: string;
}

interface Bloqueo {
  /** Aliases de `OF`; `null` si el bloqueo no tiene `OF` (bloquea todo). */
  de: string[] | null;
  /** Aliases → tabla del mismo texto SQL. */
  alias: Map<string, string>;
}

interface AnalisisSql {
  tablas: Set<string>;
  escritas: Set<string>;
  alias: Map<string, string>;
  bloqueos: Bloqueo[];
  estrellas: string[];
  sinComillas: string[];
  identificadores: Set<string>;
}

// ── Lectura de los textos SQL ────────────────────────────────────────────────

const PALABRA_SQL = /\b(SELECT|INSERT|UPDATE|DELETE|FROM|JOIN)\b/;
const IDENTIFICADOR_CITADO = /"\w+"/;

/**
 * Los literales del archivo que son SQL. Las sustituciones `${…}` de una
 * plantilla se reemplazan por un espacio (son código, no SQL de este texto).
 */
function textosSql(codigo: string): string[] {
  const fuente = ts.createSourceFile(
    'x.ts',
    codigo,
    ts.ScriptTarget.Latest,
    false,
  );
  const textos: string[] = [];
  const visitar = (nodo: ts.Node): void => {
    if (ts.isStringLiteral(nodo) || ts.isNoSubstitutionTemplateLiteral(nodo)) {
      textos.push(nodo.text);
    } else if (ts.isTemplateExpression(nodo)) {
      textos.push(
        [nodo.head.text, ...nodo.templateSpans.map((s) => s.literal.text)].join(
          ' ',
        ),
      );
      // Las expresiones de las sustituciones pueden tener plantillas propias.
      nodo.templateSpans.forEach((s) => visitar(s.expression));
      return;
    }
    ts.forEachChild(nodo, visitar);
  };
  visitar(fuente);
  return textos.filter(
    (t) => PALABRA_SQL.test(t) && IDENTIFICADOR_CITADO.test(t),
  );
}

function analizarSql(sql: string): AnalisisSql {
  const tablas = new Set<string>();
  const escritas = new Set<string>();
  const alias = new Map<string, string>();
  const identificadores = new Set<string>();

  for (const m of sql.matchAll(
    /\b(FROM|JOIN|UPDATE|INTO)\s+"(\w+)"(?:\s+(?:AS\s+)?"?([A-Za-z_]\w*)"?)?/gi,
  )) {
    const [, palabra, tabla, posibleAlias] = m;
    tablas.add(tabla);
    alias.set(tabla, tabla);
    if (posibleAlias && !NO_SON_ALIAS.has(posibleAlias.toLowerCase())) {
      alias.set(posibleAlias, tabla);
    }
    const anterior = sql.slice(0, m.index).trimEnd();
    if (
      /^(UPDATE|INTO)$/i.test(palabra) ||
      (/^FROM$/i.test(palabra) && /\bDELETE$/i.test(anterior))
    ) {
      escritas.add(tabla);
    }
  }

  const bloqueos: Bloqueo[] = [];
  for (const m of sql.matchAll(
    /\bFOR\s+(?:NO\s+KEY\s+UPDATE|KEY\s+SHARE|UPDATE|SHARE)\b(?:\s+OF\s+("?\w+"?(?:\s*,\s*"?\w+"?)*))?/gi,
  )) {
    bloqueos.push({
      de: m[1] ? m[1].split(',').map((a) => a.trim().replace(/"/g, '')) : null,
      alias,
    });
  }

  const estrellas = [
    ...[...sql.matchAll(/\bSELECT\s+(?:DISTINCT\s+)?\*/gi)].map((m) => m[0]),
    ...[...sql.matchAll(/(?:\b[A-Za-z_]\w*|"\w+")\s*\.\s*\*/g)].map(
      (m) => m[0],
    ),
  ];

  // Mayúsculas a propósito: así escribe el repo las palabras clave, y evita
  // tomar texto en castellano ("desde", "en") como SQL.
  const sinComillas = [
    ...sql.matchAll(
      /\b(?:FROM|JOIN|UPDATE|INTO)\s+([A-Za-z_]\w*)\b(?!\s*[(.])/g,
    ),
  ]
    .map((m) => m[1])
    .filter((p) => !NO_SON_TABLA.has(p.toUpperCase()));

  for (const m of sql.matchAll(/"(\w+)"/g)) identificadores.add(m[1]);
  for (const m of sql.matchAll(/\b[A-Za-z_]\w*\.([a-z_]\w*)\b/g)) {
    identificadores.add(m[1]);
  }

  return {
    tablas,
    escritas,
    alias,
    bloqueos,
    estrellas,
    sinComillas,
    identificadores,
  };
}

// ── Reglas ───────────────────────────────────────────────────────────────────

/** `modules/<m>/…` → `<m>`; `shared/…` → `shared`. */
function moduloDe(ruta: string): string {
  const partes = ruta.split('/');
  return partes[0] === 'modules' ? partes[1] : partes[0];
}

function esLectorSql(ruta: string): boolean {
  return /^modules\/[^/]+\/infrastructure\/(?:.+\/)?sql-[^/]+\.ts$/.test(ruta);
}

/** Las tablas que nombra cada archivo (para el inventario y el "no vacío"). */
function tablasPorArchivo(
  archivos: readonly ArchivoFuente[],
): Map<string, Set<string>> {
  return new Map(
    archivos.map((a) => [
      a.ruta,
      new Set(textosSql(a.codigo).flatMap((t) => [...analizarSql(t).tablas])),
    ]),
  );
}

/** Todas las violaciones de ADR-17 (y de ADR-14 decisión 7) de los archivos. */
function violaciones(
  archivos: readonly ArchivoFuente[],
  inventario: Readonly<Record<string, readonly string[]>> = INVENTARIO,
): string[] {
  const errores: string[] = [];

  for (const { ruta, codigo } of archivos) {
    const modulo = moduloDe(ruta);
    const analisis = textosSql(codigo).map(analizarSql);
    const tablas = new Set(analisis.flatMap((a) => [...a.tablas]));
    const ajenas = [...tablas].filter(
      (t) => DUENOS[t] !== undefined && DUENOS[t] !== modulo,
    );
    const permitidas = inventario[ruta];

    // 1. Tabla sin dueño declarado.
    for (const t of tablas) {
      if (DUENOS[t] === undefined) {
        errores.push(`${ruta}: la tabla "${t}" no está en el mapa de dueños`);
      }
    }

    // 2. Tabla ajena fuera del inventario.
    for (const t of ajenas) {
      if (permitidas === undefined) {
        errores.push(
          `${ruta}: lee "${t}" (de ${DUENOS[t]}) y no es un lector sql-*.ts del inventario`,
        );
      } else if (!permitidas.includes(t)) {
        errores.push(
          `${ruta}: lee "${t}" (de ${DUENOS[t]}), que no está en su lista del inventario`,
        );
      }
    }

    // 3. Escritura o bloqueo de una tabla ajena.
    const aliasArchivo = new Map<string, string>();
    for (const a of analisis) {
      for (const t of a.escritas) {
        if (DUENOS[t] !== undefined && DUENOS[t] !== modulo) {
          errores.push(`${ruta}: escribe en "${t}" (de ${DUENOS[t]})`);
        }
      }
      a.alias.forEach((t, al) => aliasArchivo.set(al, t));
    }
    for (const a of analisis) {
      for (const b of a.bloqueos) {
        if (b.de === null) {
          if (ajenas.length > 0) {
            errores.push(
              `${ruta}: bloquea sin OF en un archivo que lee tablas ajenas (${ajenas.join(', ')})`,
            );
          }
          continue;
        }
        for (const al of b.de) {
          const t = b.alias.get(al) ?? aliasArchivo.get(al);
          if (t === undefined) {
            errores.push(`${ruta}: bloquea un alias desconocido "${al}"`);
          } else if (DUENOS[t] !== undefined && DUENOS[t] !== modulo) {
            errores.push(`${ruta}: bloquea "${t}" (de ${DUENOS[t]})`);
          }
        }
      }
    }

    // 4. Columnas explícitas.
    for (const e of analisis.flatMap((a) => a.estrellas)) {
      errores.push(`${ruta}: usa "${e}" (columnas explícitas, ADR-17 regla 3)`);
    }

    // 6. Tablas sin comillas: el test no las vería.
    for (const p of analisis.flatMap((a) => a.sinComillas)) {
      errores.push(
        `${ruta}: nombra "${p}" sin comillas dobles tras FROM/JOIN/UPDATE/INTO`,
      );
    }

    // 7. ADR-14 decisión 7: `riesgo` no lee datos de la persona.
    if (modulo === 'riesgo') {
      for (const t of TABLAS_PROHIBIDAS_RIESGO) {
        if (tablas.has(t)) {
          errores.push(
            `${ruta}: riesgo nombra la tabla "${t}" (ADR-14 decisión 7)`,
          );
        }
      }
      const ids = new Set(analisis.flatMap((a) => [...a.identificadores]));
      for (const c of COLUMNAS_PROHIBIDAS_RIESGO) {
        if (ids.has(c)) {
          errores.push(
            `${ruta}: riesgo nombra la columna "${c}" (ADR-14 decisión 7)`,
          );
        }
      }
    }
  }

  // 5. Inventario completo y exacto.
  const rutas = new Set(archivos.map((a) => a.ruta));
  const leidas = tablasPorArchivo(archivos);
  for (const ruta of rutas) {
    if (esLectorSql(ruta) && inventario[ruta] === undefined) {
      errores.push(`${ruta}: es un lector sql-*.ts y no está en el inventario`);
    }
  }
  for (const [ruta, permitidas] of Object.entries(inventario)) {
    if (
      !/^modules\/[^/]+\/infrastructure\/persistence\/sql-[^/]+\.ts$/.test(ruta)
    ) {
      errores.push(
        `inventario: ${ruta} no sigue modules/<m>/infrastructure/persistence/sql-<nombre>.ts`,
      );
    }
    if (!rutas.has(ruta)) {
      errores.push(`inventario: ${ruta} no existe`);
      continue;
    }
    const modulo = moduloDe(ruta);
    for (const t of permitidas) {
      if (DUENOS[t] === modulo) {
        errores.push(`inventario: ${ruta} declara "${t}", que es propia`);
      } else if (!leidas.get(ruta)?.has(t)) {
        errores.push(`inventario: ${ruta} declara "${t}" y ya no la lee`);
      }
    }
  }

  return errores;
}

// ── Archivos del repo ────────────────────────────────────────────────────────

function archivosTs(carpeta: string): string[] {
  if (!existsSync(carpeta)) return [];
  return readdirSync(carpeta).flatMap((nombre) => {
    const ruta = join(carpeta, nombre);
    if (statSync(ruta).isDirectory()) return archivosTs(ruta);
    return ruta.endsWith('.ts') && !ruta.endsWith('.spec.ts') ? [ruta] : [];
  });
}

function rel(ruta: string): string {
  return relative(RAIZ, ruta).replace(/\\/g, '/');
}

/** `.ts` sin specs de `modules/<m>/infrastructure/` y `shared/infrastructure/`. */
function archivosVigilados(): ArchivoFuente[] {
  const modulos = join(RAIZ, 'modules');
  const carpetas = [
    ...readdirSync(modulos).map((m) => join(modulos, m, 'infrastructure')),
    join(RAIZ, 'shared', 'infrastructure'),
  ];
  return carpetas.flatMap(archivosTs).map((ruta) => ({
    ruta: rel(ruta),
    codigo: readFileSync(ruta, 'utf8'),
  }));
}

/** `@Entity('<tabla>')` → módulo que la declara. */
function entidadesDeclaradas(): Map<string, string> {
  const entidades = new Map<string, string>();
  const carpetas = [join(RAIZ, 'modules'), join(RAIZ, 'shared')];
  for (const ruta of carpetas.flatMap(archivosTs)) {
    const codigo = readFileSync(ruta, 'utf8');
    for (const m of codigo.matchAll(/@Entity\(\s*['"](\w+)['"]/g)) {
      entidades.set(m[1], moduloDe(rel(ruta)));
    }
  }
  return entidades;
}

// ── Tests ────────────────────────────────────────────────────────────────────

describe('ADR-17: lectores SQL de solo lectura sobre tablas de otro módulo', () => {
  const archivos = archivosVigilados();

  it('debería revisar el SQL real (el check no es vacío)', () => {
    // Assert — si una ruta cambia y no encuentra nada, no debe pasar en falso
    const leidas = tablasPorArchivo(archivos);
    const conSql = [...leidas.values()].filter((t) => t.size > 0);
    expect(archivos.length).toBeGreaterThan(50);
    expect(conSql.length).toBeGreaterThanOrEqual(14);
    expect(
      [
        ...(leidas.get(
          'modules/riesgo/infrastructure/persistence/sql-lector-senales.ts',
        ) ?? []),
      ].sort(),
    ).toEqual(['cambios_cita', 'citas', 'enlaces_cita', 'recordatorios']);
    expect(
      leidas.get(
        'modules/recordatorio/infrastructure/persistence/sql-lector-citas.ts',
      ),
    ).toContain('pacientes');
  });

  it('el mapa de dueños coincide con los @Entity de cada módulo', () => {
    // Arrange
    const entidades = entidadesDeclaradas();

    // Assert
    expect(Object.fromEntries(entidades)).toEqual(DUENOS);
  });

  it('no debería haber violaciones de ADR-17 ni de la regla estricta de riesgo', () => {
    expect(violaciones(archivos)).toEqual([]);
  });

  describe('el detector', () => {
    const lector = (ruta: string, sql: string): ArchivoFuente => ({
      ruta,
      codigo: `const SQL = \`${sql}\`;`,
    });
    const RIESGO =
      'modules/riesgo/infrastructure/persistence/sql-lector-senales.ts';
    const inventarioDe = (
      ruta: string,
      tablas: readonly string[],
    ): Record<string, readonly string[]> => ({ [ruta]: tablas });

    it('marca un JOIN "pacientes" en riesgo (fuera del inventario y por la regla estricta)', () => {
      // Arrange
      const archivo = lector(
        RIESGO,
        'SELECT c."id" FROM "citas" AS c JOIN "pacientes" AS p ON p."id" = c."paciente_id"',
      );

      // Act
      const errores = violaciones([archivo], inventarioDe(RIESGO, ['citas']));

      // Assert
      expect(errores).toEqual(
        expect.arrayContaining([
          expect.stringContaining(
            'lee "pacientes" (de paciente), que no está en su lista',
          ),
          expect.stringContaining('riesgo nombra la tabla "pacientes"'),
        ]),
      );
    });

    it.each(['rut', 'nombre', 'tipo_consulta', 'correo', 'fecha_nacimiento'])(
      'marca la columna de la persona "%s" en el SQL de riesgo, con o sin comillas',
      (columna) => {
        // Arrange
        const citada = lector(
          RIESGO,
          `SELECT c."${columna}" FROM "citas" AS c`,
        );
        const suelta = lector(RIESGO, `SELECT c.${columna} FROM "citas" AS c`);

        // Act & Assert
        for (const archivo of [citada, suelta]) {
          expect(
            violaciones([archivo], inventarioDe(RIESGO, ['citas'])),
          ).toEqual([
            `${RIESGO}: riesgo nombra la columna "${columna}" (ADR-14 decisión 7)`,
          ]);
        }
      },
    );

    it('marca un UPDATE, un INSERT INTO y un DELETE FROM sobre una tabla ajena', () => {
      // Arrange
      const ruta = 'modules/riesgo/infrastructure/persistence/sql-escribe.ts';
      const archivos = [
        lector(
          ruta,
          'UPDATE "citas" SET "estado" = \'ghosting\' WHERE "id" = $1',
        ),
        lector(ruta, 'INSERT INTO "recordatorios" ("id") VALUES ($1)'),
        lector(ruta, 'DELETE FROM "enlaces_cita" WHERE "id" = $1'),
      ];

      // Act
      const errores = archivos.flatMap((a) =>
        violaciones(
          [a],
          inventarioDe(ruta, ['citas', 'recordatorios', 'enlaces_cita']),
        ),
      );

      // Assert
      expect(errores).toEqual(
        expect.arrayContaining([
          `${ruta}: escribe en "citas" (de cita)`,
          `${ruta}: escribe en "recordatorios" (de recordatorio)`,
          `${ruta}: escribe en "enlaces_cita" (de cita)`,
        ]),
      );
    });

    it('no marca escribir en una tabla propia', () => {
      // Arrange
      const ruta =
        'modules/riesgo/infrastructure/persistence/typeorm-x.repository.ts';

      // Act & Assert
      expect(
        violaciones(
          [
            lector(
              ruta,
              'INSERT INTO "evaluaciones_riesgo" ("id") VALUES ($1)',
            ),
          ],
          {},
        ),
      ).toEqual([]);
    });

    it('marca un bloqueo sobre el alias de una tabla ajena y uno sin OF en un archivo con tablas ajenas', () => {
      // Arrange
      const ruta = 'modules/cita/infrastructure/persistence/sql-x.ts';
      const conOf = lector(
        ruta,
        'SELECT r."id" FROM "citas" AS c JOIN "recordatorios" AS r ON r."cita_id" = c."id" FOR UPDATE OF r SKIP LOCKED',
      );
      const sinOf = lector(
        ruta,
        'SELECT c."id" FROM "citas" c JOIN "recordatorios" r ON r."cita_id" = c."id" FOR SHARE',
      );
      const inventario = inventarioDe(ruta, ['recordatorios']);

      // Act & Assert
      expect(violaciones([conOf], inventario)).toEqual([
        `${ruta}: bloquea "recordatorios" (de recordatorio)`,
      ]);
      expect(violaciones([sinOf], inventario)).toEqual([
        `${ruta}: bloquea sin OF en un archivo que lee tablas ajenas (recordatorios)`,
      ]);
    });

    it('no marca FOR NO KEY UPDATE OF sobre el alias de una tabla propia (como el job G1)', () => {
      // Arrange
      const ruta = 'modules/cita/infrastructure/persistence/sql-x.ts';
      const archivo = lector(
        ruta,
        'SELECT c."id" FROM "citas" AS c WHERE EXISTS (SELECT 1 FROM "recordatorios" AS r WHERE r."cita_id" = c."id") LIMIT 1 FOR NO KEY UPDATE OF c SKIP LOCKED',
      );

      // Act & Assert
      expect(
        violaciones([archivo], inventarioDe(ruta, ['recordatorios'])),
      ).toEqual([]);
    });

    it.each([
      ['SELECT c.* FROM "citas" c', 'c.*'],
      ['SELECT * FROM "citas"', 'SELECT *'],
      ['SELECT "c".* FROM "citas" AS "c"', '"c".*'],
    ])('marca %s', (sql, esperado) => {
      // Arrange
      const ruta =
        'modules/cita/infrastructure/persistence/typeorm-x.repository.ts';

      // Act & Assert
      expect(violaciones([lector(ruta, sql)], {})).toEqual([
        `${ruta}: usa "${esperado}" (columnas explícitas, ADR-17 regla 3)`,
      ]);
    });

    it('no marca count(*) ni EXTRACT(EPOCH FROM c."inicio")', () => {
      // Arrange
      const ruta =
        'modules/cita/infrastructure/persistence/typeorm-x.repository.ts';
      const archivo = lector(
        ruta,
        'SELECT count(*)::int AS "n", EXTRACT(EPOCH FROM c."inicio") AS "e" FROM "citas" AS c CROSS JOIN LATERAL (SELECT 1) AS x',
      );

      // Act & Assert
      expect(violaciones([archivo], {})).toEqual([]);
    });

    it('marca una tabla ajena en un archivo que no es lector del inventario', () => {
      // Arrange
      const ruta =
        'modules/soporte/infrastructure/persistence/typeorm-x.repository.ts';

      // Act & Assert
      expect(
        violaciones([lector(ruta, 'SELECT u."id" FROM "usuarios" AS u')], {}),
      ).toEqual([
        `${ruta}: lee "usuarios" (de usuario) y no es un lector sql-*.ts del inventario`,
      ]);
    });

    it('marca una tabla sin dueño y una tabla sin comillas', () => {
      // Arrange
      const ruta =
        'modules/cita/infrastructure/persistence/typeorm-x.repository.ts';

      // Act & Assert
      expect(
        violaciones([lector(ruta, 'SELECT n."id" FROM "notas" AS n')], {}),
      ).toEqual([`${ruta}: la tabla "notas" no está en el mapa de dueños`]);
      expect(
        violaciones(
          [lector(ruta, 'SELECT p."id" FROM pacientes p WHERE p."x" = 1')],
          {},
        ),
      ).toEqual([
        `${ruta}: nombra "pacientes" sin comillas dobles tras FROM/JOIN/UPDATE/INTO`,
      ]);
    });

    it('marca un sql-*.ts fuera del inventario y un inventario que declara de más', () => {
      // Arrange
      const nuevo = 'modules/cita/infrastructure/persistence/sql-nuevo.ts';
      const declarado =
        'modules/riesgo/infrastructure/persistence/sql-lector-senales.ts';
      const archivos = [
        lector(nuevo, 'SELECT c."id" FROM "citas" AS c'),
        lector(declarado, 'SELECT c."id" FROM "citas" AS c'),
      ];

      // Act
      const errores = violaciones(archivos, {
        [declarado]: ['citas', 'recordatorios'],
        'modules/riesgo/infrastructure/persistence/sql-borrado.ts': [],
        'modules/riesgo/sql-mal-ubicado.ts': [],
      });

      // Assert
      expect(errores).toEqual([
        `${nuevo}: es un lector sql-*.ts y no está en el inventario`,
        `inventario: ${declarado} declara "recordatorios" y ya no la lee`,
        'inventario: modules/riesgo/infrastructure/persistence/sql-borrado.ts no existe',
        'inventario: modules/riesgo/sql-mal-ubicado.ts no sigue modules/<m>/infrastructure/persistence/sql-<nombre>.ts',
        'inventario: modules/riesgo/sql-mal-ubicado.ts no existe',
      ]);
    });

    it('no marca comentarios ni textos que no son SQL', () => {
      // Arrange
      const ruta =
        'modules/riesgo/infrastructure/persistence/typeorm-x.repository.ts';
      const codigo = [
        '// SELECT p.* FROM "pacientes" p JOIN "usuarios" u ON true FOR UPDATE',
        '/* UPDATE "citas" SET "rut" = 1; DELETE FROM "enlaces_cita" */',
        "const error = 'requiere una transacción (SELECT ... FOR UPDATE)';",
        "const texto = 'el nombre del paciente';",
      ].join('\n');

      // Act & Assert
      expect(violaciones([{ ruta, codigo }], {})).toEqual([]);
    });

    it('lee el SQL compuesto con sustituciones de una plantilla', () => {
      // Arrange — la tabla ajena va en el texto que rodea la sustitución
      const ruta =
        'modules/soporte/infrastructure/persistence/typeorm-x.repository.ts';
      const codigo =
        'const q = `SELECT ${columnas("c")} FROM "citas" AS c WHERE ${filtro}`;';

      // Act & Assert
      expect(violaciones([{ ruta, codigo }], {})).toEqual([
        `${ruta}: lee "citas" (de cita) y no es un lector sql-*.ts del inventario`,
      ]);
    });
  });
});
