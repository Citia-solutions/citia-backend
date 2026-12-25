import {
  TransactionContext,
  TransactionRunner,
} from '../../../shared/application/transaction-runner';
import {
  diasCalendarioInclusivos,
  formatearFechaEnZona,
  rangoDeFechasEnZona,
  sumarDiasAFecha,
} from '../../../shared/domain/timezone';
import {
  DIAS_SEMANA,
  HorarioAtencion,
  HorarioDia,
  horasOfrecidas,
  JORNADA,
  normalizarSemana,
  normalizarTramos,
  posicionEnSemana,
  SemanaHabitual,
} from '../domain/horario-atencion';
import {
  HorarioAtencionRepository,
  HorarioDeFecha,
} from '../domain/horario-atencion.repository';
import { HorarioInvalidoError } from '../domain/horario-invalido.error';
import { LectorCitasVigentes } from '../domain/lector-citas-vigentes';
import { fechasDelRango, SIN_FECHAS } from './rango-horario';

/** Hasta cuántos días después de hoy puede empezar una semana con horario propio. */
export const MAX_DIAS_ADELANTE = 370;

/** Quién pide: SIEMPRE del token, nunca del cuerpo. */
export interface ProfesionalAutenticado {
  tenantId: string;
  usuarioId: string;
}

export interface HabitualResuelto {
  /** `false` = nunca guardó: `semana` es la jornada predeterminada. */
  configurado: boolean;
  semana: SemanaHabitual;
}

export interface DiaResuelto extends HorarioDia {
  fecha: string;
}

export interface DiaConHoras extends DiaResuelto {
  /** Horas de inicio que se ofrecen ese día. */
  horas: string[];
}

/** Las fechas que cambió una copia, inclusivas. */
export interface RangoCopiado {
  desde: string;
  hasta: string;
}

/** Citas vigentes futuras que no caben en el horario recién guardado. */
export interface ConCitasFuera {
  citasFuera: number;
}

/**
 * Horario de atención del profesional del token (ADR-18).
 *
 * Guardar NUNCA toca las citas: solo cuenta cuántas de las ya agendadas quedan
 * fuera (`citasFuera`), leyendo dentro de la misma transacción.
 */
export class HorarioAtencionService {
  constructor(
    private readonly transacciones: TransactionRunner,
    private readonly horarios: HorarioAtencionRepository,
    private readonly citas: LectorCitasVigentes,
    // `APP_TZ`: "hoy" y las horas son las de la clínica.
    private readonly tz: string,
    private readonly reloj: () => Date = () => new Date(),
  ) {}

  async obtenerHabitual(
    profesional: ProfesionalAutenticado,
  ): Promise<HabitualResuelto> {
    const { habitual } = await this.horarios.obtener(
      profesional.tenantId,
      profesional.usuarioId,
      SIN_FECHAS,
    );
    return {
      configurado: habitual !== null,
      semana: habitual ?? Array.from({ length: DIAS_SEMANA }, () => [JORNADA]),
    };
  }

  /** @throws HorarioInvalidoError (→ 400), antes de abrir la transacción. */
  async guardarHabitual(
    { tenantId, usuarioId }: ProfesionalAutenticado,
    semana: SemanaHabitual,
  ): Promise<HabitualResuelto & ConCitasFuera> {
    const normalizada = normalizarSemana(semana);
    const ahora = this.reloj();

    return this.transacciones.run(async (tx) => {
      await this.horarios.guardarHabitual(tenantId, usuarioId, normalizada, tx);
      // Las semanas con horario propio siguen mandando sobre el habitual.
      const horario = await this.horarios.obtener(
        tenantId,
        usuarioId,
        { desde: formatearFechaEnZona(ahora, this.tz), hasta: null },
        tx,
      );
      return {
        configurado: true,
        semana: normalizada,
        citasFuera: await this.contarFuera(
          { tenantId, usuarioId },
          horario,
          ahora,
          null,
          tx,
        ),
      };
    });
  }

  /** @throws HorarioInvalidoError si `lunes` no es una semana editable. */
  async obtenerSemana(
    profesional: ProfesionalAutenticado,
    lunes: string,
  ): Promise<DiaResuelto[]> {
    const domingo = this.exigirSemana(lunes);
    return this.resolver(profesional, lunes, domingo);
  }

  /**
   * `dias` trae solo los días con horario propio: los que no vienen vuelven al
   * habitual, y la lista vacía deja toda la semana en el habitual.
   *
   * @throws HorarioInvalidoError (→ 400), antes de abrir la transacción.
   */
  async guardarSemana(
    { tenantId, usuarioId }: ProfesionalAutenticado,
    lunes: string,
    dias: readonly HorarioDeFecha[],
  ): Promise<{ dias: DiaResuelto[] } & ConCitasFuera> {
    const domingo = this.exigirSemana(lunes);
    const fechas = new Set(dias.map((d) => d.fecha));
    if (fechas.size !== dias.length) {
      throw new HorarioInvalidoError('Cada fecha debe venir una sola vez');
    }
    if (dias.some((d) => d.fecha < lunes || d.fecha > domingo)) {
      throw new HorarioInvalidoError(
        'Las fechas deben ser de la semana indicada',
      );
    }
    const normalizados = dias.map((d) => ({
      fecha: d.fecha,
      tramos: normalizarTramos(d.tramos),
    }));

    const ahora = this.reloj();
    const semana = { desde: lunes, hasta: domingo };
    const instantes = rangoDeFechasEnZona(lunes, domingo, this.tz);

    return this.transacciones.run(async (tx) => {
      await this.horarios.reemplazarFechas(
        tenantId,
        usuarioId,
        semana,
        normalizados,
        tx,
      );
      const horario = await this.horarios.obtener(
        tenantId,
        usuarioId,
        semana,
        tx,
      );
      return {
        dias: HorarioAtencionService.resolverFechas(horario, lunes, domingo),
        citasFuera: await this.contarFuera(
          { tenantId, usuarioId },
          horario,
          // Semana en curso: solo lo que falta. Lo que ya pasó no cuenta.
          ahora > instantes.desde ? ahora : instantes.desde,
          instantes.hasta,
          tx,
        ),
      };
    });
  }

