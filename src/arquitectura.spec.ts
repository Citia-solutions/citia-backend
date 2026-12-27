import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, posix, relative } from 'node:path';

import { preProcessFile } from 'typescript';

/**
 * ADR-02 §2 y §4 como test (US-03, Definición de Terminado): `domain/` y
 * `application/` no dependen del framework ni de la persistencia.
 *
 * Reemplaza el `grep` de ADR-02 §4, que NO detecta nada: su patrón
 * `from '@nestjs'` exige la comilla justo después de `@nestjs`, y todo import
 * real es `from '@nestjs/<paquete>'` (ver el último test). Aquí los
 * especificadores se leen con el preprocesador de TypeScript, que ignora
 * comentarios y textos y ve también `import type`, `export … from`,
 * `require()` e `import()` dinámico.
 *
 * Alcance: todo `.ts` (también los `*.spec.ts`) bajo `src/modules/<m>/domain`,
 * `src/modules/<m>/application`, `src/shared/domain` y `src/shared/application`.
 *
 * Además, ADR-14 decisión 7 y E8 (US-07.02): NADA bajo `src/modules/riesgo/`
 * (ninguna capa, también los specs) importa del módulo `paciente`. La otra
 * mitad de la regla (el SQL de `riesgo` no nombra `pacientes` ni columnas de
 * la persona) vive en `src/lectores-sql.spec.ts` (ADR-17).
 */

const RAIZ = __dirname;

/** Paquetes que ADR-02 §2 prohíbe en `domain/` y `application/`. */
const PAQUETES_PROHIBIDOS: readonly RegExp[] = [
  /^@nestjs\//,
  /^typeorm(\/|$)/,
  /^class-validator(\/|$)/,
  /^class-transformer(\/|$)/,
];

/** ADR-02 §2: ninguna de las dos capas importa adaptadores. */
const CARPETA_PROHIBIDA = /(^|\/)infrastructure(\/|$)/;

interface Violacion {
  archivo: string;
  importa: string;
}

/** Módulos que importa un fuente (sin comentarios ni textos). */
function especificadores(codigo: string): string[] {
  return preProcessFile(codigo, true, true).importedFiles.map(
    (f) => f.fileName,
  );
}

/** Especificadores que ADR-02 no permite en `domain/` ni `application/`. */
function prohibidos(codigo: string): string[] {
  return especificadores(codigo).filter(
    (m) =>
      PAQUETES_PROHIBIDOS.some((p) => p.test(m)) ||
      (m.startsWith('.') && CARPETA_PROHIBIDA.test(m)),
  );
}

function archivosTs(carpeta: string): string[] {
  if (!existsSync(carpeta)) return [];
  return readdirSync(carpeta).flatMap((nombre) => {
    const ruta = join(carpeta, nombre);
    if (statSync(ruta).isDirectory()) return archivosTs(ruta);
    return ruta.endsWith('.ts') ? [ruta] : [];
  });
}

/** Las carpetas `domain/` y `application/` de cada módulo y de `shared/`. */
function carpetasVigiladas(): string[] {
  const modulos = join(RAIZ, 'modules');
  const raices = [
    ...readdirSync(modulos).map((m) => join(modulos, m)),
    join(RAIZ, 'shared'),
  ];
  return raices.flatMap((r) =>
    ['domain', 'application']
      .map((capa) => join(r, capa))
      .filter((c) => existsSync(c)),
  );
}

/** Especificadores de un fuente de `src/<rutaRelativa>` que llegan a `modules/paciente`. */
function importsDePaciente(codigo: string, rutaRelativa: string): string[] {
  const carpeta = posix.dirname(rutaRelativa.replace(/\\/g, '/'));
  return especificadores(codigo).filter((m) => {
    // Relativo: se resuelve contra la carpeta del archivo (dentro de src/).
    // Absoluto por `baseUrl` (`src/modules/paciente/…`): se mira tal cual.
    const destino = m.startsWith('.') ? posix.join(carpeta, m) : m;
    return /(^|\/)modules\/paciente(\/|$)/.test(destino);
  });
}

