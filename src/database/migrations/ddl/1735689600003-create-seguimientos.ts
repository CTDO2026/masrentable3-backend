import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Follow-ups, and the intake cursor that feeds them from MasRentable2.
 *
 * The *_id columns hold MasRentable2 uuids. There are no foreign keys because those rows live
 * in another database. The UNIQUE on sesion_id is what makes the intake safe to repeat.
 */
export class CreateSeguimientos1735689600003 implements MigrationInterface {
  name = 'CreateSeguimientos1735689600003';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`CREATE TYPE seguimiento_estado AS ENUM ('ACTIVO', 'FINALIZADO', 'CANCELADO')`);
    await queryRunner.query(`
      CREATE TABLE seguimientos (
        id              UUID               PRIMARY KEY DEFAULT gen_random_uuid(),
        sesion_id       UUID               NOT NULL UNIQUE,
        empresa_id      UUID               NOT NULL,
        entidad_id      UUID               NOT NULL,
        profesional_id  UUID               NOT NULL,
        iniciado_at     TIMESTAMPTZ        NOT NULL,
        estado          seguimiento_estado NOT NULL DEFAULT 'ACTIVO',
        created_at      TIMESTAMPTZ        NOT NULL DEFAULT now(),
        updated_at      TIMESTAMPTZ        NOT NULL DEFAULT now()
      )
    `);
    await queryRunner.query(`CREATE INDEX idx_seguimientos_entidad ON seguimientos (entidad_id, iniciado_at DESC)`);
    await queryRunner.query(`CREATE INDEX idx_seguimientos_empresa ON seguimientos (empresa_id)`);
    await queryRunner.query(
      `COMMENT ON COLUMN seguimientos.sesion_id IS 'MasRentable2 sesiones.id: the signed acta where the plan was chosen. No FK (other database).'`,
    );

    await queryRunner.query(`
      CREATE TABLE intake_cursores (
        nombre      VARCHAR(60) PRIMARY KEY,
        valor       TIMESTAMPTZ NOT NULL,
        updated_at  TIMESTAMPTZ NOT NULL DEFAULT now()
      )
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE IF EXISTS intake_cursores`);
    await queryRunner.query(`DROP TABLE IF EXISTS seguimientos`);
    await queryRunner.query(`DROP TYPE IF EXISTS seguimiento_estado`);
  }
}
