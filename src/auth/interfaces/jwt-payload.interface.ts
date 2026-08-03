import { UserRole } from '../../users/enums/user.enum';

export interface JwtPayload {
  sub: string; // user id
  name: string;
  email: string;
  role: UserRole;
  mustChangePassword: boolean;
  iat?: number;
  exp?: number;
}
