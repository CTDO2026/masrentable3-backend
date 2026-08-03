import { Type, applyDecorators } from '@nestjs/common';
import { ApiCreatedResponse, ApiExtraModels, ApiOkResponse, getSchemaPath } from '@nestjs/swagger';
import { ApiResponseDto } from '../dto/api-response.dto';

type WrapperOptions = {
  description?: string;
  isArray?: boolean;
};

const buildSchema = <TModel extends Type<unknown>>(model: TModel, isArray: boolean) => ({
  allOf: [
    { $ref: getSchemaPath(ApiResponseDto) },
    {
      properties: {
        data: isArray ? { type: 'array', items: { $ref: getSchemaPath(model) } } : { $ref: getSchemaPath(model) },
      },
    },
  ],
});

export const ApiOkResponseData = <TModel extends Type<unknown>>(model: TModel, options: WrapperOptions = {}) =>
  applyDecorators(
    ApiExtraModels(ApiResponseDto, model),
    ApiOkResponse({ description: options.description, schema: buildSchema(model, options.isArray ?? false) }),
  );

export const ApiCreatedResponseData = <TModel extends Type<unknown>>(model: TModel, options: WrapperOptions = {}) =>
  applyDecorators(
    ApiExtraModels(ApiResponseDto, model),
    ApiCreatedResponse({ description: options.description, schema: buildSchema(model, options.isArray ?? false) }),
  );
