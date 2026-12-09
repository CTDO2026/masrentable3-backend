import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * The outbox that keeps MasRentable2's copy of every follow-up up to date.
 *
 * MR2 shows follow-up progress in its dashboard and its "Base del hito con seguimiento" report,
 * from a mirror (`seguimientos_mr3`) that only this system writes, through MR2's
 * `PUT /servicio-mr3/seguimientos`. One row here means "this follow-up changed and MR2 has not
 * been told yet". `SincronizacionMr2Service` sends a full snapshot and deletes the row.
 *
 * **Triggers mark the rows, not the services.** Anything that changes a follow-up, one of its
 * seats, or the date or title of a session with seats in it marks the follow-up, in the same
 * transaction. A new code path cannot forget to, and a rolled-back change marks nothing.
 *
 * **One row per follow-up.** Ten changes before the worker's next pass coalesce into one row
 * and one snapshot. `solicitado_at` moves on every change (`clock_timestamp()`, so two changes
 * never share a value), which is how the worker knows not to delete a row that changed while
 * it was sending.
 *
 * Every existing follow-up is queued here too, so the first deploy pushes them all.
 */
export class SincronizacionMr21735689600005 implements MigrationInterface {
  name = 'SincronizacionMr21735689600005';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE sincronizaciones_mr2 (
        seguimiento_id      UUID        PRIMARY KEY REFERENCES seguimientos(id) ON DELETE CASCADE,
        solicitado_at       TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
        intentos            INTEGER     NOT NULL DEFAULT 0,
        proximo_intento_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
        error               TEXT
      )
    `);
    await queryRunner.query(`CREATE INDEX idx_sincronizaciones_mr2_proximo ON sincronizaciones_mr2 (proximo_intento_at)`);

    await queryRunner.query(`
      CREATE FUNCTION marcar_sincronizacion_mr2() RETURNS trigger LANGUAGE plpgsql AS $$
      DECLARE
        cambiados UUID[];
      BEGIN
        -- One branch per table: NEW has different columns in each, and PL/pgSQL looks a field
        -- up when it prepares the statement, even one behind a false condition.
        IF TG_TABLE_NAME = 'seguimientos' THEN
          cambiados := ARRAY[NEW.id];
        ELSIF TG_TABLE_NAME = 'participaciones' THEN
          cambiados := ARRAY[NEW.seguimiento_id];
        ELSE
          SELECT array_agg(DISTINCT p.seguimiento_id) INTO cambiados
            FROM participaciones p WHERE p.sesion_grupal_id = NEW.id;
        END IF;

        INSERT INTO sincronizaciones_mr2 (seguimiento_id)
        SELECT DISTINCT unnest(COALESCE(cambiados, '{}'::uuid[]))
        ON CONFLICT (seguimiento_id) DO UPDATE
          SET solicitado_at = clock_timestamp(), proximo_intento_at = now(), intentos = 0, error = NULL;
        RETURN NULL;
      END
      $$
    `);
    await queryRunner.query(`
      CREATE TRIGGER trg_seguimientos_sincronizar_mr2
        AFTER INSERT OR UPDATE ON seguimientos
        FOR EACH ROW EXECUTE FUNCTION marcar_sincronizacion_mr2()
    `);
    await queryRunner.query(`
      CREATE TRIGGER trg_participaciones_sincronizar_mr2
        AFTER INSERT OR UPDATE ON participaciones
        FOR EACH ROW EXECUTE FUNCTION marcar_sincronizacion_mr2()
    `);
    // Only the columns MR2 copies into its seats. Closing or cancelling a session changes the
    // seats themselves, which their own trigger already covers.
    await queryRunner.query(`
      CREATE TRIGGER trg_sesiones_grupales_sincronizar_mr2
        AFTER UPDATE OF titulo, inicio_at, fin_at, modalidad ON sesiones_grupales
        FOR EACH ROW EXECUTE FUNCTION marcar_sincronizacion_mr2()
    `);

    await queryRunner.query(`INSERT INTO sincronizaciones_mr2 (seguimiento_id) SELECT id FROM seguimientos ON CONFLICT DO NOTHING`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TRIGGER IF EXISTS trg_sesiones_grupales_sincronizar_mr2 ON sesiones_grupales`);
    await queryRunner.query(`DROP TRIGGER IF EXISTS trg_participaciones_sincronizar_mr2 ON participaciones`);
    await queryRunner.query(`DROP TRIGGER IF EXISTS trg_seguimientos_sincronizar_mr2 ON seguimientos`);
    await queryRunner.query(`DROP FUNCTION IF EXISTS marcar_sincronizacion_mr2()`);
    await queryRunner.query(`DROP TABLE IF EXISTS sincronizaciones_mr2`);
  }
}
