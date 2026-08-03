import { UserRole } from '../enums/user.enum';

/** Which roles a given actor is allowed to create via POST /users. */
export const CREATABLE_ROLES: Record<UserRole, UserRole[]> = {
  [UserRole.SUPER_ADMIN]: [UserRole.ADMIN, UserRole.USER],
  [UserRole.ADMIN]: [UserRole.USER],
  [UserRole.USER]: [],
};
