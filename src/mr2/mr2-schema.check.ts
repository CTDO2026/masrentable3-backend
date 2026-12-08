import { Injectable, Logger, OnApplicationBootstrap } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { MR2 } from './mr2.constants';

/** table name → the column names this app expects in it. */
export type Esperadas = Map<string, string[]>;

/** Which expected `table.column` pairs are not among the columns Postgres reports. */
export function columnasFaltantes(esperadas: Esperadas, presentes: Array<{ table_name: string; column_name: string }>): string[] {
  const hay = new Set(presentes.map((fila) => `${fila.table_name}.${fila.column_name}`));
  const faltan: string[] = [];
  for (const [tabla, columnas] of esperadas) {
    for (const columna of columnas) {
      if (!hay.has(`${tabla}.${columna}`)) faltan.push(`${tabla}.${columna}`);
    }
  }
  return faltan;
}

/**
 * Refuses to boot if MasRentable2's schema no longer has a column MasRentable3 mirrors.
 *
 * The two apps deploy independently. Without this check, a rename in MR2 shows up as a 500 on
 * whichever screen happens to touch that column first, possibly days later. With it, the
 * deploy fails at once and the log names the column.
 *
 * It reads `information_schema.columns` as `mr3_lector`. Postgres only lists columns the
 * current role holds a privilege on, so this also catches a grant missing from
 * mr3-lector.sql, not just a rename.
 */
@Injectable()
export class Mr2SchemaCheck implements OnApplicationBootstrap {
  private readonly logger = new Logger(Mr2SchemaCheck.name);

  constructor(@InjectDataSource(MR2) private readonly mr2: DataSource) {}

  async onApplicationBootstrap(): Promise<void> {
    const esperadas: Esperadas = new Map(
      this.mr2.entityMetadatas.map((meta) => [meta.tableName, meta.columns.map((columna) => columna.databaseName)]),
    );

    const presentes = await this.mr2.query<Array<{ table_name: string; column_name: string }>>(
      `SELECT table_name, column_name
         FROM information_schema.columns
        WHERE table_schema = current_schema() AND table_name = ANY($1)`,
      [[...esperadas.keys()]],
    );

    const faltan = columnasFaltantes(esperadas, presentes);
    if (faltan.length) {
      throw new Error(
        `MasRentable2 schema drift: missing or not granted to this role: ${faltan.join(', ')}. ` +
          'Either MR2 renamed/dropped a column (coordinate, then update src/mr2/entities) or ' +
          'scripts/sql/mr3-lector.sql in the MR2 repo needs re-running.',
      );
    }

    this.logger.log(`MasRentable2 schema OK (${esperadas.size} tables mirrored)`);
  }
}
