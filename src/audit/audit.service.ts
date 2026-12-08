import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { AuditLog } from './entities/audit-log.entity';
import { AuditLogParams, AuditLogsFilter } from './interfaces/audit-log.interface';
import { Mr2LecturaService } from 'src/mr2/mr2-lectura.service';

export interface AuditLogRow {
  id: string;
  entityName: string;
  entityId: string;
  action: string;
  changedBy: string | null;
  changedByName: string | null;
  changedByEmail: string | null;
  previousValue: Record<string, unknown> | null;
  newValue: Record<string, unknown> | null;
  metadata: Record<string, unknown> | null;
  ipAddress: string | null;
  createdAt: Date;
}

@Injectable()
export class AuditService {
  constructor(
    @InjectRepository(AuditLog)
    private readonly repo: Repository<AuditLog>,
    private readonly mr2: Mr2LecturaService,
  ) {}

  async log(params: AuditLogParams): Promise<void> {
    await this.repo.save(this.repo.create(params));
  }

  findByEntity(entityName: string, entityId: string): Promise<AuditLog[]> {
    return this.repo.find({ where: { entityName, entityId }, order: { createdAt: 'DESC' } });
  }

  /**
   * Generic filtered listing. The actor's name/email come from MasRentable2 (see below).
   *
   * MasRentable's version of this grew a dozen entity-specific LEFT JOINs to resolve
   * "what does entity_id actually refer to" for its domain tables — that's genuinely
   * useful once you HAVE domain tables to join to, but it's exactly the kind of
   * business-specific complexity a skeleton shouldn't carry. Add joins here as your
   * domain modules take shape; keep entityName spellings consistent when you do (see
   * the entity.ts comment).
   */
  async findAll(filters: AuditLogsFilter): Promise<{ data: AuditLogRow[]; total: number; offset: number; limit: number }> {
    const limit = Math.min(filters.limit ?? 50, 200);
    const offset = filters.offset ?? 0;

    const qb = this.repo
      .createQueryBuilder('al')
      .select([
        'al.id AS "id"',
        'al.entity_name AS "entityName"',
        'al.entity_id AS "entityId"',
        'al.action AS "action"',
        'al.changed_by AS "changedBy"',
        'al.previous_value AS "previousValue"',
        'al.new_value AS "newValue"',
        'al.metadata AS "metadata"',
        'al.ip_address AS "ipAddress"',
        'al.created_at AS "createdAt"',
      ])
      .orderBy('al.created_at', 'DESC')
      .offset(offset)
      .limit(limit);

    if (filters.action) qb.andWhere('al.action = :action', { action: filters.action });
    if (filters.entityName) qb.andWhere('al.entity_name = :entityName', { entityName: filters.entityName });
    if (filters.changedBy) qb.andWhere('al.changed_by = :changedBy', { changedBy: filters.changedBy });
    if (filters.entityId) qb.andWhere('al.entity_id = :entityId', { entityId: filters.entityId });
    if (filters.dateFrom) qb.andWhere('al.created_at >= :dateFrom', { dateFrom: filters.dateFrom });
    if (filters.dateTo) qb.andWhere('al.created_at <= :dateTo', { dateTo: filters.dateTo });

    const [filas, total] = await Promise.all([qb.getRawMany<AuditLogRow>(), qb.getCount()]);

    // Accounts live in MasRentable2, so the actor's name is looked up there in one batch
    // instead of joined: there is no `users` table in this database.
    const actores = await this.mr2.usuariosPorId(filas.map((fila) => fila.changedBy).filter((id): id is string => !!id));
    const data = filas.map((fila) => {
      const actor = fila.changedBy ? actores.get(fila.changedBy) : undefined;
      return { ...fila, changedByName: actor?.name ?? null, changedByEmail: actor?.email ?? null };
    });

    return { data, total, offset, limit };
  }
}
