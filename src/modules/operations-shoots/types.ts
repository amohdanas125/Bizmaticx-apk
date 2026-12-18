import type { Role } from '@/modules/identity-access/types';

export const TASK_PRIORITIES = ['low', 'medium', 'high', 'urgent'] as const;
export type TaskPriority = (typeof TASK_PRIORITIES)[number];

export const TASK_STATUSES = ['todo', 'in_progress', 'in_review', 'blocked', 'done'] as const;
export type TaskStatus = (typeof TASK_STATUSES)[number];

export const SHOOT_STATUSES = [
  'scheduled',
  'confirmed',
  'completed',
  'rescheduled',
  'cancelled',
] as const;
export type ShootStatus = (typeof SHOOT_STATUSES)[number];

export interface TaskChecklistItem {
  id: string;
  label: string;
  done: boolean;
}

export interface TaskTemplateItem {
  title: string;
  priority: TaskPriority;
  offsetDueDays: number;
  checklistLabels: string[];
}

export interface ShootShotItem {
  id: string;
  shot: string;
  done: boolean;
}

export interface TaskTemplateRecord {
  id: string;
  name: string;
  description: string | null;
  defaultTasksJson: TaskTemplateItem[];
  active: boolean;
  createdBy: string;
  createdAt: Date;
  updatedAt: Date;
}

export interface TaskRecord {
  id: string;
  projectId: string;
  projectName: string;
  clientId: string;
  clientName: string;
  workItemId: string | null;
  title: string;
  priority: TaskPriority;
  status: TaskStatus;
  startDate: string;
  dueDate: string;
  assignedUserId: string | null;
  assignedUserName: string | null;
  checklistJson: TaskChecklistItem[];
  notes: string | null;
  isOverdue: boolean;
  isDueToday: boolean;
  createdBy: string;
  createdAt: Date;
  updatedAt: Date;
}

export interface ShootRecord {
  id: string;
  clientId: string;
  clientName: string;
  projectId: string | null;
  projectName: string | null;
  title: string;
  shootDate: string;
  shootTime: string;
  location: string;
  crewUserIdsJson: string[];
  crewNames: string[];
  shotListJson: ShootShotItem[];
  status: ShootStatus;
  clientConfirmed: boolean;
  clientConfirmedAt: Date | null;
  clientConfirmedByUserId: string | null;
  notes: string | null;
  createdBy: string;
  createdAt: Date;
  updatedAt: Date;
}

export interface StaffWorkloadRow {
  userId: string;
  name: string;
  role: Role;
  openTasksCount: number;
  dueTodayCount: number;
  overdueTasksCount: number;
  upcomingShootsCount: number;
}
