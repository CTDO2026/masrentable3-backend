import { ApiProperty } from '@nestjs/swagger';
import { IsUUID } from 'class-validator';

export class RefreshDto {
  @ApiProperty()
  @IsUUID(4)
  refreshToken: string;
}
