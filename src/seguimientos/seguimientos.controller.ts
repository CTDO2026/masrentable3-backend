import { Controller, Get, HttpCode, HttpStatus, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Roles } from '@auth/decorators/roles.decorator';
import { CurrentUser } from '@auth/decorators/current-user.decorator';
import { JwtPayload } from '@auth/interfaces/jwt-payload.interface';
import { createResponse } from '@common/mapper/api-response.mapper';
import { SeguimientosFiltroDto } from './dto/seguimientos-filtro.dto';
import { ROLES_MR3, UserRole } from 'src/mr2/enums/mr2.enums';
import { SeguimientosService } from './seguimientos.service';
import { SeguimientosIntakeService } from './seguimientos-intake.service';
import { SincronizacionMr2Service } from 'src/mr2/sincronizacion-mr2.service';

@ApiTags('seguimientos')
@ApiBearerAuth('bearer')
@Roles(...ROLES_MR3)
@Controller('seguimientos')
export class SeguimientosController {
  constructor(
    private readonly seguimientos: SeguimientosService,
    private readonly intake: SeguimientosIntakeService,
    private readonly sincronizacion: SincronizacionMr2Service,
  ) {}

  @Get()
  @ApiOperation({ summary: 'Follow-ups visible to this account, newest first, with their progress' })
  async listar(@CurrentUser() actor: JwtPayload, @Query() filtro: SeguimientosFiltroDto) {
    const { data, total, offset: desde, limit: cuantos } = await this.seguimientos.listar(actor, filtro);
    return createResponse({ success: true, message: `${total} seguimiento(s)`, data, meta: { total, offset: desde, limit: cuantos } });
  }

  // Before ':id', which would otherwise take 'entidades' as an id.
  @Get('entidades')
  @ApiOperation({ summary: 'Entidades with follow-ups visible to this account, for the list filter' })
  async entidades(@CurrentUser() actor: JwtPayload) {
    return createResponse({ success: true, message: 'Entidades', data: await this.seguimientos.entidades(actor) });
  }

  @Get(':id')
  @ApiOperation({ summary: 'One follow-up: acta summary, actions agreed in MR2, and its group sessions' })
  async detalle(@CurrentUser() actor: JwtPayload, @Param('id', ParseUUIDPipe) id: string) {
    return createResponse({ success: true, message: 'Seguimiento', data: await this.seguimientos.detalle(actor, id) });
  }

  /** Runs one intake pass now instead of waiting for the interval. */
  @Post('intake')
  @HttpCode(HttpStatus.OK)
  @Roles(UserRole.SUPER_USER, UserRole.ADMIN_CTDO)
  @ApiOperation({ summary: 'Pull newly signed actas with a follow-up plan from MR2 now' })
  async ejecutarIntake() {
    const nuevos = await this.intake.ejecutar();
    return createResponse({ success: true, message: `${nuevos} seguimiento(s) nuevo(s)`, data: { nuevos } });
  }

  /**
   * Sends every follow-up to MR2 again. MR2's copy is normally kept current on its own; this is
   * for rebuilding it, e.g. after restoring MR2's database.
   */
  @Post('sincronizar-mr2')
  @HttpCode(HttpStatus.OK)
  @Roles(UserRole.SUPER_USER)
  @ApiOperation({ summary: 'Queue every follow-up to be sent to MR2 again' })
  async sincronizarMr2() {
    const encolados = await this.sincronizacion.encolarTodos();
    return createResponse({ success: true, message: `${encolados} seguimiento(s) en cola para MR2`, data: { encolados } });
  }
}
