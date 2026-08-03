import { User } from 'src/users/entities/user.entity';
import { Entity, PrimaryGeneratedColumn, ManyToOne, JoinColumn, Column, CreateDateColumn } from 'typeorm';
import { OtpType } from '../enums/otp.enum';

@Entity('otp_codes')
export class OtpCode {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @ManyToOne(() => User, { nullable: false, onDelete: 'CASCADE' })
  @JoinColumn()
  user: User;

  @Column({ length: 6 })
  code: string;

  @Column({ type: 'enum', enum: OtpType })
  type: OtpType;

  @Column()
  expiresAt: Date;

  @Column({ default: 0 })
  attempts: number;

  @Column({ nullable: true })
  usedAt: Date | null;

  @CreateDateColumn()
  createdAt: Date;
}
