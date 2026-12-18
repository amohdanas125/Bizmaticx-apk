import type { AuthContext } from '@/modules/identity-access/types';
import type { ShootRecord, StaffWorkloadRow, TaskRecord } from './types';

export type {
  ShootRecord,
  ShootShotItem,
  ShootStatus,
  StaffWorkloadRow,
  TaskChecklistItem,
  TaskPriority,
  TaskRecord,
  TaskStatus,
  TaskTemplateItem,
  TaskTemplateRecord,
} from './types';

export interface OperationsSummaryMetrics {
  openTasksCount: number;
  tasksDueTodayCount: number;
  overdueTasksCount: number;
  upcomingShootsCount: number;
  pendingClientConfirmShootsCount: number;
}

export interface OperationsShootsBoundary {
  getOperationsSummary(ctx: AuthContext): Promise<OperationsSummaryMetrics>;
  listTasks(ctx: AuthContext): Promise<TaskRecord[]>;
  listShoots(ctx: AuthContext): Promise<ShootRecord[]>;
  getTeamWorkload(ctx: AuthContext): Promise<StaffWorkloadRow[]>;
}
