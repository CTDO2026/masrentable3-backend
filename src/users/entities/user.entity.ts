import { Column, CreateDateColumn, Entity, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm';
import { UserRole } from '../enums/user.enum';
import { ApiProperty } from '@nestjs/swagger';

@Entity('users')
export class User {
  @ApiProperty({ example: 'uuid' })
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @ApiProperty({ example: 'Jane Doe' })
  @Column({ length: 100 })
  name: string;

  @ApiProperty({ example: 'jane@example.com' })
  @Column({ unique: true })
  email: string;

  @ApiProperty({ example: '+57 300 123 4567', nullable: true })
  @Column({ length: 30, nullable: true })
  phone: string | null;

  /** Excluded from default selects — only fetched explicitly for bcrypt.compare. */
  @Column({ select: false })
  passwordHash: string;

  @ApiProperty({ enum: UserRole })
  @Column({ type: 'enum', enum: UserRole })
  role: UserRole;

  @ApiProperty()
  @Column({ default: true })
  isActive: boolean;

  @ApiProperty({ nullable: true })
  @Column({ nullable: true, type: 'timestamptz' })
  emailVerifiedAt: Date | null;

  /**
   * True for accounts created BY an admin with a temp password — the holder must call
   * POST /auth/change-password before doing anything else. Self-registered accounts
   * (POST /auth/register) start false and verify by email instead. See AuthService.login.
   */
  @ApiProperty()
  @Column({ name: 'must_change_password', default: false })
  mustChangePassword: boolean;

  @ApiProperty()
  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;

  @ApiProperty()
  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt: Date;
}
