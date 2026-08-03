import { Module } from '@nestjs/common';
import { OtpService } from './otp.service';
import { OtpCode } from './entities/otp.entity';
import { TypeOrmModule } from '@nestjs/typeorm';
import { CommonModule } from '@common/common.module';
import { AuditModule } from '@audit/audit.module';

@Module({
  imports: [TypeOrmModule.forFeature([OtpCode]), CommonModule, AuditModule],
  providers: [OtpService],
  exports: [OtpService],
})
export class OtpModule {}
