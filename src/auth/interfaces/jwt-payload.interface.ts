import { UserRole } from 'src/mr2/enums/mr2.enums';

/**
 * The access token MasRentable2 issues, which is the only token this API accepts.
 *
 * Must stay in step with MR2's src/auth/interfaces/jwt-payload.interface.ts. Only `sub` is
 * trusted from the token itself: JwtStrategy re-reads everything else from MR2's `users` on
 * every request, so a role change, reassignment or deactivation in MR2 applies here at once.
 */
export interface JwtPayload {
  sub: string; // MR2 user id
  name: string;
  email: string;
  role: UserRole;
  /** The entidad this account is bound to, or null for MR2's three global roles. */
  entidadId: string | null;
  mustChangePassword: boolean;
  iat?: number;
  exp?: number;
}
