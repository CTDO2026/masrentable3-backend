import { DatabaseModule } from '@database/database.module';
import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { JwtModule } from '@nestjs/jwt';
import { PassportModule } from '@nestjs/passport';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Properties } from './config/properties';
import { PropertiesValidationSchema } from './config/properties.schema';
import { EmailService } from './services/email.service';
import { ResendClient } from './services/resend-client.service';

@Module({
  imports: [
    PassportModule.register({ defaultStrategy: 'jwt' }),
    JwtModule.registerAsync({
      inject: [ConfigService],
      useFactory: (configService: ConfigService) => {
        let privateKey = configService.get<string>('jwt_private_key');
        let publicKey = configService.get<string>('jwt_public_key');
        privateKey = privateKey.replace(/\\n/g, '\n');
        publicKey = publicKey.replace(/\\n/g, '\n');

        return {
          privateKey,
          publicKey,
          signOptions: { algorithm: 'RS256', expiresIn: '15m' },
          verifyOptions: { algorithms: ['RS256'] },
        };
      },
    }),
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
      useFactory: (configService: ConfigService) => new ResendClient(configService.get<string>('resend_api_key')),
      inject: [ConfigService],
    },
    {
      provide: EmailService,
      useFactory: (resendClient: ResendClient, configService: ConfigService) =>
        new EmailService(
          resendClient,
          configService.get<string>('from_email'),
          // Real mail is sent ONLY when ENVIRONMENT is literally 'prod' — see EmailService.sendEmail.
          configService.get<string>('environment'),
          configService.get<string>('email_redirect_to'),
        ),
      inject: [ResendClient, ConfigService],
    },
  ],
  exports: [ConfigService, PassportModule, JwtModule, TypeOrmModule, EmailService],
})
export class CommonModule {}
