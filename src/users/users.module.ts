import { Module } from '@nestjs/common';
import { UsersService } from './users.service';
import { TypeOrmModule } from '@nestjs/typeorm';
import { User } from './entities/user.entity';
import { UsersController } from './users.controller';
import { AuditModule } from '@audit/audit.module';
import { CommonModule } from '@common/common.module';

@Module({
  imports: [TypeOrmModule.forFeature([User]), AuditModule, CommonModule],
  providers: [UsersService],
  exports: [TypeOrmModule, UsersService],
  controllers: [UsersController],
})
export class UsersModule {}
