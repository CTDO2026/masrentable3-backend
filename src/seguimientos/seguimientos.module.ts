import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Seguimiento } from './entities/seguimiento.entity';
import { IntakeCursor } from './entities/intake-cursor.entity';
import { SeguimientosService } from './seguimientos.service';
import { SeguimientosIntakeService } from './seguimientos-intake.service';
import { SeguimientosController } from './seguimientos.controller';

@Module({
  imports: [TypeOrmModule.forFeature([Seguimiento, IntakeCursor])],
  controllers: [SeguimientosController],
  providers: [SeguimientosService, SeguimientosIntakeService],
})
export class SeguimientosModule {}
