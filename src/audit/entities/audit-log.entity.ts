import { Entity, PrimaryGeneratedColumn, Column, CreateDateColumn } from 'typeorm';
import { AuditAction } from '../enums/audit.enum';

@Entity('audit_logs')
export class AuditLog {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  /**
   * The snake_case DB TABLE name — always PLURAL (e.g. 'users', not 'user'). This is a
   * free-text column and the only key linking a log row back to what it describes, so
   * inconsistent spelling here silently splits a table's history in two. Pick one spelling
   * per entity type and never deviate — see masrentable-core's audit-entity-name-inconsistent
   * note for what happens when you don't.
   */
  @Column()
  entityName: string;

  @Column('uuid')
  entityId: string;

  @Column({ type: 'enum', enum: AuditAction })
  action: AuditAction;

  @Column('uuid', { nullable: true })
  changedBy: string;

  @Column({ type: 'jsonb', nullable: true })
  previousValue: Record<string, unknown>;

  @Column({ type: 'jsonb', nullable: true })
  newValue: Record<string, unknown>;

  @Column({ type: 'jsonb', nullable: true })
  metadata: Record<string, unknown>;

  @Column({ nullable: true })
  ipAddress: string;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;
}