describe('ADR-02: dependencias de domain/ y application/', () => {
  const carpetas = carpetasVigiladas();
  const archivos = carpetas.flatMap(archivosTs);

  it('debería revisar las capas de todos los módulos (el check no es vacío)', () => {
    // Assert — si una ruta cambia y no encuentra nada, el test no debe pasar en falso
    const nombres = carpetas.map((c) => relative(RAIZ, c).replace(/\\/g, '/'));
    expect(nombres).toEqual(
      expect.arrayContaining([
        'modules/cita/domain',
        'modules/cita/application',
        'modules/recordatorio/domain',
        'modules/recordatorio/application',
        // US-10 (ADR-15 §9): módulo nuevo.
        'modules/soporte/domain',
        'modules/soporte/application',
        // US-07.02 (ADR-14 E8): módulo nuevo.
        'modules/riesgo/domain',
        'modules/riesgo/application',
        // ADR-18: módulo nuevo.
        'modules/horario/domain',
        'modules/horario/application',
        // ADR-19 §8 (US-05): módulo nuevo.
        'modules/alerta/domain',
        'modules/alerta/application',
        'shared/domain',
        'shared/application',
      ]),
    );
    expect(archivos.length).toBeGreaterThan(50);
  });

  it('no debería importar @nestjs/*, typeorm, class-validator, class-transformer ni infrastructure/', () => {
    // Act
    const violaciones: Violacion[] = archivos.flatMap((archivo) =>
      prohibidos(readFileSync(archivo, 'utf8')).map((importa) => ({
        archivo: relative(RAIZ, archivo).replace(/\\/g, '/'),
        importa,
      })),
    );

    // Assert
    expect(violaciones).toEqual([]);
  });

  describe('el detector', () => {
    it.each([
      ["import { Injectable } from '@nestjs/common';", '@nestjs/common'],
      ['import type { EntityManager } from "typeorm";', 'typeorm'],
      ["export * from 'typeorm/browser';", 'typeorm/browser'],
      ["const { Logger } = require('@nestjs/common');", '@nestjs/common'],
      ["const v = await import('class-validator');", 'class-validator'],
      ["import { Type } from 'class-transformer';", 'class-transformer'],
      [
        "import { Repo } from '../infrastructure/persistence/repo';",
        '../infrastructure/persistence/repo',
      ],
      [
        "import { truncar } from '../../../shared/infrastructure/salida/x';",
        '../../../shared/infrastructure/salida/x',
      ],
    ])('debería marcar %s', (codigo, esperado) => {
      expect(prohibidos(codigo)).toEqual([esperado]);
    });

    it('no debería marcar comentarios, textos ni imports permitidos', () => {
      // Arrange
      const codigo = [
        "// import { Injectable } from '@nestjs/common';",
        "/* import { DataSource } from 'typeorm'; */",
        'const texto = "from \'@nestjs/common\'";',
        "import { createHash } from 'node:crypto';",
        "import { Cita } from '../domain/cita.entity';",
        "import { TransactionContext } from '../../../shared/application/transaction-runner';",
        "import { infraestructuraFalsa } from './infrastructure-like';",
      ].join('\n');

      // Assert
      expect(prohibidos(codigo)).toEqual([]);
    });

    it('el grep que propone ADR-02 §4 no detecta un import real de Nest (por eso este test)', () => {
      // Arrange — el patrón literal del ADR
      const grepDelAdr = /from 'typeorm'|from '@nestjs'/;
      const importReal = "import { Injectable } from '@nestjs/common';";

      // Assert
      expect(grepDelAdr.test(importReal)).toBe(false);
      expect(prohibidos(importReal)).toEqual(['@nestjs/common']);
    });
  });
});

describe('ADR-14 decisión 7: riesgo no importa paciente (US-07.02)', () => {
  const carpetaRiesgo = join(RAIZ, 'modules', 'riesgo');
  const archivos = archivosTs(carpetaRiesgo);

  it('debería revisar todo el módulo riesgo (el check no es vacío)', () => {
    // Assert — todas las capas, también los specs
    const capas = new Set(
      archivos.map(
        (a) => relative(carpetaRiesgo, dirname(a)).split(/[\\/]/)[0],
      ),
    );
    expect([...capas]).toEqual(
      expect.arrayContaining([
        'domain',
        'application',
        'infrastructure',
        'presentation',
        '',
      ]),
    );
    expect(archivos.length).toBeGreaterThan(20);
  });

  it('ningún archivo de src/modules/riesgo/ importa de modules/paciente', () => {
    // Act
    const violaciones: Violacion[] = archivos.flatMap((archivo) => {
      const ruta = relative(RAIZ, archivo).replace(/\\/g, '/');
      return importsDePaciente(readFileSync(archivo, 'utf8'), ruta).map(
        (importa) => ({ archivo: ruta, importa }),
      );
    });

    // Assert
    expect(violaciones).toEqual([]);
  });

  describe('el detector', () => {
    it.each([
      [
        'modules/riesgo/domain/x.ts',
        "import { Paciente } from '../../paciente/domain/paciente.entity';",
      ],
      [
        'modules/riesgo/riesgo.module.ts',
        "import { PacienteModule } from '../paciente/paciente.module';",
      ],
      [
        'modules/riesgo/infrastructure/persistence/x.ts',
        "import type { PacienteOrmEntity } from '../../../paciente/infrastructure/persistence/paciente.orm-entity';",
      ],
      [
        'modules/riesgo/application/x.ts',
        "import { Rut } from 'src/modules/paciente/domain/rut';",
      ],
      [
        'modules/riesgo/application/x.ts',
        "const m = await import('../../paciente');",
      ],
    ])('debería marcar en %s: %s', (ruta, codigo) => {
      expect(importsDePaciente(codigo, ruta)).toHaveLength(1);
    });

    it('no debería marcar comentarios, otros módulos ni nombres parecidos', () => {
      // Arrange
      const codigo = [
        "// import { Paciente } from '../../paciente/domain/paciente.entity';",
        "import { EstadoCita } from '../../cita/domain/cita.entity';",
        "import { X } from '../../portal-paciente/domain/x';",
        "import { Y } from './paciente-sin-datos';",
        "import { Z } from '../domain/pacientes';",
        'const texto = "from \'../../paciente/x\'";',
      ].join('\n');

      // Assert
      expect(
        importsDePaciente(codigo, 'modules/riesgo/application/x.ts'),
      ).toEqual([]);
    });
  });
});
