import { DatabaseModule } from '@database/database.module';
import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { PassportModule } from '@nestjs/passport';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Properties } from './config/properties';
import { PropertiesValidationSchema } from './config/properties.schema';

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
  providers: [ConfigService],
  exports: [ConfigService, PassportModule, TypeOrmModule],
})
export class CommonModule {}
