import { Column, Entity, PrimaryColumn } from 'typeorm';
import { SesionEstado, UserRole } from '../enums/mr2.enums';

/**
 * Read-only mirrors of MasRentable2 tables, registered ONLY on the `mr2` connection.
 *
 * Rules for this file:
 * - Mirror only the columns MasRentable3 actually reads. Each one is a column MR2 must not
 *   rename, and Mr2SchemaCheck refuses to boot if one goes missing.
 * - Every table and column here must be granted to `mr3_lector` (MR2 repo,
 *   scripts/sql/mr3-lector.sql). `users` is granted column by column, so `password_hash` does
 *   not exist as far as this app is concerned. Do not add it.
 * - No relations, cascades or defaults. Nothing here is ever written. The role is SELECT-only,
 *   and the connection opens every transaction read-only besides.
 * - `PrimaryColumn`, not `PrimaryGeneratedColumn`: MR2 owns id generation.
 *
 * Column names come from SnakeNamingStrategy, the same one MR2 uses. A property MR2 names
 * explicitly must carry that name here too.
 */

/** MR2 `users`, without the password hash (which this role cannot even see). */
@Entity('users')
export class Mr2Usuario {
  @PrimaryColumn('uuid')
  id: string;

  @Column()
  name: string;

  @Column()
  email: string;

  @Column({ type: 'varchar' })
  role: UserRole;

  @Column({ type: 'uuid', nullable: true })
  entidadId: string | null;

  @Column()
  isActive: boolean;

  @Column()
  mustChangePassword: boolean;

  /** Whether a SUPER_USER let this account into MasRentable3 (MR2 migration 050). Off by default. */
  @Column()
  accesoMr3: boolean;
}

/** MR2 `entidades`: the operator organisations. */
@Entity('entidades')
export class Mr2Entidad {
  @PrimaryColumn('uuid')
  id: string;

  @Column()
  nombre: string;

  @Column()
  nit: string;

  @Column()
  isActive: boolean;
}

/** MR2 `empresas`: the companies, loaded from the Cámara's file or the API. */
@Entity('empresas')
export class Mr2Empresa {
  @PrimaryColumn('uuid')
  id: string;

  @Column({ type: 'uuid' })
  entidadId: string;

  @Column({ type: 'varchar', nullable: true })
  razonSocial: string | null;

  @Column({ type: 'varchar', nullable: true })
  nombreComercial: string | null;

  @Column({ type: 'varchar', nullable: true })
  nit: string | null;

  @Column({ type: 'varchar', nullable: true })
  representante: string | null;

  @Column({ type: 'varchar', nullable: true })
  tamano: string | null;

  @Column({ type: 'varchar', nullable: true })
  sector: string | null;

  @Column({ type: 'varchar', nullable: true })
  municipio: string | null;

  @Column({ type: 'varchar', nullable: true })
  telefono: string | null;

  @Column({ type: 'varchar', nullable: true })
  email: string | null;

  @Column()
  retirada: boolean;
}

/** MR2 `sesiones`: the attention session and its acta. */
@Entity('sesiones')
export class Mr2Sesion {
  @PrimaryColumn('uuid')
  id: string;

  @Column({ type: 'uuid' })
  empresaId: string;

  @Column({ type: 'uuid' })
  entidadId: string;

  @Column({ type: 'uuid' })
  profesionalId: string;

  @Column({ type: 'varchar' })
  estado: SesionEstado;

  /**
   * The acta's direccionamientos: ids from MR2's `direccionamientos` catalog, up to three.
   * The one named by MR2_DIRECCIONAMIENTO_SEGUIMIENTO_ID is the door into MasRentable3.
   */
  @Column({ type: 'jsonb' })
  direccionamientos: string[];

  @Column({ type: 'timestamptz', nullable: true })
  firmadoAt: Date | null;

  @Column({ type: 'text', nullable: true })
  actaResumen: string | null;

  @Column({ type: 'text', nullable: true })
  actaRecomendacion: string | null;

  /** numeric in Postgres, so pg hands it back as a string. Never sum it in JS. */
  @Column({ type: 'numeric' })
  montoApoyoRequerido: string;
}

/** MR2 `sesion_acciones`: the actions agreed in the acta (the "90-day plan"). */
@Entity('sesion_acciones')
export class Mr2SesionAccion {
  @PrimaryColumn('uuid')
  id: string;

  @Column({ type: 'uuid' })
  sesionId: string;

  @Column({ type: 'int' })
  orden: number;

  @Column()
  descripcion: string;

  @Column()
  responsable: string;

  @Column({ type: 'int', nullable: true })
  plazoDias: number | null;
}

/** MR2 `direccionamientos`: where the consultant sends the company after the session. Seeded by DB. */
@Entity('direccionamientos')
export class Mr2Direccionamiento {
  @PrimaryColumn('uuid')
  id: string;

  @Column()
  nombre: string;

  @Column()
  isActive: boolean;
}

export const MR2_ENTITIES = [Mr2Usuario, Mr2Entidad, Mr2Empresa, Mr2Sesion, Mr2SesionAccion, Mr2Direccionamiento];
