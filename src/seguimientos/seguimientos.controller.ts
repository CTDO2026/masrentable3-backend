import { Controller, Get, HttpCode, HttpStatus, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Roles } from '@auth/decorators/roles.decorator';
import { CurrentUser } from '@auth/decorators/current-user.decorator';
import { JwtPayload } from '@auth/interfaces/jwt-payload.interface';
import { createResponse } from '@common/mapper/api-response.mapper';
import { PaginationDto } from '@common/dto/pagination.dto';
import { ROLES_MR3, UserRole } from 'src/mr2/enums/mr2.enums';
import { SeguimientosService } from './seguimientos.service';
import { SeguimientosIntakeService } from './seguimientos-intake.service';

@ApiTags('seguimientos')
@ApiBearerAuth('bearer')
@Roles(...ROLES_MR3)
@Controller('seguimientos')
export class SeguimientosController {
  constructor(
    private readonly seguimientos: SeguimientosService,
    private readonly intake: SeguimientosIntakeService,
  ) {}

  @Get()
  @ApiOperation({ summary: 'Follow-ups visible to this account, newest first' })
  async listar(@CurrentUser() actor: JwtPayload, @Query() { offset, limit }: PaginationDto) {
    const { data, total, offset: desde, limit: cuantos } = await this.seguimientos.listar(actor, offset, limit);
    return createResponse({ success: true, message: `${total} seguimiento(s)`, data, meta: { total, offset: desde, limit: cuantos } });
  }

  @Get(':id')
  @ApiOperation({ summary: 'One follow-up, with the acta summary and the actions agreed in MR2' })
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
}
