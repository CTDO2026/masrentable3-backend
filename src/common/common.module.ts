import { DatabaseModule } from '@database/database.module';
import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { PassportModule } from '@nestjs/passport';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Properties } from './config/properties';
import { PropertiesValidationSchema } from './config/properties.schema';
import { ResendClient } from './services/resend-client.service';
import { EmailService } from './services/email.service';
import { TurnstileService } from './services/turnstile.service';

/**
 * No JwtModule here, on purpose: MasRentable3 never signs a token. It only verifies the ones
 * MasRentable2 issues, and that happens in JwtStrategy with MR2's public key.
 */
@Module({
  imports: [
    PassportModule.register({ defaultStrategy: 'jwt' }),
    DatabaseModule,
    ConfigModule.forRoot({
      load: [Properties],
      isGlobal: true,
      validationSchema: PropertiesValidationSchema,
    }),
    TypeOrmModule.forFeature([]),
  ],
  providers: [
    ConfigService,
    {
      provide: ResendClient,
      useFactory: (config: ConfigService) => new ResendClient(config.get<string>('resend_api_key') ?? ''),
      inject: [ConfigService],
    },
    {
      provide: EmailService,
      useFactory: (resendClient: ResendClient, config: ConfigService) =>
        new EmailService(
          resendClient,
          config.get<string>('from_email') ?? '',
          // Real mail is sent ONLY when ENVIRONMENT is literally 'prod'. See EmailService.sendEmail.
          config.get<string>('environment'),
          config.get<string>('email_redirect_to'),
          config.get<string>('frontend_url'),
        ),
      inject: [ResendClient, ConfigService],
    },
    TurnstileService,
  ],
  exports: [ConfigService, PassportModule, TypeOrmModule, EmailService, TurnstileService],
})
export class CommonModule {}
