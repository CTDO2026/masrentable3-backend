import { AuditAction } from '../enums/audit.enum';

export interface AuditLogParams {
  entityName: string;
  entityId: string;
  action: AuditAction;
  changedBy?: string;
  previousValue?: Record<string, unknown>;
  newValue?: Record<string, unknown>;
  metadata?: Record<string, unknown>;
  ipAddress?: string;
}

export interface AuditLogsFilter {
  action?: AuditAction;
  entityName?: string;
  changedBy?: string;
  entityId?: string;
  dateFrom?: string;
  dateTo?: string;
  limit?: number;
  offset?: number;
}
