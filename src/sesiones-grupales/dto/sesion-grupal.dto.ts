import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsEmail,
  IsEnum,
  IsIn,
  IsInt,
  IsISO8601,
  IsOptional,
  IsString,
  IsUrl,
  IsUUID,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateIf,
} from 'class-validator';
import { ModalidadSesion } from '../entities/sesion-grupal.entity';
import { ParticipacionEstado } from '../entities/participacion.entity';

/** Shortest written reason for cancelling, moving or correcting. Same as MR2's MINIMO_MOTIVO. */
const MINIMO_MOTIVO = 10;

const recortar = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value);
/** Turns '' into null, so clearing a field in a form clears it here too. */
const vacioANull = ({ value }: { value: unknown }) => (typeof value === 'string' && !value.trim() ? null : recortar({ value }));
const URL_HTTP = { protocols: ['http', 'https'], require_protocol: true };

export class RangoSesionesDto {
  @ApiProperty({ description: 'ISO 8601, with offset' })
  @IsISO8601({ strict: true })
  desde: string;

  @ApiProperty({ description: 'ISO 8601, with offset' })
  @IsISO8601({ strict: true })
  hasta: string;
}

export class CrearSesionGrupalDto {
  @ApiPropertyOptional({ maxLength: 160 })
  @IsOptional()
  @Transform(recortar)
  @IsString()
  @MinLength(3)
  @MaxLength(160)
  titulo?: string;

  @ApiProperty({ description: 'Start, ISO 8601 with offset (e.g. 2026-12-15T09:00:00-05:00)' })
  @IsISO8601({ strict: true })
  inicioAt: string;

  @ApiPropertyOptional({ description: 'Minutes. Default 120.', minimum: 15, maximum: 480 })
  @IsOptional()
  @IsInt()
  @Min(15)
  @Max(480)
  duracionMinutos?: number;

  @ApiProperty({ enum: ModalidadSesion })
  @IsEnum(ModalidadSesion)
  modalidad: ModalidadSesion;

  @ApiPropertyOptional({ description: 'Meeting link. Required when VIRTUAL.' })
  @ValidateIf((dto: CrearSesionGrupalDto) => dto.modalidad === ModalidadSesion.VIRTUAL)
  @Transform(recortar)
  @IsUrl(URL_HTTP)
  @MaxLength(400)
  enlaceVirtual?: string;

  @ApiPropertyOptional({ description: 'Address or room. Required when PRESENCIAL.' })
  @ValidateIf((dto: CrearSesionGrupalDto) => dto.modalidad === ModalidadSesion.PRESENCIAL)
  @Transform(recortar)
  @IsString()
  @MinLength(3)
  @MaxLength(300)
  lugar?: string;

  @ApiPropertyOptional({ description: 'Most companies it takes. Omit for no limit.' })
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(1000)
  cupo?: number;

  @ApiProperty({ description: 'MR2 user who runs it' })
  @IsUUID()
  responsableId: string;
}

export class ActualizarSesionGrupalDto {
  @ApiPropertyOptional()
  @IsOptional()
  @Transform(recortar)
  @IsString()
  @MinLength(3)
  @MaxLength(160)
  titulo?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsISO8601({ strict: true })
  inicioAt?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsInt()
  @Min(15)
  @Max(480)
  duracionMinutos?: number;

  @ApiPropertyOptional({ enum: ModalidadSesion })
  @IsOptional()
  @IsEnum(ModalidadSesion)
  modalidad?: ModalidadSesion;

  @ApiPropertyOptional({ nullable: true })
  @IsOptional()
  @Transform(vacioANull)
  @IsUrl(URL_HTTP)
  @MaxLength(400)
  enlaceVirtual?: string | null;

  @ApiPropertyOptional({ nullable: true })
  @IsOptional()
  @Transform(vacioANull)
  @IsString()
  @MinLength(3)
  @MaxLength(300)
  lugar?: string | null;

  @ApiPropertyOptional({ nullable: true, description: 'null removes the limit' })
  @IsOptional()
  @ValidateIf((_dto, valor) => valor !== null)
  @IsInt()
  @Min(1)
  @Max(1000)
  cupo?: number | null;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  responsableId?: string;
}

export class MotivoDto {
  @ApiProperty({ minLength: MINIMO_MOTIVO, maxLength: 400 })
  @Transform(recortar)
  @IsString()
  @MinLength(MINIMO_MOTIVO)
  @MaxLength(400)
  motivo: string;
}

export class AsignarParticipantesDto {
  @ApiProperty({ type: [String], description: 'MR3 seguimiento ids' })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(200)
  @IsUUID('all', { each: true })
  seguimientoIds: string[];
}

export class ReprogramarParticipacionDto extends MotivoDto {
  @ApiProperty({ description: 'The group session to move the company to' })
  @IsUUID()
  sesionGrupalId: string;
}

export class AsistenciaManualDto {
  @ApiProperty({ enum: [ParticipacionEstado.ASISTIO, ParticipacionEstado.NO_ASISTIO] })
  @IsIn([ParticipacionEstado.ASISTIO, ParticipacionEstado.NO_ASISTIO])
  estado: ParticipacionEstado.ASISTIO | ParticipacionEstado.NO_ASISTIO;

  @ApiPropertyOptional({ description: 'Required when it corrects a previous mark' })
  @IsOptional()
  @Transform(recortar)
  @IsString()
  @MinLength(MINIMO_MOTIVO)
  @MaxLength(400)
  motivo?: string;
}

export class CruceZoomDto {
  @ApiProperty({ type: [String], description: 'The email column of the Zoom attendance export' })
  @IsArray()
  @ArrayMaxSize(5000)
  @IsString({ each: true })
  @MaxLength(320, { each: true })
  emails: string[];

  @ApiProperty({ description: 'false: preview only. true: apply the marks.' })
  // A real boolean only: implicit conversion would turn the string "false" into true.
  @Transform(({ obj }: { obj: Record<string, unknown> }) => obj.confirmar)
  @IsBoolean()
  confirmar: boolean;
}

export class RegistrarAsistenciaDto {
  @ApiProperty()
  @Transform(recortar)
  @IsEmail({}, { message: 'Escriba un correo válido' })
  @MaxLength(160)
  email: string;
}
