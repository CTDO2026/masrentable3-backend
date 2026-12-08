import { ConflictException } from '@nestjs/common';
import { QueryFailedError } from 'typeorm';

/**
 * The constraints that decide a conflict, and what to tell the person.
 *
 * As in MasRentable2's agenda (src/agenda/conflictos-cita.ts), these rules are enforced by the
 * database rather than by a SELECT first: a check followed by an insert lets two clicks pass
 * the check together. The constraint cannot be raced, so the service just writes and turns a
 * violation into a 409 the frontend can show as it is.
 */
const CONFLICTOS: Record<string, { code: string; message: string }> = {
  uq_participacion_viva: {
    code: 'EMPRESA_YA_EN_SESION',
    message: 'La empresa ya está inscrita en esa sesión.',
  },
  uq_enlace_vigente: {
    code: 'ENLACE_EN_EMISION',
    message: 'Se está generando otro enlace para esta sesión. Recargue e inténtelo de nuevo.',
  },
};

/** The 409 for a known constraint violation, or null for any other error. */
export function comoConflicto(error: unknown): ConflictException | null {
  if (!(error instanceof QueryFailedError)) return null;
  const constraint = (error.driverError as { constraint?: string } | undefined)?.constraint;
  const conflicto = constraint ? CONFLICTOS[constraint] : undefined;
  return conflicto ? new ConflictException(conflicto) : null;
}

/** Runs `fn`, turning a known constraint violation into its 409. */
export async function conConflictos<T>(fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (error) {
    throw comoConflicto(error) ?? error;
  }
}
