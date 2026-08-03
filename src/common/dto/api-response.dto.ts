import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

/** Standard response envelope — every controller returns this shape via createResponse(). */
export class ApiResponseDto<T> {
  @ApiProperty({ example: true })
  success: boolean;

  @ApiProperty({ example: 'Operation completed successfully' })
  message: string;

  @ApiPropertyOptional()
  data?: T;

  @ApiPropertyOptional({ description: 'Application-specific error code (only on failures)', example: 'INVALID_CREDENTIALS' })
  error?: string;

  @ApiPropertyOptional({ description: 'Pagination / contextual metadata (when applicable)', type: 'object', additionalProperties: true })
  meta?: Record<string, unknown>;
}
