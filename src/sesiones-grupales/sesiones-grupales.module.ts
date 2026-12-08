import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Seguimiento } from 'src/seguimientos/entities/seguimiento.entity';
import { SesionGrupal } from './entities/sesion-grupal.entity';
import { Participacion } from './entities/participacion.entity';
import { EnlaceAsistencia } from './entities/enlace-asistencia.entity';
import { RegistroAsistencia } from './entities/registro-asistencia.entity';
import { PlanSeguimientoService } from './plan-seguimiento.service';
import { EnlacesAsistenciaService } from './enlaces-asistencia.service';
import { SesionesGrupalesService } from './sesiones-grupales.service';
import { AsistenciaPublicaService } from './asistencia-publica.service';
import { SesionesGrupalesController } from './sesiones-grupales.controller';
import { AsistenciaPublicaController } from './asistencia-publica.controller';

@Module({
  imports: [TypeOrmModule.forFeature([SesionGrupal, Participacion, EnlaceAsistencia, RegistroAsistencia, Seguimiento])],
  controllers: [SesionesGrupalesController, AsistenciaPublicaController],
  providers: [PlanSeguimientoService, EnlacesAsistenciaService, SesionesGrupalesService, AsistenciaPublicaService],
  exports: [PlanSeguimientoService],
})
export class SesionesGrupalesModule {}
