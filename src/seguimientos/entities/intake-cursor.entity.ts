import { Column, Entity, PrimaryColumn, UpdateDateColumn } from 'typeorm';

/**
 * Where an intake left off, one row per named intake. Today there is only one:
 * `sesiones-con-plan`.
 */
@Entity('intake_cursores')
export class IntakeCursor {
  @PrimaryColumn({ type: 'varchar', length: 60 })
  nombre: string;

  /** The latest MR2 `firmado_at` already taken in. */
  @Column({ type: 'timestamptz' })
  valor: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt: Date;
}
