import { ForbiddenException, Injectable, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PassportStrategy } from '@nestjs/passport';
import { ExtractJwt, Strategy } from 'passport-jwt';
import { pemDesdeEntorno } from '@common/utils/pem.util';
import { Mr2LecturaService } from 'src/mr2/mr2-lectura.service';
import { ROLES_MR3 } from 'src/mr2/enums/mr2.enums';
import { JwtPayload } from '../interfaces/jwt-payload.interface';

/**
 * Accepts the access tokens MasRentable2 signs, verified with MR2's PUBLIC key.
 *
 * MasRentable3 has no accounts of its own. People log in to MR2, and the token MR2 issues is
 * the one sent here. Holding only the public key means this app can check a token but never
 * mint one.
 *
 * The signature only proves MR2 issued the token at some point. Who the person is NOW is
 * re-read from MR2's `users` table on every request, exactly as MR2's own strategy does:
 * - a deactivated account stops working here at once, not when its token expires;
 * - role and entidad come from the database, not the token.
 */
@Injectable()
export class JwtStrategy extends PassportStrategy(Strategy) {
  constructor(
    configService: ConfigService,
    private readonly mr2: Mr2LecturaService,
  ) {
    super({
      jwtFromRequest: ExtractJwt.fromAuthHeaderAsBearerToken(),
      ignoreExpiration: false,
      secretOrKey: pemDesdeEntorno(configService.get<string>('jwt_public_key') ?? ''),
      algorithms: ['RS256'],
    });
  }

  async validate(payload: JwtPayload): Promise<JwtPayload> {
    if (!payload?.sub) throw new UnauthorizedException();

    const usuario = await this.mr2.usuario(payload.sub);
    if (!usuario) throw new UnauthorizedException('Account not found');
    if (!usuario.isActive) throw new UnauthorizedException('Account deactivated');

    if (!ROLES_MR3.includes(usuario.role)) {
      throw new ForbiddenException({ code: 'ROL_SIN_ACCESO_MR3', message: 'Su perfil no tiene acceso a MasRentable3' });
    }

    /**
     * A role that may come in is not enough: each account is let in by a SUPER_USER in MR2
     * (Usuarios → MR3). Read here on every request, like isActive, so turning it off there cuts
     * access at once, with the token still valid.
     */
    if (!usuario.accesoMr3) {
      throw new ForbiddenException({
        code: 'SIN_ACCESO_MR3',
        message: 'Su cuenta no tiene acceso al plan de seguimiento. Pídale a un administrador de Más Rentable que se lo active.',
      });
    }

    /**
     * MR2 forces a password change on first login, and that change happens in MR2. Until it is
     * done, nothing here works: otherwise a temporary password handed out by an admin would be
     * a full credential in this app while MR2 still treats it as provisional.
     */
    if (usuario.mustChangePassword) {
      throw new ForbiddenException({ code: 'MUST_CHANGE_PASSWORD', message: 'Debe cambiar su contraseña antes de continuar' });
    }

    return {
      sub: usuario.id,
      name: usuario.name,
      email: usuario.email,
      role: usuario.role,
      entidadId: usuario.entidadId,
      mustChangePassword: usuario.mustChangePassword,
      iat: payload.iat,
      exp: payload.exp,
    };
  }
}
