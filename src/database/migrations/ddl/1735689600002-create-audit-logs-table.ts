import { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateAuditLogsTable1735689600002 implements MigrationInterface {
  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TYPE audit_action AS ENUM (
        'CREATE', 'UPDATE', 'DELETE', 'STATUS_CHANGE', 'ASSIGNMENT',
        'LOGIN', 'LOGOUT', 'OTP_ATTEMPT', 'EXPORT'
      )
    `);

    await queryRunner.query(`
      CREATE TABLE audit_logs (
        id             UUID          PRIMARY KEY DEFAULT gen_random_uuid(),
        entity_name    VARCHAR       NOT NULL,
        entity_id      UUID          NOT NULL,
        action         audit_action  NOT NULL,
        -- MasRentable2 users.id. No FK: accounts live in MR2's database, not this one.
        changed_by     UUID,
        previous_value JSONB,
        new_value      JSONB,
        metadata       JSONB,
        ip_address     VARCHAR,
        created_at     TIMESTAMPTZ   NOT NULL DEFAULT now()
      )
    `);

    await queryRunner.query(`CREATE INDEX idx_audit_logs_entity ON audit_logs(entity_name, entity_id)`);
    await queryRunner.query(`CREATE INDEX idx_audit_logs_changed_by ON audit_logs(changed_by)`);
    await queryRunner.query(`CREATE INDEX idx_audit_logs_created_at ON audit_logs(created_at DESC)`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE IF EXISTS audit_logs`);
    await queryRunner.query(`DROP TYPE IF EXISTS audit_action`);
  }
}
