import { Column, CreateDateColumn, Entity, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm';

export enum CorreoEstado {
  PENDIENTE = 'PENDIENTE',
  ENVIADO = 'ENVIADO',
  /** Gave up after the last retry. */
  FALLIDO = 'FALLIDO',
}

/** An email waiting to be sent, or the record that it was. See CorreosService. */
@Entity('correos_salientes')
export class CorreoSaliente {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'varchar', length: 160 })
  destinatario: string;

  @Column({ type: 'varchar', length: 200 })
  asunto: string;

  @Column({ type: 'varchar', length: 60 })
  plantilla: string;

  @Column({ type: 'jsonb' })
  datos: Record<string, unknown>;

  /** Dedup key: a second email with the same one is never queued. */
  @Column({ type: 'varchar', length: 120, nullable: true })
  referencia: string | null;

  @Column({ type: 'enum', enum: CorreoEstado, enumName: 'correo_estado', default: CorreoEstado.PENDIENTE })
  estado: CorreoEstado;

  @Column({ type: 'int', default: 0 })
  intentos: number;

  @Column({ type: 'timestamptz' })
  proximoIntentoAt: Date;

  @Column({ type: 'timestamptz', nullable: true })
  enviadoAt: Date | null;

  @Column({ type: 'text', nullable: true })
  error: string | null;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt: Date;
}
