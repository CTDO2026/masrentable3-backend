import { Injectable, OnApplicationBootstrap, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { ConfigService } from '@nestjs/config';
import * as bcrypt from 'bcrypt';
import { User } from 'src/users/entities/user.entity';
import { UserRole } from 'src/users/enums/user.enum';

@Injectable()
export class SuperAdminSeed implements OnApplicationBootstrap {
  private readonly logger = new Logger(SuperAdminSeed.name);

  constructor(
    @InjectRepository(User)
    private readonly userRepo: Repository<User>,
    private readonly config: ConfigService,
  ) {}

  async onApplicationBootstrap() {
    const name = this.config.get<string>('super_admin_name');
    const email = this.config.get<string>('super_admin_email');
    const password = this.config.get<string>('super_admin_password');

    if (!email || !password) {
      this.logger.warn('SUPER_ADMIN_EMAIL or SUPER_ADMIN_PASSWORD not set — skipping seed');
      return;
    }

    try {
      const existing = await this.userRepo.findOne({ where: { email } });
      if (existing) return;

      const hash = await bcrypt.hash(password, 12);
      await this.userRepo.save(
        this.userRepo.create({
          name,
          email,
          passwordHash: hash,
          role: UserRole.SUPER_ADMIN,
          isActive: true,
          emailVerifiedAt: new Date(),
        }),
      );

      this.logger.log(`SUPER_ADMIN created: ${email}`);
    } catch {
      this.logger.warn('SUPER_ADMIN seed skipped — database tables may not exist yet. Run migrations and restart.');
    }
  }
}
