-- PASO 2 de 2. Se corre en la base de MasRentable3, en la misma carpeta que el paso 1.
--
-- Crea un seguimiento ACTIVO, sin sesiones, por cada acta de `empresas-previas.csv`: las
-- mismas columnas que llena el ingreso automático (SeguimientosIntakeService), que solo toma
-- las actas dirigidas al plan de seguimiento (MR2_DIRECCIONAMIENTO_SEGUIMIENTO_ID).
--
-- OJO: estas actas no llevan ese direccionamiento. Despliegue antes el cambio de
-- Mr2LecturaService.actaVigente, o MR3 las mostrará como «Acta no vigente».
--
-- - Se puede repetir: un acta que ya tiene seguimiento se omite.
-- - Una empresa que ya tiene seguimiento por OTRA acta también se omite, para no duplicarla.
-- - No envía correos. Un disparador avisa solo a MR2, para sus estadísticas.
--
-- Termina en ROLLBACK (ensayo). Para aplicarlo, cambie la última línea por COMMIT.

\set ON_ERROR_STOP on
\set esperadas 323

BEGIN;

CREATE TEMP TABLE _previas (
  sesion_id uuid PRIMARY KEY, empresa_id uuid NOT NULL UNIQUE, entidad_id uuid NOT NULL,
  profesional_id uuid NOT NULL, firmado_at timestamptz NOT NULL
) ON COMMIT DROP;
\copy _previas FROM 'empresas-previas.csv' WITH (FORMAT csv, HEADER)

SELECT set_config('previas.esperadas', :'esperadas', true) AS esperadas, count(*) AS en_archivo FROM _previas;
DO $$
BEGIN
  IF (SELECT count(*) FROM _previas) <> current_setting('previas.esperadas')::int THEN
    RAISE EXCEPTION 'El archivo trae % empresas y se esperaban %. No se cambió nada.',
      (SELECT count(*) FROM _previas), current_setting('previas.esperadas');
  END IF;
END
$$;

-- Que el ingreso automático no cree uno de estos entre la revisión y el INSERT.
LOCK TABLE seguimientos IN SHARE ROW EXCLUSIVE MODE;

-- Las que se omiten, con el motivo:
SELECT p.empresa_id, s.id AS seguimiento_id, s.estado,
       CASE WHEN s.sesion_id = p.sesion_id THEN 'YA CREADO' ELSE 'YA EN MR3 POR OTRA ACTA' END AS motivo
  FROM _previas p JOIN seguimientos s ON s.empresa_id = p.empresa_id;

WITH nuevos AS (
  INSERT INTO seguimientos (sesion_id, empresa_id, entidad_id, profesional_id, iniciado_at)
  SELECT p.sesion_id, p.empresa_id, p.entidad_id, p.profesional_id, p.firmado_at
    FROM _previas p
   WHERE NOT EXISTS (SELECT 1 FROM seguimientos s WHERE s.empresa_id = p.empresa_id)
  RETURNING id
)
SELECT count(*) AS seguimientos_creados FROM nuevos;

SELECT count(DISTINCT p.empresa_id) AS empresas_del_archivo_en_mr3
  FROM _previas p JOIN seguimientos s ON s.empresa_id = p.empresa_id;

-- Ensayo por defecto. Cambie por COMMIT cuando la salida sea la esperada.
ROLLBACK;
