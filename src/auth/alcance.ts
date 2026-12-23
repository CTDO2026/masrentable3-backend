import { ForbiddenException } from '@nestjs/common';
import { isGlobalRole } from 'src/mr2/enums/mr2.enums';
import { JwtPayload } from './interfaces/jwt-payload.interface';

/**
 * The entidad this account is limited to, or null for the three global roles, which see every
 * one. MR2's rule. The entidad comes from MR2's `users` row, which JwtStrategy re-read on this
 * very request.
 */
export function entidadDelAlcance(actor: JwtPayload): string | null {
  if (isGlobalRole(actor.role)) return null;
  if (!actor.entidadId) throw new ForbiddenException({ code: 'SIN_ENTIDAD', message: 'Su cuenta no está asociada a ninguna entidad' });
  return actor.entidadId;
}