  /**
   * Repite la semana GUARDADA de `lunes` en las siguientes, hasta `hasta`
   * inclusive (puede caer a mitad de semana). Cada día queda como el suyo de
   * esa semana: con el mismo horario propio, o siguiendo el habitual. Lo que
   * hubiera guardado en ese período se reemplaza.
   *
   * @throws HorarioInvalidoError · RangoHorarioInvalidoError (→ 400), antes de
   * abrir la transacción.
   */
  async copiarSemana(
    { tenantId, usuarioId }: ProfesionalAutenticado,
    lunes: string,
    hasta: string,
  ): Promise<RangoCopiado & ConCitasFuera> {
    const domingo = this.exigirSemana(lunes);
    if (hasta <= domingo) {
      throw new HorarioInvalidoError(
        'La fecha final debe ser posterior a la semana que copias',
      );
    }
    this.exigirSemana(sumarDiasAFecha(hasta, -posicionEnSemana(hasta)));
    const destino = { desde: sumarDiasAFecha(domingo, 1), hasta };
    const fechas = fechasDelRango(destino.desde, destino.hasta);
    const instantes = rangoDeFechasEnZona(
      destino.desde,
      destino.hasta,
      this.tz,
    );

    return this.transacciones.run(async (tx) => {
      const { porFecha } = await this.horarios.obtener(
        tenantId,
        usuarioId,
        { desde: lunes, hasta: domingo },
        tx,
      );
      const dias = fechas.flatMap((fecha): HorarioDeFecha[] => {
        const tramos = porFecha.get(
          sumarDiasAFecha(lunes, posicionEnSemana(fecha)),
        );
        return tramos ? [{ fecha, tramos }] : [];
      });
      await this.horarios.reemplazarFechas(
        tenantId,
        usuarioId,
        destino,
        dias,
        tx,
      );
      const horario = await this.horarios.obtener(
        tenantId,
        usuarioId,
        destino,
        tx,
      );
      return {
        ...destino,
        citasFuera: await this.contarFuera(
          { tenantId, usuarioId },
          horario,
          instantes.desde,
          instantes.hasta,
          tx,
        ),
      };
    });
  }

  /** @throws RangoHorarioInvalidoError (→ 400). */
  async dias(
    profesional: ProfesionalAutenticado,
    desde: string,
    hasta: string,
  ): Promise<DiaConHoras[]> {
    const dias = await this.resolver(profesional, desde, hasta);
    return dias.map((d) => ({ ...d, horas: horasOfrecidas(d.tramos) }));
  }

  // ---------------------------------------------------------------------
  // Internos
  // ---------------------------------------------------------------------

  /** Valida la semana que empieza en `lunes` y devuelve su domingo. */
  private exigirSemana(lunes: string): string {
    if (posicionEnSemana(lunes) !== 0) {
      throw new HorarioInvalidoError('La semana debe empezar un lunes');
    }
    const hoy = formatearFechaEnZona(this.reloj(), this.tz);
    const domingo = sumarDiasAFecha(lunes, DIAS_SEMANA - 1);
    if (domingo < hoy) {
      throw new HorarioInvalidoError('Esa semana ya terminó');
    }
    // `diasCalendarioInclusivos` cuenta los dos extremos: hoy = 1.
    if (diasCalendarioInclusivos(hoy, lunes) - 1 > MAX_DIAS_ADELANTE) {
      throw new HorarioInvalidoError(
        `La semana puede empezar a lo más ${MAX_DIAS_ADELANTE} días después de hoy`,
      );
    }
    return domingo;
  }

  private async resolver(
    { tenantId, usuarioId }: ProfesionalAutenticado,
    desde: string,
    hasta: string,
  ): Promise<DiaResuelto[]> {
    // El rango se valida ANTES de leer la base.
    fechasDelRango(desde, hasta);
    const horario = await this.horarios.obtener(tenantId, usuarioId, {
      desde,
      hasta,
    });
    return HorarioAtencionService.resolverFechas(horario, desde, hasta);
  }

  private static resolverFechas(
    horario: HorarioAtencion,
    desde: string,
    hasta: string,
  ): DiaResuelto[] {
    return fechasDelRango(desde, hasta).map((fecha) => ({
      fecha,
      ...horario.dia(fecha),
    }));
  }

  private async contarFuera(
    { tenantId, usuarioId }: ProfesionalAutenticado,
    horario: HorarioAtencion,
    desde: Date,
    hasta: Date | null,
    tx: TransactionContext,
  ): Promise<number> {
    const vigentes = await this.citas.entre(
      tenantId,
      usuarioId,
      desde,
      hasta,
      tx,
    );
    return vigentes.filter((c) =>
      horario.dejaFuera(c.inicio, c.duracionMin, this.tz),
    ).length;
  }
}
