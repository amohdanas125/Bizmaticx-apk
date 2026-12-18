import type {
  ShootRecord,
  ShootStatus,
  TaskPriority,
  TaskRecord,
  TaskStatus,
  TaskTemplateRecord,
} from '@/modules/operations-shoots/types';

export interface SerializedTask extends Omit<TaskRecord, 'createdAt' | 'updatedAt'> {
  createdAt: string;
  updatedAt: string;
}

export interface SerializedShoot
  extends Omit<ShootRecord, 'clientConfirmedAt' | 'createdAt' | 'updatedAt'> {
  clientConfirmedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface SerializedTaskTemplate
  extends Omit<TaskTemplateRecord, 'createdAt' | 'updatedAt'> {
  createdAt: string;
  updatedAt: string;
}

export function serializeTask(t: TaskRecord): SerializedTask {
  return {
    ...t,
    createdAt: t.createdAt.toISOString(),
    updatedAt: t.updatedAt.toISOString(),
  };
}

export function serializeShoot(s: ShootRecord): SerializedShoot {
  return {
    ...s,
    clientConfirmedAt: s.clientConfirmedAt ? s.clientConfirmedAt.toISOString() : null,
    createdAt: s.createdAt.toISOString(),
    updatedAt: s.updatedAt.toISOString(),
  };
}

export function serializeTemplate(tpl: TaskTemplateRecord): SerializedTaskTemplate {
  return {
    ...tpl,
    createdAt: tpl.createdAt.toISOString(),
    updatedAt: tpl.updatedAt.toISOString(),
  };
}

export const TASK_PRIORITY_STYLE: Record<TaskPriority, string> = {
  low: 'bg-slate-100 text-slate-700',
  medium: 'bg-sky-50 text-sky-700',
  high: 'bg-amber-50 text-amber-800',
  urgent: 'bg-rose-100 text-rose-800',
};

export const TASK_STATUS_STYLE: Record<TaskStatus, string> = {
  todo: 'bg-slate-100 text-slate-700',
  in_progress: 'bg-sky-50 text-sky-700',
  in_review: 'bg-amber-50 text-amber-800',
  blocked: 'bg-rose-50 text-rose-700',
  done: 'bg-emerald-50 text-emerald-700',
};

export const SHOOT_STATUS_STYLE: Record<ShootStatus, string> = {
  scheduled: 'bg-amber-50 text-amber-800',
  confirmed: 'bg-emerald-50 text-emerald-700',
  completed: 'bg-teal-50 text-teal-800',
  rescheduled: 'bg-indigo-50 text-indigo-700',
  cancelled: 'bg-rose-50 text-rose-700',
};
