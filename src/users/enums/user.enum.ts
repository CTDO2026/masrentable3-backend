// Minimal 3-tier role model — extend to whatever hierarchy the next project needs.
// Everything downstream (CREATABLE_ROLES, @Roles() usages) keys off this enum, so
// adding a role here is the only place you need to touch to introduce a new one.
export enum UserRole {
  USER = 'USER',
  ADMIN = 'ADMIN',
  SUPER_ADMIN = 'SUPER_ADMIN',
}
