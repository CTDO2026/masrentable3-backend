import { BadRequestException, ConflictException, ForbiddenException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { User } from './entities/user.entity';
import { Repository } from 'typeorm';
import { UserRole } from './enums/user.enum';
import { CREATABLE_ROLES } from './interfaces/user.interface';
import { UserFilterDto } from './dto/user-filter.dto';
import { UpdateUserDto } from './dto/update-user.dto';
import { randomBytes } from 'crypto';
import * as bcrypt from 'bcrypt';

const TEMP_PASSWORD_CHARSET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789!@#$%&*';
const TEMP_PASSWORD_LENGTH = 12;

@Injectable()
export class UsersService {
  private readonly logger = new Logger(UsersService.name);

  constructor(
    @InjectRepository(User)
    private readonly repo: Repository<User>,
  ) {}

  async createUser(name: string, email: string, passwordHash: string, role: UserRole): Promise<User> {
    const exists = await this.findByEmail(email);
    if (exists) {
      throw new ConflictException({ code: 'EMAIL_ALREADY_EXISTS', message: 'Email already registered' });
    }
    return this.repo.save(this.repo.create({ name, email, passwordHash, role, mustChangePassword: false }));
  }

  /** Admin-created account: gets a temp password (caller is responsible for emailing it). */
  async createUserWithTempPassword(
    actorRole: UserRole,
    name: string,
    email: string,
    targetRole: UserRole,
    phone?: string,
  ): Promise<{ user: User; tempPassword: string }> {
    const allowed = CREATABLE_ROLES[actorRole] ?? [];
    if (!allowed.includes(targetRole)) {
      throw new ForbiddenException({ code: 'ROLE_NOT_CREATABLE', message: `You cannot create a user with role ${targetRole}` });
    }

    const exists = await this.findByEmail(email);
    if (exists) {
      throw new ConflictException({ code: 'EMAIL_ALREADY_EXISTS', message: 'Email already registered' });
    }

    const tempPassword = this.generateTempPassword();
    const passwordHash = await bcrypt.hash(tempPassword, 12);

    const user = await this.repo.save(
      this.repo.create({
        name,
        email,
        phone: phone ?? null,
        passwordHash,
        role: targetRole,
        mustChangePassword: true,
        emailVerifiedAt: new Date(),
      }),
    );

    return { user, tempPassword };
  }

  findById(id: string): Promise<User | null> {
    return this.repo.findOneBy({ id });
  }

  findByEmail(email: string): Promise<User | null> {
    return this.repo.findOneBy({ email });
  }

  /** Use only in auth contexts that need bcrypt.compare — passwordHash is excluded by default. */
  findByEmailWithPassword(email: string): Promise<User | null> {
    return this.repo.createQueryBuilder('user').addSelect('user.passwordHash').where('user.email = :email', { email }).getOne();
  }

  findByIdWithPassword(id: string): Promise<User | null> {
    return this.repo.createQueryBuilder('user').addSelect('user.passwordHash').where('user.id = :id', { id }).getOne();
  }

  async updatePassword(userId: string, passwordHash: string): Promise<void> {
    await this.repo.update(userId, { passwordHash });
  }

  async markEmailVerified(userId: string): Promise<void> {
    await this.repo.update(userId, { emailVerifiedAt: new Date() });
  }

  async findByIdOrFail(id: string): Promise<User> {
    const user = await this.findById(id);
    if (!user) {
      throw new NotFoundException({ code: 'USER_NOT_FOUND', message: 'User not found' });
    }
    return user;
  }

  async setMustChangePassword(userId: string, value: boolean): Promise<void> {
    await this.repo.update(userId, { mustChangePassword: value });
  }

  async findAll(filters: UserFilterDto): Promise<{ data: User[]; total: number; offset: number; limit: number }> {
    const { role, search, isActive, offset = 0, limit = 20 } = filters;
    const qb = this.repo.createQueryBuilder('u').orderBy('u.createdAt', 'DESC').skip(offset).take(limit);

    if (role) qb.andWhere('u.role = :role', { role });
    if (isActive !== undefined) qb.andWhere('u.isActive = :isActive', { isActive });
    if (search?.trim()) {
      qb.andWhere('(u.name ILIKE :q OR u.email ILIKE :q)', { q: `%${search.trim()}%` });
    }

    const [data, total] = await qb.getManyAndCount();
    return { data, total, offset, limit };
  }

  async update(id: string, dto: UpdateUserDto): Promise<User> {
    const user = await this.findByIdOrFail(id);

    if (dto.email && dto.email !== user.email) {
      const existing = await this.findByEmail(dto.email);
      if (existing) {
        throw new ConflictException({ code: 'EMAIL_ALREADY_EXISTS', message: 'Email already registered' });
      }
    }

    const updates: Partial<User> = {};
    if (dto.name !== undefined) updates.name = dto.name;
    if (dto.email !== undefined) updates.email = dto.email;
    if (dto.isActive !== undefined) updates.isActive = dto.isActive;
    if (dto.phone !== undefined) updates.phone = dto.phone;

    await this.repo.update(id, updates);
    return this.findByIdOrFail(id);
  }

  async deactivate(id: string, actorId: string): Promise<void> {
    const user = await this.findByIdOrFail(id);
    if (id === actorId) {
      throw new BadRequestException({ code: 'SELF_DEACTIVATION', message: 'You cannot deactivate your own account' });
    }
    if (!user.isActive) return; // already inactive — nothing to do

    await this.repo.update(id, { isActive: false });
    this.logger.log(`User ${user.email} (${user.role}) deactivated by ${actorId}.`);
  }

  private generateTempPassword(): string {
    return Array.from(randomBytes(TEMP_PASSWORD_LENGTH))
      .map((byte) => TEMP_PASSWORD_CHARSET[byte % TEMP_PASSWORD_CHARSET.length])
      .join('');
  }
}
