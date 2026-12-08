import { Controller, Get, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Roles } from '@auth/decorators/roles.decorator';
import { UserRole } from 'src/mr2/enums/mr2.enums';
import { createResponse } from '@common/mapper/api-response.mapper';
import { AuditService } from './audit.service';
import { AuditLogsFilter } from './interfaces/audit-log.interface';
import { AuditAction } from './enums/audit.enum';
import { IsEnum, IsISO8601, IsOptional, IsUUID, IsInt, Min, Max } from 'class-validator';
import { Type } from 'class-transformer';

class AuditLogsQueryDto implements AuditLogsFilter {
  @IsOptional()
  @IsEnum(AuditAction)
  action?: AuditAction;

  @IsOptional()
  entityName?: string;

  @IsOptional()
  @IsUUID()
  changedBy?: string;

  @IsOptional()
  @IsUUID()
  entityId?: string;

  @IsOptional()
  @IsISO8601()
  dateFrom?: string;

  @IsOptional()
  @IsISO8601()
  dateTo?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(200)
  limit?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  offset?: number;
}

@ApiTags('audit')
@ApiBearerAuth('bearer')
@Controller('audit')
export class AuditController {
  constructor(private readonly auditService: AuditService) {}

  @Get('logs')
  @Roles(UserRole.SUPER_USER, UserRole.ADMIN_CTDO)
  @ApiOperation({ summary: 'List audit logs with optional filters and pagination' })
  async getLogs(@Query() query: AuditLogsQueryDto) {
    const result = await this.auditService.findAll(query);
    return createResponse({
      success: true,
      message: 'Audit logs retrieved',
      data: result.data,
      meta: { total: result.total, offset: result.offset, limit: result.limit },
    });
  }
}
