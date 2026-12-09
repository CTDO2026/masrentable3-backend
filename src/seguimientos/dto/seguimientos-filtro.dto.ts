import { ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsBoolean, IsEnum, IsOptional, IsString, IsUUID, MaxLength } from 'class-validator';
import { PaginationDto } from '@common/dto/pagination.dto';
import { SeguimientoEstado } from '../entities/seguimiento.entity';

export class SeguimientosFiltroDto extends PaginationDto {
  @ApiPropertyOptional({ description: 'Only active follow-ups still short of three sessions assigned' })
  @IsOptional()
  // Query strings are text: read 'true' literally. Implicit conversion would turn 'false' into true.
  @Transform(({ obj }: { obj: Record<string, unknown> }) => obj.pendientes === true || obj.pendientes === 'true')
  @IsBoolean()
  pendientes?: boolean;

  @ApiPropertyOptional({ description: "Text in the company's legal name, trade name or NIT (MR2's data)" })
  @IsOptional()
  @Transform(({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @MaxLength(100)
  q?: string;

  @ApiPropertyOptional({ enum: SeguimientoEstado })
  @IsOptional()
  @IsEnum(SeguimientoEstado)
  estado?: SeguimientoEstado;

  @ApiPropertyOptional({ description: 'MR2 entidad. Entidad-bound accounts are already limited to their own.' })
  @IsOptional()
  @IsUUID()
  entidadId?: string;
}
