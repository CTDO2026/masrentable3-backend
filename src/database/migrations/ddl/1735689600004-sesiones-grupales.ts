import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * The follow-up plan itself: group sessions, which companies go to which, attendance, and the
 * emails that tell them.
 *
 * A company (a `seguimiento`) goes to any three group sessions and is finalized once it has
 * attended three. MasRentable2's `citas` are one company per cita; group sessions need a session
 * table plus a participation table, and the "one live booking" rule moves onto the latter.
 *
 * Status changes are rows, not overwrites, the same way MR2 keeps its citas: a rescheduled
 * participation stays as REPROGRAMADA and the new one points back at it (`reprogramada_de`), so
 * the history of who moved where, when and why is never lost.
 */
export class SesionesGrupales1735689600004 implements MigrationInterface {
  name = 'SesionesGrupales1735689600004';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`CREATE TYPE sesion_grupal_estado AS ENUM ('PROGRAMADA', 'CERRADA', 'CANCELADA')`);
    await queryRunner.query(`CREATE TYPE modalidad_sesion AS ENUM ('VIRTUAL', 'PRESENCIAL')`);
    await queryRunner.query(`CREATE TYPE participacion_estado AS ENUM ('ASIGNADA', 'ASISTIO', 'NO_ASISTIO', 'REPROGRAMADA', 'CANCELADA')`);
    await queryRunner.query(`CREATE TYPE asistencia_origen AS ENUM ('ENLACE', 'MANUAL', 'CSV', 'CIERRE')`);
    await queryRunner.query(`CREATE TYPE correo_estado AS ENUM ('PENDIENTE', 'ENVIADO', 'FALLIDO')`);

    await queryRunner.query(`
      CREATE TABLE sesiones_grupales (
        id                  UUID                 PRIMARY KEY DEFAULT gen_random_uuid(),
        titulo              VARCHAR(160)         NOT NULL DEFAULT 'Sesión de seguimiento',
        inicio_at           TIMESTAMPTZ          NOT NULL,
        fin_at              TIMESTAMPTZ          NOT NULL,
        modalidad           modalidad_sesion     NOT NULL,
        enlace_virtual      VARCHAR(400),
        lugar               VARCHAR(300),
        cupo                INTEGER,
        responsable_id      UUID                 NOT NULL,
        estado              sesion_grupal_estado NOT NULL DEFAULT 'PROGRAMADA',
        motivo_cancelacion  TEXT,
        cerrada_at          TIMESTAMPTZ,
        creado_por          UUID                 NOT NULL,
        created_at          TIMESTAMPTZ          NOT NULL DEFAULT now(),
        updated_at          TIMESTAMPTZ          NOT NULL DEFAULT now(),
        CONSTRAINT chk_sesion_grupal_rango CHECK (fin_at > inicio_at),
        CONSTRAINT chk_sesion_grupal_cupo CHECK (cupo IS NULL OR cupo > 0),
        CONSTRAINT chk_sesion_grupal_modalidad CHECK (
          (modalidad = 'VIRTUAL' AND enlace_virtual IS NOT NULL AND lugar IS NULL) OR
          (modalidad = 'PRESENCIAL' AND lugar IS NOT NULL AND enlace_virtual IS NULL)
        )
      )
    `);
    await queryRunner.query(`CREATE INDEX idx_sesiones_grupales_inicio ON sesiones_grupales (inicio_at)`);
    await queryRunner.query(
      `COMMENT ON COLUMN sesiones_grupales.responsable_id IS 'MasRentable2 users.id of the staff member running it. No FK (other database).'`,
    );

    await queryRunner.query(`
      CREATE TABLE participaciones (
        id                 UUID                 PRIMARY KEY DEFAULT gen_random_uuid(),
        sesion_grupal_id   UUID                 NOT NULL REFERENCES sesiones_grupales(id),
        seguimiento_id     UUID                 NOT NULL REFERENCES seguimientos(id),
        estado             participacion_estado NOT NULL DEFAULT 'ASIGNADA',
        asistencia_origen  asistencia_origen,
        asistencia_at      TIMESTAMPTZ,
        reprogramada_de    UUID                 UNIQUE REFERENCES participaciones(id),
        motivo             TEXT,
        asignada_por       UUID                 NOT NULL,
        actuado_por        UUID,
        created_at         TIMESTAMPTZ          NOT NULL DEFAULT now(),
        updated_at         TIMESTAMPTZ          NOT NULL DEFAULT now(),
        CONSTRAINT chk_participacion_asistio CHECK (
          estado <> 'ASISTIO' OR (asistencia_origen IS NOT NULL AND asistencia_at IS NOT NULL)
        )
      )
    `);
    // A company holds at most one live seat in a given session. "At most three live seats
    // overall" spans rows of several sessions, so the service enforces it under a row lock.
    await queryRunner.query(`
      CREATE UNIQUE INDEX uq_participacion_viva ON participaciones (sesion_grupal_id, seguimiento_id)
        WHERE estado IN ('ASIGNADA', 'ASISTIO')
    `);
    await queryRunner.query(`CREATE INDEX idx_participaciones_seguimiento ON participaciones (seguimiento_id)`);
    await queryRunner.query(`CREATE INDEX idx_participaciones_sesion ON participaciones (sesion_grupal_id)`);

    await queryRunner.query(`
      CREATE TABLE enlaces_asistencia (
        id                UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
        sesion_grupal_id  UUID        NOT NULL REFERENCES sesiones_grupales(id),
        token_hash        CHAR(64)    NOT NULL UNIQUE,
        abre_at           TIMESTAMPTZ NOT NULL,
        cierra_at         TIMESTAMPTZ NOT NULL,
        revocado_at       TIMESTAMPTZ,
        emitido_por       UUID        NOT NULL,
        created_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
        CONSTRAINT chk_enlace_ventana CHECK (cierra_at > abre_at)
      )
    `);
    // One usable link per session: issuing a new one revokes the previous in the same transaction.
    await queryRunner.query(`CREATE UNIQUE INDEX uq_enlace_vigente ON enlaces_asistencia (sesion_grupal_id) WHERE revocado_at IS NULL`);

    await queryRunner.query(`
      CREATE TABLE registros_asistencia (
        id                UUID         PRIMARY KEY DEFAULT gen_random_uuid(),
        sesion_grupal_id  UUID         NOT NULL REFERENCES sesiones_grupales(id),
        enlace_id         UUID         NOT NULL REFERENCES enlaces_asistencia(id),
        email             VARCHAR(160) NOT NULL,
        empresa_ids       UUID[]       NOT NULL DEFAULT '{}',
        ip                VARCHAR(64),
        user_agent        VARCHAR(400),
        created_at        TIMESTAMPTZ  NOT NULL DEFAULT now()
      )
    `);
    await queryRunner.query(`CREATE INDEX idx_registros_asistencia_sesion ON registros_asistencia (sesion_grupal_id, created_at)`);
    await queryRunner.query(
      `COMMENT ON TABLE registros_asistencia IS 'Every submission of the public attendance form, matched or not. Staff-only: crossed later with the Zoom attendance export.'`,
    );

    await queryRunner.query(`
      CREATE TABLE correos_salientes (
        id                  UUID          PRIMARY KEY DEFAULT gen_random_uuid(),
        destinatario        VARCHAR(160)  NOT NULL,
        asunto              VARCHAR(200)  NOT NULL,
        plantilla           VARCHAR(60)   NOT NULL,
        datos               JSONB         NOT NULL,
        referencia          VARCHAR(120)  UNIQUE,
        estado              correo_estado NOT NULL DEFAULT 'PENDIENTE',
        intentos            INTEGER       NOT NULL DEFAULT 0,
        proximo_intento_at  TIMESTAMPTZ   NOT NULL DEFAULT now(),
        enviado_at          TIMESTAMPTZ,
        error               TEXT,
        created_at          TIMESTAMPTZ   NOT NULL DEFAULT now(),
        updated_at          TIMESTAMPTZ   NOT NULL DEFAULT now()
      )
    `);
    await queryRunner.query(`CREATE INDEX idx_correos_pendientes ON correos_salientes (proximo_intento_at) WHERE estado = 'PENDIENTE'`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE IF EXISTS correos_salientes`);
    await queryRunner.query(`DROP TABLE IF EXISTS registros_asistencia`);
    await queryRunner.query(`DROP TABLE IF EXISTS enlaces_asistencia`);
    await queryRunner.query(`DROP TABLE IF EXISTS participaciones`);
    await queryRunner.query(`DROP TABLE IF EXISTS sesiones_grupales`);
    await queryRunner.query(`DROP TYPE IF EXISTS correo_estado`);
    await queryRunner.query(`DROP TYPE IF EXISTS asistencia_origen`);
    await queryRunner.query(`DROP TYPE IF EXISTS participacion_estado`);
    await queryRunner.query(`DROP TYPE IF EXISTS modalidad_sesion`);
    await queryRunner.query(`DROP TYPE IF EXISTS sesion_grupal_estado`);
  }
}
