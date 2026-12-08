import { SetMetadata } from '@nestjs/common';
import { UserRole } from 'src/mr2/enums/mr2.enums';

export const ROLES_KEY = 'roles';
export const Roles = (...roles: UserRole[]) => SetMetadata(ROLES_KEY, roles);
