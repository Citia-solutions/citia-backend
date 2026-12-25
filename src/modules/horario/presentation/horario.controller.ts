import {
  BadRequestException,
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Put,
  Query,
  UseGuards,
} from '@nestjs/common';

import { CurrentUser } from '../../auth/current-user.decorator';
import { JwtAuthGuard } from '../../auth/jwt-auth.guard';
import type { AuthenticatedUser } from '../../auth/jwt-payload.interface';
import {
  DiaResuelto,
  HabitualResuelto,
  HorarioAtencionService,
  ProfesionalAutenticado,
} from '../application/horario-atencion.service';
import { RangoHorarioInvalidoError } from '../application/rango-horario-invalido.error';
import { HorarioInvalidoError } from '../domain/horario-invalido.error';
import { CopiarSemanaDto } from './dto/copiar-semana.dto';
import { GuardarHorarioDto, GuardarSemanaDto } from './dto/guardar-horario.dto';
import {
  aDiasHabituales,
  aTramosDto,
  CitasFueraDto,
  CopiaSemanaDto,
  DiaHorarioDto,
  HorarioDiasDto,
  HorarioHabitualDto,
  HorarioSemanaDto,
} from './dto/horario.dto';
import { RangoHorarioQueryDto } from './dto/rango-horario-query.dto';
import { SemanaParamDto } from './dto/semana-param.dto';

/**
 * Horario de atención del profesional del TOKEN (ADR-18). Nunca recibe
 * `tenantId` ni `usuarioId`. Guardar no toca las citas: `citasFuera` informa.
 */
@Controller('horario')
@UseGuards(JwtAuthGuard)
export class HorarioController {
  constructor(private readonly servicio: HorarioAtencionService) {}

  @Get()
  async obtener(
    @CurrentUser() usuario: AuthenticatedUser,
  ): Promise<HorarioHabitualDto> {
    return aHabitual(await this.servicio.obtenerHabitual(profesional(usuario)));
  }

  @Put()
  async guardar(
    @Body() dto: GuardarHorarioDto,
    @CurrentUser() usuario: AuthenticatedUser,
  ): Promise<HorarioHabitualDto & CitasFueraDto> {
    // Sin repetidos (DTO): si faltan días, el dominio lo dice.
    const semana = [...dto.dias]
      .sort((a, b) => a.dia - b.dia)
      .map((d) => d.tramos);
    return this.ejecutar(async () => {
      const guardado = await this.servicio.guardarHabitual(
        profesional(usuario),
        semana,
      );
      return { ...aHabitual(guardado), citasFuera: guardado.citasFuera };
    });
  }

  @Get('dias')
  async dias(
    @Query() { desde, hasta }: RangoHorarioQueryDto,
    @CurrentUser() usuario: AuthenticatedUser,
  ): Promise<HorarioDiasDto> {
    return this.ejecutar(async () => {
      const dias = await this.servicio.dias(profesional(usuario), desde, hasta);
      return { dias: dias.map((d) => ({ ...aDia(d), horas: d.horas })) };
    });
  }

  @Get('semanas/:lunes')
  async obtenerSemana(
    @Param() { lunes }: SemanaParamDto,
    @CurrentUser() usuario: AuthenticatedUser,
  ): Promise<HorarioSemanaDto> {
    return this.ejecutar(async () => {
      const dias = await this.servicio.obtenerSemana(
        profesional(usuario),
        lunes,
      );
      return { lunes, dias: dias.map(aDia) };
    });
  }

  @Put('semanas/:lunes')
  async guardarSemana(
    @Param() { lunes }: SemanaParamDto,
    @Body() dto: GuardarSemanaDto,
    @CurrentUser() usuario: AuthenticatedUser,
  ): Promise<HorarioSemanaDto & CitasFueraDto> {
    return this.ejecutar(async () => {
      const { dias, citasFuera } = await this.servicio.guardarSemana(
        profesional(usuario),
        lunes,
        dto.dias,
      );
      return { lunes, dias: dias.map(aDia), citasFuera };
    });
  }

  /** Repite la semana guardada en las siguientes, hasta `hasta` inclusive. */
  @Post('semanas/:lunes/copiar')
  @HttpCode(HttpStatus.OK)
  async copiarSemana(
    @Param() { lunes }: SemanaParamDto,
    @Body() { hasta }: CopiarSemanaDto,
    @CurrentUser() usuario: AuthenticatedUser,
  ): Promise<CopiaSemanaDto & CitasFueraDto> {
    return this.ejecutar(() =>
      this.servicio.copiarSemana(profesional(usuario), lunes, hasta),
    );
  }

  /** Reglas incumplidas → 400 con el mensaje del dominio. */
  private async ejecutar<T>(accion: () => Promise<T>): Promise<T> {
    try {
      return await accion();
    } catch (error: unknown) {
      if (
        error instanceof HorarioInvalidoError ||
        error instanceof RangoHorarioInvalidoError
      ) {
        throw new BadRequestException(error.message);
      }
      throw error;
    }
  }
}

function profesional(usuario: AuthenticatedUser): ProfesionalAutenticado {
  return { tenantId: usuario.tenantId, usuarioId: usuario.userId };
}

function aHabitual({
  configurado,
  semana,
}: HabitualResuelto): HorarioHabitualDto {
  return { configurado, dias: aDiasHabituales(semana) };
}

function aDia({ fecha, tramos, origen }: DiaResuelto): DiaHorarioDto {
  return { fecha, tramos: aTramosDto(tramos), origen };
}
