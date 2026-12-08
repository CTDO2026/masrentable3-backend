import { Column, CreateDateColumn, Entity, PrimaryGeneratedColumn } from 'typeorm';

/**
 * A session's public attendance link.
 *
 * Only the token's SHA-256 is stored, the same as MR2's signature links: someone reading this
 * table cannot open the link. Unlike MR2's, the token is not random. It is an HMAC of this row's
 * id under ASISTENCIA_ENLACE_SECRETO, so staff can see the link again whenever they need to
 * paste it in the meeting chat, without issuing a new one and breaking it for whoever already
 * has the old one open. See EnlacesAsistenciaService.
 */
@Entity('enlaces_asistencia')
export class EnlaceAsistencia {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'uuid' })
  sesionGrupalId: string;

  @Column({ type: 'char', length: 64 })
  tokenHash: string;

  @Column({ type: 'timestamptz' })
  abreAt: Date;

  @Column({ type: 'timestamptz' })
  cierraAt: Date;

  @Column({ type: 'timestamptz', nullable: true })
  revocadoAt: Date | null;

  /** MR2 `users.id`. */
  @Column({ type: 'uuid' })
  emitidoPor: string;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;
}
