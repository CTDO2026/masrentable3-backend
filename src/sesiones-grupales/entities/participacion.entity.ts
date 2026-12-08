import { Column, CreateDateColumn, Entity, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm';

export enum ParticipacionEstado {
  /** Holds a seat and has not been marked yet. */
  ASIGNADA = 'ASIGNADA',
  ASISTIO = 'ASISTIO',
  NO_ASISTIO = 'NO_ASISTIO',
  /** Moved to another session; the new row points back here with `reprogramadaDe`. */
  REPROGRAMADA = 'REPROGRAMADA',
  /** Withdrawn by staff, or the session was cancelled. Frees the seat. */
  CANCELADA = 'CANCELADA',
}

/** The states that hold one of a company's three seats. */
export const PARTICIPACION_VIVA: readonly ParticipacionEstado[] = [ParticipacionEstado.ASIGNADA, ParticipacionEstado.ASISTIO];

/** Sessions in the plan, and attended sessions that finalize it. */
export const SESIONES_DEL_PLAN = 3;

export enum AsistenciaOrigen {
  /** The company confirmed through the session's public attendance link. */
  ENLACE = 'ENLACE',
  /** Staff marked it by hand. */
  MANUAL = 'MANUAL',
  /** Matched against the Zoom attendance export. */
  CSV = 'CSV',
  /** Closing the session marked everyone still unmarked as absent. */
  CIERRE = 'CIERRE',
}

/** One company's seat in one group session. */
@Entity('participaciones')
export class Participacion {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'uuid' })
  sesionGrupalId: string;

  @Column({ type: 'uuid' })
  seguimientoId: string;

  @Column({ type: 'enum', enum: ParticipacionEstado, enumName: 'participacion_estado', default: ParticipacionEstado.ASIGNADA })
  estado: ParticipacionEstado;

  /** How the current ASISTIO or NO_ASISTIO was decided. */
  @Column({ type: 'enum', enum: AsistenciaOrigen, enumName: 'asistencia_origen', nullable: true })
  asistenciaOrigen: AsistenciaOrigen | null;

  @Column({ type: 'timestamptz', nullable: true })
  asistenciaAt: Date | null;

  /** The participation this one replaced when the company was rescheduled. */
  @Column({ type: 'uuid', nullable: true })
  reprogramadaDe: string | null;

  /** Why it was rescheduled, withdrawn or corrected. */
  @Column({ type: 'text', nullable: true })
  motivo: string | null;

  /** MR2 `users.id` of who assigned the seat. */
  @Column({ type: 'uuid' })
  asignadaPor: string;

  /** MR2 `users.id` of who made the last change, or null when the company itself did (link). */
  @Column({ type: 'uuid', nullable: true })
  actuadoPor: string | null;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt: Date;
}
