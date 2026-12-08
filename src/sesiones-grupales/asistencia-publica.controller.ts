import { Body, Controller, Get, HttpCode, HttpStatus, Param, Post, Req } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { Request } from 'express';
import { Public } from '@auth/decorators/public.decorator';
import { Turnstile } from '@common/decorators/turnstile.decorator';
import { createResponse } from '@common/mapper/api-response.mapper';
import { RegistrarAsistenciaDto } from './dto/sesion-grupal.dto';
import { AsistenciaPublicaService } from './asistencia-publica.service';

/**
 * The only routes in MasRentable3 anyone can reach without an MR2 account: the attendance link
 * a company opens during a session. Throttled per IP, and the submission needs Turnstile.
 */
@ApiTags('asistencia (pública)')
@Public()
@Controller('asistencia')
export class AsistenciaPublicaController {
  constructor(private readonly asistencia: AsistenciaPublicaService) {}

  @Get(':token')
  @Throttle({ default: { ttl: 60000, limit: 30 } })
  @ApiOperation({ summary: 'The session behind an attendance link, and whether it is open' })
  async consultar(@Param('token') token: string) {
    return createResponse({ success: true, message: 'Sesión', data: await this.asistencia.consultar(token) });
  }

  @Post(':token')
  @HttpCode(HttpStatus.ACCEPTED)
  @Turnstile()
  @Throttle({ default: { ttl: 60000, limit: 10 } })
  @ApiOperation({ summary: 'Register attendance with an email. Same answer whether or not the email is known.' })
  async registrar(@Param('token') token: string, @Body() dto: RegistrarAsistenciaDto, @Req() req: Request) {
    const mensaje = await this.asistencia.registrar(token, dto.email, req.ip, req.get('user-agent'));
    return createResponse({ success: true, message: mensaje });
  }
}
