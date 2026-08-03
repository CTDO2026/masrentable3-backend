import { Roles } from '@auth/decorators/roles.decorator';
import { Body, Controller, Delete, Get, HttpCode, HttpStatus, Logger, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { ApiCreatedResponseData, ApiOkResponseData } from '@common/decorators/api-response.decorator';
import { User } from './entities/user.entity';
import { UserRole } from './enums/user.enum';
import { CreateUserDto } from './dto/create-user.dto';
import { UserFilterDto } from './dto/user-filter.dto';
import { UpdateUserDto } from './dto/update-user.dto';
import { UpdateSelfDto } from './dto/update-self.dto';
import { CurrentUser } from '@auth/decorators/current-user.decorator';
import { JwtPayload } from '@auth/interfaces/jwt-payload.interface';
import { UsersService } from './users.service';
import { ConfigService } from '@nestjs/config';
import { EmailService } from '@common/services/email.service';
import { AuditService } from '@audit/audit.service';
import { AuditAction } from '@audit/enums/audit.enum';
import { createResponse } from '@common/mapper/api-response.mapper';

@ApiTags('users')
@ApiBearerAuth('bearer')
@Controller('users')
export class UsersController {
  private readonly logger = new Logger(UsersController.name);

  constructor(
    private readonly usersService: UsersService,
    private readonly configService: ConfigService,
    private readonly emailService: EmailService,
    private readonly auditService: AuditService,
  ) {}

  @Get()
  @Roles(UserRole.SUPER_ADMIN, UserRole.ADMIN)
  @ApiOperation({ summary: 'List users with optional role filter and pagination' })
  @ApiOkResponseData(User, { isArray: true })
  async findAll(@Query() filters: UserFilterDto) {
    const result = await this.usersService.findAll(filters);
    return createResponse({
      success: true,
      message: 'Users retrieved',
      data: result.data,
      meta: { total: result.total, offset: result.offset, limit: result.limit },
    });
  }

  @Get('me')
  @ApiOperation({ summary: 'Get own profile (all authenticated users)' })
  async getMe(@CurrentUser() actor: JwtPayload) {
    const data = await this.usersService.findByIdOrFail(actor.sub);
    return createResponse({ success: true, message: 'Profile retrieved', data });
  }

  @Patch('me')
  @ApiOperation({ summary: 'Update own name (all authenticated users)' })
  async updateMe(@Body() dto: UpdateSelfDto, @CurrentUser() actor: JwtPayload) {
    const data = await this.usersService.update(actor.sub, dto);
    await this.auditService.log({
      action: AuditAction.UPDATE,
      entityName: 'users',
      entityId: actor.sub,
      changedBy: actor.sub,
      newValue: dto as any,
    });
    return createResponse({ success: true, message: 'Profile updated', data });
  }

  @Get(':id')
  @Roles(UserRole.SUPER_ADMIN, UserRole.ADMIN)
  @ApiOperation({ summary: 'Get a user profile by ID' })
  @ApiOkResponseData(User)
  async findById(@Param('id', ParseUUIDPipe) id: string) {
    const data = await this.usersService.findByIdOrFail(id);
    return createResponse({ success: true, message: 'User retrieved', data });
  }

  @Patch(':id')
  @Roles(UserRole.SUPER_ADMIN, UserRole.ADMIN)
  @ApiOperation({ summary: 'Update user name, email, phone, or active status' })
  @ApiOkResponseData(User)
  async update(@Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateUserDto, @CurrentUser() actor: JwtPayload) {
    const data = await this.usersService.update(id, dto);
    await this.auditService.log({
      action: AuditAction.UPDATE,
      entityName: 'users',
      entityId: id,
      changedBy: actor.sub,
      newValue: dto as any,
    });
    return createResponse({ success: true, message: 'User updated', data });
  }

  @Delete(':id')
  @Roles(UserRole.SUPER_ADMIN, UserRole.ADMIN)
  @ApiOperation({ summary: 'Deactivate a user (soft delete)' })
  async deactivate(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() actor: JwtPayload) {
    await this.usersService.deactivate(id, actor.sub);
    await this.auditService.log({
      action: AuditAction.UPDATE,
      entityName: 'users',
      entityId: id,
      changedBy: actor.sub,
      newValue: { isActive: false },
    });
    return createResponse({ success: true, message: 'User deactivated', data: null });
  }

  @Post()
  @Roles(UserRole.SUPER_ADMIN, UserRole.ADMIN)
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({ summary: 'Create a user with a temp password, emailed to them (admin roles only)' })
  @ApiCreatedResponseData(User)
  async createUser(@Body() dto: CreateUserDto, @CurrentUser() actor: JwtPayload) {
    const { user, tempPassword } = await this.usersService.createUserWithTempPassword(actor.role, dto.name, dto.email, dto.role, dto.phone);

    const isLocal = this.configService.get<string>('environment') === 'local';
    if (isLocal) {
      this.logger.log(`[User] Temp password for ${dto.email}: [ ${tempPassword} ]`);
    } else {
      await this.emailService.sendEmail({
        to: dto.email,
        subject: 'Welcome — your access credentials',
        templateName: 'welcome-credentials',
        templateData: { name: dto.name, email: dto.email, tempPassword },
      });
    }

    await this.auditService.log({
      action: AuditAction.CREATE,
      entityName: 'users',
      entityId: user.id,
      changedBy: actor.sub,
      newValue: { email: user.email, role: user.role },
    });

    return createResponse({
      success: true,
      message: 'User created successfully',
      data: { id: user.id, name: user.name, email: user.email, phone: user.phone, role: user.role },
    });
  }
}
