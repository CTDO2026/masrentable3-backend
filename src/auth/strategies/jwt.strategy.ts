import { Injectable, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PassportStrategy } from '@nestjs/passport';
import { ExtractJwt, Strategy } from 'passport-jwt';
import { JwtPayload } from '../interfaces/jwt-payload.interface';
import { UsersService } from 'src/users/users.service';

@Injectable()
export class JwtStrategy extends PassportStrategy(Strategy) {
  constructor(
    configService: ConfigService,
    private readonly usersService: UsersService,
  ) {
    let publicKey = configService.get<string>('jwt_public_key');
    publicKey = publicKey.replace(/\\n/g, '\n');

    super({
      jwtFromRequest: ExtractJwt.fromAuthHeaderAsBearerToken(),
      ignoreExpiration: false,
      secretOrKey: publicKey,
      algorithms: ['RS256'],
    });
  }

  /**
   * Trusting the token alone is not enough: deactivating a user is a soft delete, and an
   * already-issued JWT stays cryptographically valid until it expires. Without this lookup
   * a "removed" user keeps full access for the rest of the token's lifetime. So we re-check
   * the account on every request — also catches a role change made after the token was minted.
   */
  async validate(payload: JwtPayload): Promise<JwtPayload> {
    if (!payload?.sub) throw new UnauthorizedException();

    const user = await this.usersService.findById(payload.sub);
    if (!user) throw new UnauthorizedException('Account not found');
    if (!user.isActive) throw new UnauthorizedException('Account deactivated');

    // Take the role from the DB, not the token — a role change must apply immediately.
    return { ...payload, role: user.role };
  }
}
