import { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateUsersTable1735689600000 implements MigrationInterface {
  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TYPE user_role AS ENUM ('USER', 'ADMIN', 'SUPER_ADMIN')
    `);

    await queryRunner.query(`
      CREATE TABLE users (
        id                    UUID          PRIMARY KEY DEFAULT gen_random_uuid(),
        name                  VARCHAR(100)  NOT NULL,
        email                 VARCHAR       NOT NULL UNIQUE,
        phone                 VARCHAR(30),
        password_hash         VARCHAR       NOT NULL,
        role                  user_role     NOT NULL,
        is_active             BOOLEAN       NOT NULL DEFAULT true,
        email_verified_at     TIMESTAMPTZ,
        must_change_password  BOOLEAN       NOT NULL DEFAULT false,
        created_at            TIMESTAMPTZ   NOT NULL DEFAULT now(),
        updated_at            TIMESTAMPTZ   NOT NULL DEFAULT now()
      )
    `);

    await queryRunner.query(`CREATE INDEX idx_users_email ON users (email)`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE IF EXISTS users`);
    await queryRunner.query(`DROP TYPE IF EXISTS user_role`);
  }
}
