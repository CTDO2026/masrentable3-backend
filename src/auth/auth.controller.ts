import { Controller, Get } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { createResponse } from '@common/mapper/api-response.mapper';
import { CurrentUser } from './decorators/current-user.decorator';
import { JwtPayload } from './interfaces/jwt-payload.interface';

/**
 * Only `me`. Login, refresh, logout and password changes all happen against MasRentable2's
 * API, which issues the tokens. This app has nothing to issue.
 */
@ApiTags('auth')
@ApiBearerAuth('bearer')
@Controller('auth')
export class AuthController {
  @Get('me')
  @ApiOperation({ summary: 'The MR2 account behind the token, as it is now in MR2' })
  me(@CurrentUser() user: JwtPayload) {
    return createResponse({
      success: true,
      message: 'Current user',
      data: { id: user.sub, name: user.name, email: user.email, role: user.role, entidadId: user.entidadId },
    });
  }
}
