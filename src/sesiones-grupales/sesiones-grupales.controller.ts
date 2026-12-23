import { Body, Controller, Delete, Get, HttpCode, HttpStatus, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Roles } from '@auth/decorators/roles.decorator';
import { CurrentUser } from '@auth/decorators/current-user.decorator';
import { JwtPayload } from '@auth/interfaces/jwt-payload.interface';
import { createResponse } from '@common/mapper/api-response.mapper';
import { GLOBAL_ROLES, UserRole } from 'src/mr2/enums/mr2.enums';
import {
  ActualizarSesionGrupalDto,
  AsignarParticipantesDto,
  AsistenciaManualDto,
  CrearSesionGrupalDto,
  CruceZoomDto,
  MotivoDto,
  RangoSesionesDto,
  ReprogramarParticipacionDto,
} from './dto/sesion-grupal.dto';
import { SesionesGrupalesService } from './sesiones-grupales.service';
import { EnlacesAsistenciaService } from './enlaces-asistencia.service';

/** Who may change sessions and seats. ADMIN_CCC reads everything and writes nothing, as in MR2. */
const ESCRITURA = [UserRole.SUPER_USER, UserRole.ADMIN_CTDO];

/** Who may look at the calendar. The service limits the consultant to their entidad and the sessions they run. */
const CALENDARIO = [...GLOBAL_ROLES, UserRole.PROFESIONAL_ENTIDAD];

/**
 * The follow-up plan's group sessions. Run program-wide, so everything is for the three global
 * roles except the calendar and a session's detail, which consultants also read, scoped.
 */
@ApiTags('sesiones grupales')
@ApiBearerAuth('bearer')
@Roles(...GLOBAL_ROLES)
@Controller()
export class SesionesGrupalesController {
  constructor(
    private readonly sesiones: SesionesGrupalesService,
    private readonly enlaces: EnlacesAsistenciaService,
  ) {}

  @Get('sesiones-grupales')
  @Roles(...CALENDARIO)
  @ApiOperation({ summary: 'Sessions starting within a range and visible to this account (the calendar)' })
  async listar(@Query() { desde, hasta }: RangoSesionesDto, @CurrentUser() actor: JwtPayload) {
    const data = await this.sesiones.listar(desde, hasta, actor);
    return createResponse({ success: true, message: `${data.length} sesión(es)`, data });
  }

  @Get('sesiones-grupales/responsables')
  @ApiOperation({ summary: 'MR2 accounts that can run a session' })
  async responsables() {
    return createResponse({ success: true, message: 'Responsables', data: await this.sesiones.responsables() });
  }

  @Get('sesiones-grupales/:id')
  @Roles(...CALENDARIO)
  @ApiOperation({ summary: 'One session with its companies, attendance and link' })
  async detalle(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() actor: JwtPayload) {
    return createResponse({ success: true, message: 'Sesión', data: await this.sesiones.detalle(id, actor) });
  }

  @Get('sesiones-grupales/:id/candidatas')
  @ApiOperation({ summary: 'Follow-ups that could take a seat in this session' })
  async candidatas(@Param('id', ParseUUIDPipe) id: string) {
    const data = await this.sesiones.candidatas(id);
    return createResponse({ success: true, message: `${data.length} empresa(s)`, data });
  }

  @Post('sesiones-grupales')
  @Roles(...ESCRITURA)
  @ApiOperation({ summary: 'Schedule a group session' })
  async crear(@Body() dto: CrearSesionGrupalDto, @CurrentUser() actor: JwtPayload) {
    return createResponse({ success: true, message: 'Sesión programada', data: await this.sesiones.crear(dto, actor) });
  }

  @Patch('sesiones-grupales/:id')
  @Roles(...ESCRITURA)
  @ApiOperation({ summary: 'Edit a session. Date, place or link changes are emailed to its companies.' })
  async actualizar(@Param('id', ParseUUIDPipe) id: string, @Body() dto: ActualizarSesionGrupalDto) {
    return createResponse({ success: true, message: 'Sesión actualizada', data: await this.sesiones.actualizar(id, dto) });
  }

