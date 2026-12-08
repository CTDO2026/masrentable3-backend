import { Column, CreateDateColumn, Entity, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm';

export enum SeguimientoEstado {
  ACTIVO = 'ACTIVO',
  FINALIZADO = 'FINALIZADO',
  CANCELADO = 'CANCELADO',
}

/**
 * A company's follow-up in MasRentable3: one per signed MR2 acta that chose the plan.
 *
 * The ids are MasRentable2's uuids, with no foreign keys: the rows they point to live in
 * another database. `sesionId` is UNIQUE, and that constraint is what makes the intake
 * idempotent. See SeguimientosIntakeService.
 *
 * `empresaId`, `entidadId` and `profesionalId` are copied at intake and never change after,
 * because they identify the plan. Anything MR2 can still change (the company's name, the
 * session's state) is read live from MR2 rather than copied, so it cannot drift.
 */
@Entity('seguimientos')
export class Seguimiento {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  /** MR2 `sesiones.id`: the signed acta where the plan was chosen. */
  @Column({ type: 'uuid', unique: true })
  sesionId: string;

  /** MR2 `empresas.id`. */
  @Column({ type: 'uuid' })
  empresaId: string;

  /** MR2 `entidades.id`: the operator, and the scope entidad-bound users are filtered by. */
  @Column({ type: 'uuid' })
  entidadId: string;

  /** MR2 `users.id` of the consultant who ran the session. */
  @Column({ type: 'uuid' })
  profesionalId: string;

  /** When the empresario signed the acta in MR2, which is when the plan starts. */
  @Column({ type: 'timestamptz' })
  iniciadoAt: Date;

  @Column({ type: 'enum', enum: SeguimientoEstado, enumName: 'seguimiento_estado', default: SeguimientoEstado.ACTIVO })
  estado: SeguimientoEstado;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt: Date;
}
