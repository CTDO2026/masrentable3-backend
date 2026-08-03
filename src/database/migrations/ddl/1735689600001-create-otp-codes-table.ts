import { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateOtpCodesTable1735689600001 implements MigrationInterface {
  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TYPE otp_type AS ENUM ('EMAIL_VERIFICATION', 'PASSWORD_RESET')
    `);

    await queryRunner.query(`
      CREATE TABLE otp_codes (
        id         UUID      PRIMARY KEY DEFAULT gen_random_uuid(),
        user_id    UUID      NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        code       CHAR(6)   NOT NULL,
        type       otp_type  NOT NULL,
        attempts   INTEGER   NOT NULL DEFAULT 0,
        expires_at TIMESTAMP NOT NULL,
        used_at    TIMESTAMP,
        created_at TIMESTAMP NOT NULL DEFAULT now()
      )
    `);

    await queryRunner.query(`CREATE INDEX idx_otp_codes_user_id ON otp_codes(user_id)`);
    await queryRunner.query(`CREATE INDEX idx_otp_codes_lookup ON otp_codes(user_id, type, used_at)`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE IF EXISTS otp_codes`);
    await queryRunner.query(`DROP TYPE IF EXISTS otp_type`);
  }
}