  @Post('sesiones-grupales/:id/cancelar')
  @HttpCode(HttpStatus.OK)
  @Roles(...ESCRITURA)
  @ApiOperation({ summary: 'Cancel a session; its companies lose the seat and are told' })
  async cancelar(@Param('id', ParseUUIDPipe) id: string, @Body() { motivo }: MotivoDto, @CurrentUser() actor: JwtPayload) {
    return createResponse({ success: true, message: 'Sesión cancelada', data: await this.sesiones.cancelar(id, motivo, actor) });
  }

  @Post('sesiones-grupales/:id/cerrar')
  @HttpCode(HttpStatus.OK)
  @Roles(...ESCRITURA)
  @ApiOperation({ summary: 'Close a held session: the link stops and the unmarked are marked absent' })
  async cerrar(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() actor: JwtPayload) {
    return createResponse({ success: true, message: 'Sesión cerrada', data: await this.sesiones.cerrar(id, actor) });
  }

  @Post('sesiones-grupales/:id/participantes')
  @HttpCode(HttpStatus.OK)
  @Roles(...ESCRITURA)
  @ApiOperation({ summary: 'Assign companies to the session. One result per company.' })
  async asignar(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() { seguimientoIds }: AsignarParticipantesDto,
    @CurrentUser() actor: JwtPayload,
  ) {
    const data = await this.sesiones.asignar(id, seguimientoIds, actor);
    return createResponse({ success: true, message: `${data.asignadas} empresa(s) inscrita(s)`, data });
  }

  @Post('sesiones-grupales/:id/enlace-asistencia')
  @Roles(...ESCRITURA)
  @ApiOperation({ summary: 'Issue the attendance link (revokes the previous one)' })
  async emitirEnlace(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() actor: JwtPayload) {
    return createResponse({ success: true, message: 'Enlace de asistencia', data: await this.enlaces.emitir(id, actor) });
  }

  @Delete('sesiones-grupales/:id/enlace-asistencia')
  @Roles(...ESCRITURA)
  @ApiOperation({ summary: 'Close the attendance link now' })
  async cerrarEnlace(@Param('id', ParseUUIDPipe) id: string) {
    await this.enlaces.cerrar(id);
    return createResponse({ success: true, message: 'Enlace cerrado' });
  }

  @Post('sesiones-grupales/:id/cruce-zoom')
  @HttpCode(HttpStatus.OK)
  @Roles(...ESCRITURA)
  @ApiOperation({ summary: 'Cross the Zoom attendance export: preview, or apply with confirmar' })
  async cruceZoom(@Param('id', ParseUUIDPipe) id: string, @Body() dto: CruceZoomDto, @CurrentUser() actor: JwtPayload) {
    return createResponse({ success: true, message: 'Cruce con Zoom', data: await this.sesiones.cruceZoom(id, dto, actor) });
  }

  @Post('participaciones/:id/reprogramar')
  @HttpCode(HttpStatus.OK)
  @Roles(...ESCRITURA)
  @ApiOperation({ summary: 'Move a company to another session' })
  async reprogramar(@Param('id', ParseUUIDPipe) id: string, @Body() dto: ReprogramarParticipacionDto, @CurrentUser() actor: JwtPayload) {
    return createResponse({ success: true, message: 'Empresa reprogramada', data: await this.sesiones.reprogramar(id, dto, actor) });
  }

  @Post('participaciones/:id/retirar')
  @HttpCode(HttpStatus.OK)
  @Roles(...ESCRITURA)
  @ApiOperation({ summary: 'Take a company out of a session it has not attended' })
  async retirar(@Param('id', ParseUUIDPipe) id: string, @Body() { motivo }: MotivoDto, @CurrentUser() actor: JwtPayload) {
    return createResponse({ success: true, message: 'Empresa retirada', data: await this.sesiones.retirar(id, motivo, actor) });
  }

  @Post('participaciones/:id/asistencia')
  @HttpCode(HttpStatus.OK)
  @Roles(...ESCRITURA)
  @ApiOperation({ summary: 'Mark or correct attendance by hand' })
  async marcar(@Param('id', ParseUUIDPipe) id: string, @Body() dto: AsistenciaManualDto, @CurrentUser() actor: JwtPayload) {
    return createResponse({ success: true, message: 'Asistencia registrada', data: await this.sesiones.marcarAsistencia(id, dto, actor) });
  }
}
