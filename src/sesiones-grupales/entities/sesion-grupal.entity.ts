import { Column, CreateDateColumn, Entity, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm';

export enum SesionGrupalEstado {
  PROGRAMADA = 'PROGRAMADA',
  /** Held and closed: whoever had not registered was marked NO_ASISTIO. */
  CERRADA = 'CERRADA',
  CANCELADA = 'CANCELADA',
}

export enum ModalidadSesion {
  VIRTUAL = 'VIRTUAL',
  PRESENCIAL = 'PRESENCIAL',
}

/** MR2's sessions are two hours; a group session defaults to the same. */
export const DURACION_SESION_MINUTOS = 120;

/**
 * A group session of the follow-up plan. Staff schedules it; any number of companies (up to
 * `cupo`) attend it through `participaciones`.
 */
@Entity('sesiones_grupales')
export class SesionGrupal {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'varchar', length: 160, default: 'Sesión de seguimiento' })
  titulo: string;

  @Column({ type: 'timestamptz' })
  inicioAt: Date;

  @Column({ type: 'timestamptz' })
  finAt: Date;

  @Column({ type: 'enum', enum: ModalidadSesion, enumName: 'modalidad_sesion' })
  modalidad: ModalidadSesion;

  /** The meeting link (Zoom or other), free text. Required when VIRTUAL. */
  @Column({ type: 'varchar', length: 400, nullable: true })
  enlaceVirtual: string | null;

  /** Address or room. Required when PRESENCIAL. */
  @Column({ type: 'varchar', length: 300, nullable: true })
  lugar: string | null;

  /** Most companies it takes, or null for no limit. */
  @Column({ type: 'int', nullable: true })
  cupo: number | null;

  /** MR2 `users.id` of the staff member who runs it. */
  @Column({ type: 'uuid' })
  responsableId: string;

  @Column({ type: 'enum', enum: SesionGrupalEstado, enumName: 'sesion_grupal_estado', default: SesionGrupalEstado.PROGRAMADA })
  estado: SesionGrupalEstado;

  @Column({ type: 'text', nullable: true })
  motivoCancelacion: string | null;

  @Column({ type: 'timestamptz', nullable: true })
  cerradaAt: Date | null;

  /** MR2 `users.id`. */
  @Column({ type: 'uuid' })
  creadoPor: string;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt: Date;
}
