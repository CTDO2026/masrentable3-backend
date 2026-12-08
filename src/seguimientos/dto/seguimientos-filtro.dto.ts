import { ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsBoolean, IsOptional } from 'class-validator';
import { PaginationDto } from '@common/dto/pagination.dto';

export class SeguimientosFiltroDto extends PaginationDto {
  @ApiPropertyOptional({ description: 'Only active follow-ups still short of three sessions assigned' })
  @IsOptional()
  // Query strings are text: read 'true' literally. Implicit conversion would turn 'false' into true.
  @Transform(({ obj }: { obj: Record<string, unknown> }) => obj.pendientes === true || obj.pendientes === 'true')
  @IsBoolean()
  pendientes?: boolean;
}
