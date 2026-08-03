import { ApiResponseDto } from '../dto/api-response.dto';

export function createResponse<T>({
  success,
  message,
  data,
  error,
  meta,
}: {
  success: boolean;
  message: string;
  data?: T;
  error?: any;
  meta?: any;
}): ApiResponseDto<T> {
  return { success, message, data, error, meta };
}
