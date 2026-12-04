import {
  Controller,
  Get,
  NotFoundException,
  Param,
  ParseUUIDPipe,
  Query,
  UseGuards,
} from '@nestjs/common';

import { CurrentUser } from '../../auth/current-user.decorator';
import { JwtAuthGuard } from '../../auth/jwt-auth.guard';
import type { AuthenticatedUser } from '../../auth/jwt-payload.interface';
import { PacienteNoEncontradoError } from '../../paciente/application/paciente-no-encontrado.error';
import { FichaPacienteService } from '../application/ficha-paciente.service';
import { CitasDePacienteDto } from './dto/citas-de-paciente.dto';
import { FichaPacienteDto } from './dto/ficha-paciente.dto';
import { ListarCitasPacienteQueryDto } from './dto/listar-citas-paciente-query.dto';

/**
 * Ficha del paciente (US-08, F1). Comparte el prefijo `pacientes` con
 * `PacientesController` del módulo `paciente` (`POST /pacientes`,
 * `PATCH /pacientes/:id`): las rutas no chocan porque los métodos son
 * distintos. Vive aquí porque los contadores y el historial son de tablas de
 * `cita` y `paciente` no importa módulos de negocio.
 */
@Controller('pacientes')
@UseGuards(JwtAuthGuard)
export class FichaPacienteController {
  constructor(private readonly fichaPaciente: FichaPacienteService) {}

  // GET /api/pacientes/:id → contacto y los dos contadores de 12 meses.
  @Get(':id')
  async ficha(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<FichaPacienteDto> {
    return this.ejecutar(() => this.fichaPaciente.ficha(id, user));
  }

  // GET /api/pacientes/:id/citas?pagina → historial de a 20, `inicio` desc.
  @Get(':id/citas')
  async citas(
    @Param('id', ParseUUIDPipe) id: string,
    @Query() query: ListarCitasPacienteQueryDto,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<CitasDePacienteDto> {
    return this.ejecutar(() =>
      this.fichaPaciente.citas(id, query.pagina, user),
    );
  }

  private async ejecutar<T>(operacion: () => Promise<T>): Promise<T> {
    try {
      return await operacion();
    } catch (error) {
      // Inexistente u otra clínica → 404 (no se distinguen; nunca 403).
      if (error instanceof PacienteNoEncontradoError) {
        throw new NotFoundException(error.message);
      }
      throw error;
    }
  }
}
