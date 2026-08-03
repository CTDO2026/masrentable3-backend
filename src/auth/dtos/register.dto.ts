import { ApiProperty } from '@nestjs/swagger';
import { IsEmail, IsString, MaxLength, MinLength } from 'class-validator';

/**
 * Kept deliberately minimal — this is the one DTO you WILL extend for the real project
 * (e.g. business/company fields, like MasRentable's registration form did). Add fields
 * here and thread them through AuthService.register().
 */
export class RegisterDto {
  @ApiProperty({ example: 'Jane Doe' })
  @IsString()
  @MaxLength(100)
  name: string;

  @ApiProperty({ example: 'jane@example.com' })
  @IsEmail()
  email: string;

  @ApiProperty()
  @IsString()
  @MinLength(8)
  @MaxLength(64)
  password: string;
}
