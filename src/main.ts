import { BadRequestException, Logger, RequestMethod, ValidationError, ValidationPipe } from '@nestjs/common';
import { HttpAdapterHost, NestFactory } from '@nestjs/core';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import * as bodyParser from 'body-parser';
import helmet from 'helmet';
import { AppModule } from './app.module';
import { QueryFailedFilter } from '@common/filters/query-failed.filter';
import { ConfigService } from '@nestjs/config';
import { TURNSTILE_HEADER } from '@common/decorators/turnstile.decorator';

async function bootstrap() {
  const app = await NestFactory.create(AppModule);

  app.use(helmet());

  /**
   * Behind a platform proxy the caller's IP arrives in X-Forwarded-For and req.ip is the proxy.
   * Without this the throttler on the public attendance form would count every company as one
   * client, and the IP stored with each submission would be the proxy's. Same as MR2.
   */
  app.getHttpAdapter().getInstance().set('trust proxy', 1);

  app.setGlobalPrefix('api/v1', {
    exclude: [
      { path: 'health', method: RequestMethod.GET },
      { path: 'health/ready', method: RequestMethod.GET },
    ],
  });

  app.use(bodyParser.json({ limit: '5mb' }));
  app.use(bodyParser.urlencoded({ limit: '5mb', extended: true }));

  const { httpAdapter } = app.get(HttpAdapterHost);

  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
      transformOptions: { enableImplicitConversion: true },
      exceptionFactory: (errors: ValidationError[]) => {
        return new BadRequestException(errors.map((error) => ({ property: error.property, constraints: error.constraints })));
      },
    }),
  );

  app.useGlobalFilters(new QueryFailedFilter(httpAdapter));

  const configService = app.get(ConfigService);
  const isLocal = configService.get<string>('environment') === 'local';
  const frontendUrl = configService.get<string>('frontend_url');

  /**
   * CORS. FRONTEND_URL is the app's canonical url. CORS_EXTRA_ORIGINS is a comma-separated
   * allow-list, unioned with it — needed for preview/staging deploys that legitimately hit
   * this API from an origin that isn't the canonical one. Without it, CORS silently rejects
   * the preflight and the browser reports "Failed to fetch" with NOTHING in these logs.
   */
  const extraOrigins = (configService.get<string>('cors_extra_origins') ?? '')
    .split(',')
    .map((o) => o.trim().replace(/\/$/, ''))
    .filter(Boolean);

  const allowedOrigins = [...new Set([frontendUrl?.trim().replace(/\/$/, ''), ...extraOrigins].filter(Boolean))] as string[];

  if (!isLocal && allowedOrigins.length === 0) {
    new Logger('Bootstrap').error(
      'CORS: no allowed origins. FRONTEND_URL is unset and CORS_EXTRA_ORIGINS is empty — EVERY browser request will fail.',
    );
  } else if (!isLocal) {
    new Logger('Bootstrap').log(`CORS allowed origins: ${allowedOrigins.join(', ')}`);
  }

  app.enableCors({
    origin: isLocal ? '*' : allowedOrigins,
    methods: 'GET, POST, PUT, PATCH, DELETE',
    // The Turnstile token travels in a header (see @Turnstile()), so the preflight must allow it.
    allowedHeaders: ['Content-Type', 'Authorization', TURNSTILE_HEADER].join(', '),
  });

  if (isLocal) {
    const swaggerConfig = new DocumentBuilder()
      .setTitle('MasRentable3 API')
      .setDescription(
        'Follow-up plans for companies attended in MasRentable2. Authenticate with an access token issued by ' +
          "MasRentable2's POST /api/v1/auth/login (this API issues none). Responses use the envelope " +
          '`{ success, message, data?, error?, meta? }`.',
      )
      .setVersion('1.0')
      .addBearerAuth(
        {
          type: 'http',
          scheme: 'bearer',
          bearerFormat: 'JWT',
          description: 'Access token issued by MasRentable2 (POST /api/v1/auth/login on the MR2 API)',
        },
        'bearer',
      )
      .addTag('health', 'Service liveness probe')
      .addServer('http://localhost:3001', 'Local')
      .build();
    const swaggerDocument = SwaggerModule.createDocument(app, swaggerConfig);
    SwaggerModule.setup('docs', app, swaggerDocument, { swaggerOptions: { persistAuthorization: true } });
  }

  const port = process.env.PORT || 3001;
  await app.listen(port);
  new Logger('Bootstrap').log(`Server listening on port ${port}`);
}
bootstrap();
