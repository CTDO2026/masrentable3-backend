/**
 * Copies of MasRentable2 enums, for the columns MasRentable3 reads.
 *
 * Copied rather than shared because the two repos deploy independently. Keep them in step by
 * hand. Each one names its source, and adding a value in MR2 is safe here: TypeORM hands back
 * the raw string either way. Renaming or removing one is what breaks, and the MR2 README says
 * to coordinate first.
 */

/** MR2: src/users/enums/user.enum.ts */
export enum UserRole {
  SUPER_USER = 'SUPER_USER',
  ADMIN_CTDO = 'ADMIN_CTDO',
  /** Cámara de Comercio de Cali. Sees everything, writes nothing. */
  ADMIN_CCC = 'ADMIN_CCC',
  ADMIN_ENTIDAD = 'ADMIN_ENTIDAD',
  /** Retired in MR2; kept only so historical rows still parse. Never let in. */
  ANALISTA_ENTIDAD = 'ANALISTA_ENTIDAD',
  /** The consultant. */
  PROFESIONAL_ENTIDAD = 'PROFESIONAL_ENTIDAD',
}

/** Roles whose scope is the whole programme (MR2: GLOBAL_ROLES). */
export const GLOBAL_ROLES: readonly UserRole[] = [UserRole.SUPER_USER, UserRole.ADMIN_CTDO, UserRole.ADMIN_CCC];

/** Roles that read everything and write nothing (MR2: READ_ONLY_ROLES). */
export const READ_ONLY_ROLES: readonly UserRole[] = [UserRole.ADMIN_CCC];

/** The MR2 roles allowed into MasRentable3 at all. */
export const ROLES_MR3: readonly UserRole[] = [
  UserRole.SUPER_USER,
  UserRole.ADMIN_CTDO,
  UserRole.ADMIN_CCC,
  UserRole.ADMIN_ENTIDAD,
  UserRole.PROFESIONAL_ENTIDAD,
];

export const isGlobalRole = (role: UserRole): boolean => GLOBAL_ROLES.includes(role);

/** MR2: src/sesiones/enums/sesion.enum.ts */
export enum SesionEstado {
  BORRADOR = 'BORRADOR',
  PENDIENTE_FIRMA = 'PENDIENTE_FIRMA',
  FIRMADA = 'FIRMADA',
  ANULADA = 'ANULADA',
}
