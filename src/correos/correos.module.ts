import { Global, Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { CommonModule } from '@common/common.module';
import { CorreoSaliente } from './entities/correo-saliente.entity';
import { CorreosService } from './correos.service';

/** Global: anything that tells a company something queues it here. */
@Global()
@Module({
  imports: [CommonModule, TypeOrmModule.forFeature([CorreoSaliente])],
  providers: [CorreosService],
  exports: [CorreosService],
})
export class CorreosModule {}
