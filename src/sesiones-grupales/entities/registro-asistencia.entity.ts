import { Column, CreateDateColumn, Entity, PrimaryGeneratedColumn } from 'typeorm';

/**
 * One submission of the public attendance form, kept whether or not it matched a company.
 *
 * The public page answers the same thing either way, so this table is the only place a
 * submission that matched nothing shows up. Staff use it to spot a company that typed a
 * different address than MR2 has, and to cross with the Zoom export.
 */
@Entity('registros_asistencia')
export class RegistroAsistencia {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'uuid' })
  sesionGrupalId: string;

  @Column({ type: 'uuid' })
  enlaceId: string;

  /** Normalized (trimmed, lowercased). */
  @Column({ type: 'varchar', length: 160 })
  email: string;

  /** MR2 `empresas.id` of the assigned companies it matched. Empty when none. */
  @Column({ type: 'uuid', array: true, default: () => "'{}'" })
  empresaIds: string[];

  @Column({ type: 'varchar', length: 64, nullable: true })
  ip: string | null;

  @Column({ type: 'varchar', length: 400, nullable: true })
  userAgent: string | null;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;
}
