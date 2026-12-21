'use client';

import { useState } from 'react';
import {
  AlertTriangle,
  CalendarDays,
  CheckCircle2,
  ClipboardList,
  Layers,
  Plus,
  Users,
  X,
} from 'lucide-react';
import { addDaysIso, getIstTodayIso } from '@/modules/clients-packages/lifecycle';
import type { Role } from '@/modules/identity-access/types';
import type { OperationsSummaryMetrics, StaffWorkloadRow } from '@/modules/operations-shoots/contracts';
import {
  SHOOT_STATUSES,
  TASK_PRIORITIES,
  TASK_STATUSES,
  type ShootStatus,
  type TaskPriority,
  type TaskStatus,
} from '@/modules/operations-shoots/types';
import type { SerializedProject } from '@/components/work/work-labels';
import {
  SHOOT_STATUS_STYLE,
  TASK_PRIORITY_STYLE,
  TASK_STATUS_STYLE,
  type SerializedShoot,
  type SerializedTask,
  type SerializedTaskTemplate,
} from './operations-labels';

interface ClientOption {
  id: string;
  businessName: string;
}

interface StaffOption {
  id: string;
  name: string;
  role: Role;
}

type OpsTab = 'tasks' | 'shoots' | 'templates' | 'workload';

export function OperationsManager({
  initialTasks,
  initialShoots,
  initialTemplates,
  initialWorkload,
  initialSummary,
  clients,
  projects,
  staffOptions,
  currentUserRole,
}: {
  initialTasks: SerializedTask[];
  initialShoots: SerializedShoot[];
  initialTemplates: SerializedTaskTemplate[];
  initialWorkload: StaffWorkloadRow[];
  initialSummary: OperationsSummaryMetrics;
  clients: ClientOption[];
  projects: SerializedProject[];
  staffOptions: StaffOption[];
  currentUserRole: Role;
}) {
  const isOwner = currentUserRole === 'super_admin';
  const isAdmin = currentUserRole === 'super_admin' || currentUserRole === 'admin_manager';
  const todayIso = getIstTodayIso();

  const [tab, setTab] = useState<OpsTab>('tasks');
  const [tasksList, setTasksList] = useState<SerializedTask[]>(initialTasks);
  const [shootsList, setShootsList] = useState<SerializedShoot[]>(initialShoots);
  const [templatesList, setTemplatesList] = useState<SerializedTaskTemplate[]>(initialTemplates);
  const [workloadList, setWorkloadList] = useState<StaffWorkloadRow[]>(initialWorkload);

  const [filterClientId, setFilterClientId] = useState('');
  const [overdueOnly, setOverdueOnly] = useState(false);

  // Create Task state
  const [showNewTask, setShowNewTask] = useState(false);
  const [taskProjectId, setTaskProjectId] = useState(projects[0]?.id ?? '');
  const [taskTitle, setTaskTitle] = useState('');
  const [taskPriority, setTaskPriority] = useState<TaskPriority>('medium');
  const [taskDueDate, setTaskDueDate] = useState(addDaysIso(todayIso, 3));
  const [taskAssigneeId, setTaskAssigneeId] = useState('');
  const [taskChecklistRaw, setTaskChecklistRaw] = useState('Draft script\nReview brand assets');

  // Create Shoot state
  const [showNewShoot, setShowNewShoot] = useState(false);
  const [shootClientId, setShootClientId] = useState(clients[0]?.id ?? '');
  const [shootProjectId, setShootProjectId] = useState('');
  const [shootTitle, setShootTitle] = useState('');
  const [shootDate, setShootDate] = useState(addDaysIso(todayIso, 2));
  const [shootTime, setShootTime] = useState('10:30');
  const [shootLocation, setShootLocation] = useState('');
  const [shootCrewIds, setShootCrewIds] = useState<string[]>([]);
  const [shootShotsRaw, setShootShotsRaw] = useState('Intro hook\nProduct B-roll');

  // Create & Apply Template state
  const [tplName, setTplName] = useState('');
  const [tplDesc, setTplDesc] = useState('');
  const [tplTaskTitle, setTplTaskTitle] = useState('Monthly Reels Scripting & Hook Prep');
  const [tplChecklistRaw, setTplChecklistRaw] = useState('Finalize hooks\nShare brief with editor');
  const [applyTplId, setApplyTplId] = useState(initialTemplates[0]?.id ?? '');
  const [applyProjectId, setApplyProjectId] = useState(projects[0]?.id ?? '');
  const [applyStartDate, setApplyStartDate] = useState(todayIso);
  const [applyAssigneeId, setApplyAssigneeId] = useState('');

  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const visibleTasks = tasksList.filter((t) => {
    if (filterClientId && t.clientId !== filterClientId) return false;
    if (overdueOnly && !t.isOverdue) return false;
    return true;
  });

  const visibleShoots = shootsList.filter(
    (s) => !filterClientId || s.clientId === filterClientId,
  );

  const openTasksCount =
    tasksList.length === 0
      ? 0
      : tasksList.filter((t) => t.status !== 'done').length || initialSummary.openTasksCount;
  const dueTodayCount = tasksList.filter((t) => t.isDueToday).length;
  const overdueCount = tasksList.filter((t) => t.isOverdue).length;
  const upcomingShootsCount = shootsList.filter(
    (s) => s.status !== 'cancelled' && s.status !== 'completed' && s.shootDate >= todayIso,
  ).length;

  async function refreshWorkload() {
    if (!isAdmin) return;
    const res = await fetch('/api/operations/workload');
    if (res.ok) {
      setWorkloadList((await res.json()).data as StaffWorkloadRow[]);
    }
  }

  async function handleCreateTask(e: React.FormEvent) {
    e.preventDefault();
    setBusyKey('create-task');
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      const checklist = taskChecklistRaw
        .split('\n')
        .map((l) => l.trim())
        .filter(Boolean)
        .map((label, idx) => ({ id: `c_${idx + 1}`, label, done: false }));

      const res = await fetch('/api/tasks', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          projectId: taskProjectId,
          title: taskTitle,
          priority: taskPriority,
          status: 'todo',
          startDate: todayIso,
          dueDate: taskDueDate,
          assignedUserId: taskAssigneeId || null,
          checklist,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        setErrorMsg(json.error?.message || 'Failed to create task');
        return;
      }
      setTasksList((prev) => [json.data as SerializedTask, ...prev]);
      setTaskTitle('');
      setShowNewTask(false);
      setSuccessMsg('Task created.');
      await refreshWorkload();
    } finally {
      setBusyKey(null);
    }
  }

  async function handleTaskPatch(
    task: SerializedTask,
    patch: { status?: TaskStatus; checklist?: SerializedTask['checklistJson'] },
  ) {
    setBusyKey(task.id);
    setErrorMsg(null);
    try {
      const res = await fetch(`/api/tasks/${task.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(patch),
      });
      const json = await res.json();
      if (!res.ok) {
        setErrorMsg(json.error?.message || 'Failed to update task');
        return;
      }
      const updated = json.data as SerializedTask;
      setTasksList((prev) => prev.map((t) => (t.id === updated.id ? updated : t)));
      await refreshWorkload();
    } finally {
      setBusyKey(null);
    }
  }

  async function handleCreateShoot(e: React.FormEvent) {
    e.preventDefault();
    setBusyKey('create-shoot');
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      const shotList = shootShotsRaw
        .split('\n')
        .map((l) => l.trim())
        .filter(Boolean)
        .map((shot, idx) => ({ id: `s_${idx + 1}`, shot, done: false }));

      const res = await fetch('/api/shoots', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          clientId: shootClientId,
          projectId: shootProjectId || null,
          title: shootTitle,
          shootDate,
          shootTime,
          location: shootLocation,
          crewUserIds: shootCrewIds,
          shotList,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        setErrorMsg(json.error?.message || 'Failed to schedule shoot');
        return;
      }
      setShootsList((prev) => [...prev, json.data as SerializedShoot]);
      setShootTitle('');
      setShootLocation('');
      setShowNewShoot(false);
      setSuccessMsg('Shoot scheduled.');
      await refreshWorkload();
    } finally {
      setBusyKey(null);
    }
  }

  async function handleShootPatch(
    shoot: SerializedShoot,
    patch: { status?: ShootStatus; shotList?: SerializedShoot['shotListJson'] },
  ) {
    setBusyKey(shoot.id);
    setErrorMsg(null);
    try {
      const res = await fetch(`/api/shoots/${shoot.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(patch),
      });
      const json = await res.json();
      if (!res.ok) {
        setErrorMsg(json.error?.message || 'Failed to update shoot');
        return;
      }
      const updated = json.data as SerializedShoot;
      setShootsList((prev) => prev.map((s) => (s.id === updated.id ? updated : s)));
      await refreshWorkload();
    } finally {
      setBusyKey(null);
    }
  }

  async function handleCreateTemplate(e: React.FormEvent) {
    e.preventDefault();
    setBusyKey('create-tpl');
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      const checklistLabels = tplChecklistRaw
        .split('\n')
        .map((s) => s.trim())
        .filter(Boolean);
      const res = await fetch('/api/task-templates', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: tplName,
          description: tplDesc || null,
          defaultTasks: [
            {
              title: tplTaskTitle,
              priority: 'high',
              offsetDueDays: 3,
              checklistLabels,
            },
          ],
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        setErrorMsg(json.error?.message || 'Failed to create task template');
        return;
      }
      const created = json.data as SerializedTaskTemplate;
      setTemplatesList((prev) => [created, ...prev]);
      setApplyTplId(created.id);
      setTplName('');
      setTplDesc('');
      setSuccessMsg(`Template "${created.name}" created.`);
    } finally {
      setBusyKey(null);
    }
  }

  async function handleApplyTemplate(e: React.FormEvent) {
    e.preventDefault();
    if (!applyTplId || !applyProjectId) return;
    setBusyKey('apply-tpl');
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      const res = await fetch(`/api/task-templates/${applyTplId}/apply`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          projectId: applyProjectId,
          startDate: applyStartDate,
          assignedUserId: applyAssigneeId || null,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        setErrorMsg(json.error?.message || 'Failed to apply template');
        return;
      }
      const createdTasks = json.data as SerializedTask[];
      setTasksList((prev) => [...createdTasks, ...prev]);
      setTab('tasks');
      setSuccessMsg(`Created ${createdTasks.length} task(s) from template.`);
      await refreshWorkload();
    } finally {
      setBusyKey(null);
    }
  }

  return (
    <div className="space-y-6">
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <p className="text-xs text-slate-500">Open Tasks</p>
          <p className="mt-1 text-xl font-bold text-slate-900">{openTasksCount}</p>
        </div>
        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <p className="text-xs text-slate-500">Due Today (IST)</p>
          <p className="mt-1 text-xl font-bold text-amber-700">{dueTodayCount}</p>
        </div>
        <div className="rounded-2xl border border-rose-200 bg-rose-50/40 p-5 shadow-sm">
          <p className="text-xs text-rose-700">Overdue Alerts</p>
          <p className="mt-1 text-xl font-bold text-rose-800">{overdueCount}</p>
        </div>
        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <p className="text-xs text-slate-500">Upcoming Shoots</p>
          <p className="mt-1 text-xl font-bold text-sky-700">{upcomingShootsCount}</p>
        </div>
      </div>

      {errorMsg && (
        <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">
          {errorMsg}
        </div>
      )}
      {successMsg && (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-700">
          {successMsg}
        </div>
      )}

      <div className="flex flex-col gap-3 rounded-2xl border border-slate-200 bg-white p-3.5 shadow-sm sm:flex-row sm:flex-wrap sm:items-center sm:justify-between sm:p-4">
        <div className="bmx-tabs-strip">
          <button
            type="button"
            onClick={() => setTab('tasks')}
            className={`inline-flex shrink-0 items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold ${
              tab === 'tasks' ? 'bg-slate-900 text-white' : 'bg-slate-100 text-slate-700'
            }`}
          >
            <ClipboardList className="h-3.5 w-3.5" />
            Tasks & Checklists
          </button>
          <button
            type="button"
            onClick={() => setTab('shoots')}
            className={`inline-flex shrink-0 items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold ${
              tab === 'shoots' ? 'bg-slate-900 text-white' : 'bg-slate-100 text-slate-700'
            }`}
          >
            <CalendarDays className="h-3.5 w-3.5" />
            Shoot Calendar
          </button>
          {isAdmin && (
            <button
              type="button"
              onClick={() => setTab('templates')}
              className={`inline-flex shrink-0 items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold ${
                tab === 'templates' ? 'bg-slate-900 text-white' : 'bg-slate-100 text-slate-700'
              }`}
            >
              <Layers className="h-3.5 w-3.5" />
              Task Templates
            </button>
          )}
          {isAdmin && (
            <button
              type="button"
              onClick={() => setTab('workload')}
              className={`inline-flex shrink-0 items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold ${
                tab === 'workload' ? 'bg-slate-900 text-white' : 'bg-slate-100 text-slate-700'
              }`}
            >
              <Users className="h-3.5 w-3.5" />
              Team Workload
            </button>
          )}
        </div>

        {(tab === 'tasks' || tab === 'shoots') && (
          <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto">
            <select
              value={filterClientId}
              onChange={(e) => setFilterClientId(e.target.value)}
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs outline-none sm:w-auto"
            >
              <option value="">All Clients</option>
              {clients.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.businessName}
                </option>
              ))}
            </select>
            {tab === 'tasks' && (
              <label className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-700">
                <input
                  type="checkbox"
                  checked={overdueOnly}
                  onChange={(e) => setOverdueOnly(e.target.checked)}
                  className="rounded border-slate-300"
                />
                Overdue Only
              </label>
            )}
          </div>
        )}
      </div>

      {tab === 'tasks' && (
        <div className="space-y-4">
          {isAdmin && (
            <div className="flex justify-end">
              <button
                type="button"
                onClick={() => setShowNewTask((v) => !v)}
                className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white hover:bg-slate-800"
              >
                <Plus className="h-4 w-4" />
                New Task
              </button>
            </div>
          )}

          {isAdmin && showNewTask && (
            <form
              onSubmit={handleCreateTask}
              className="grid gap-3 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:grid-cols-3"
            >
              <div className="sm:col-span-3 flex items-center justify-between">
                <h2 className="font-semibold text-slate-900">Create Task & Checklist</h2>
                <button type="button" onClick={() => setShowNewTask(false)}>
                  <X className="h-4 w-4 text-slate-400" />
                </button>
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">Project</label>
                <select
                  required
                  value={taskProjectId}
                  onChange={(e) => setTaskProjectId(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                >
                  <option value="">Select project...</option>
                  {projects.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.clientName} — {p.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">Task Title</label>
                <input
                  required
                  value={taskTitle}
                  onChange={(e) => setTaskTitle(e.target.value)}
                  placeholder="e.g. Edit 2 Hook Variations"
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">Priority</label>
                <select
                  value={taskPriority}
                  onChange={(e) => setTaskPriority(e.target.value as TaskPriority)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                >
                  {TASK_PRIORITIES.map((p) => (
                    <option key={p} value={p}>
                      {p.toUpperCase()}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">Due Date</label>
                <input
                  type="date"
                  required
                  value={taskDueDate}
                  onChange={(e) => setTaskDueDate(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">Assign Staff</label>
                <select
                  value={taskAssigneeId}
                  onChange={(e) => setTaskAssigneeId(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                >
                  <option value="">Unassigned</option>
                  {staffOptions.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name} ({s.role})
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">
                  Checklist (one item per line)
                </label>
                <textarea
                  rows={2}
                  value={taskChecklistRaw}
                  onChange={(e) => setTaskChecklistRaw(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-xs"
                />
              </div>
              <div className="sm:col-span-3 flex justify-end">
                <button
                  type="submit"
                  disabled={busyKey === 'create-task' || !taskProjectId}
                  className="rounded-xl bg-slate-900 px-4 py-2 text-xs font-semibold text-white disabled:opacity-50"
                >
                  Save Task
                </button>
              </div>
            </form>
          )}

          {visibleTasks.length === 0 ? (
            <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500 shadow-sm">
              No tasks found for this filter.
            </div>
          ) : (
            <div className="space-y-3">
              {visibleTasks.map((task) => (
                <div
                  key={task.id}
                  className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm"
                >
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <div className="flex flex-wrap items-center gap-2 text-[11px]">
                        <span className="font-medium text-slate-500">
                          {task.clientName} • {task.projectName}
                        </span>
                        <span
                          className={`rounded-full px-2 py-0.5 font-semibold uppercase ${TASK_PRIORITY_STYLE[task.priority]}`}
                        >
                          {task.priority}
                        </span>
                        {task.isOverdue && (
                          <span className="inline-flex items-center gap-1 rounded-full bg-rose-100 px-2 py-0.5 font-semibold text-rose-800">
                            <AlertTriangle className="h-3 w-3" />
                            Overdue
                          </span>
                        )}
                      </div>
                      <h3 className="mt-1 font-semibold text-slate-900">{task.title}</h3>
                      <p className="mt-0.5 text-xs text-slate-500">
                        Due {task.dueDate} • Assignee: {task.assignedUserName ?? 'Unassigned'}
                      </p>
                    </div>

                    <select
                      aria-label={`Status for ${task.title}`}
                      disabled={busyKey === task.id}
                      value={task.status}
                      onChange={(e) =>
                        void handleTaskPatch(task, { status: e.target.value as TaskStatus })
                      }
                      className={`rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-semibold ${TASK_STATUS_STYLE[task.status]}`}
                    >
                      {TASK_STATUSES.map((st) => (
                        <option key={st} value={st}>
                          {st.replace('_', ' ')}
                        </option>
                      ))}
                    </select>
                  </div>

                  {task.checklistJson.length > 0 && (
                    <div className="mt-3 space-y-1.5 border-t border-slate-100 pt-3">
                      {task.checklistJson.map((item) => (
                        <label
                          key={item.id}
                          className="flex items-center gap-2 text-xs text-slate-700"
                        >
                          <input
                            type="checkbox"
                            checked={item.done}
                            disabled={busyKey === task.id}
                            onChange={(e) => {
                              const nextChecklist = task.checklistJson.map((c) =>
                                c.id === item.id ? { ...c, done: e.target.checked } : c,
                              );
                              void handleTaskPatch(task, { checklist: nextChecklist });
                            }}
                            className="rounded border-slate-300"
                          />
                          <span className={item.done ? 'line-through text-slate-400' : ''}>
                            {item.label}
                          </span>
                        </label>
                      ))}
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {tab === 'shoots' && (
        <div className="space-y-4">
          {isAdmin && (
            <div className="flex justify-end">
              <button
                type="button"
                onClick={() => setShowNewShoot((v) => !v)}
                className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white hover:bg-slate-800"
              >
                <Plus className="h-4 w-4" />
                Schedule Shoot
              </button>
            </div>
          )}

          {isAdmin && showNewShoot && (
            <form
              onSubmit={handleCreateShoot}
              className="grid gap-3 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:grid-cols-3"
            >
              <div className="sm:col-span-3 flex items-center justify-between">
                <h2 className="font-semibold text-slate-900">Schedule Client Shoot</h2>
                <button type="button" onClick={() => setShowNewShoot(false)}>
                  <X className="h-4 w-4 text-slate-400" />
                </button>
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">Client</label>
                <select
                  required
                  value={shootClientId}
                  onChange={(e) => {
                    setShootClientId(e.target.value);
                    setShootProjectId('');
                  }}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                >
                  {clients.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.businessName}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">Shoot Title</label>
                <input
                  required
                  value={shootTitle}
                  onChange={(e) => setShootTitle(e.target.value)}
                  placeholder="e.g. Monthly Gym Shoot Day"
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">Location</label>
                <input
                  required
                  value={shootLocation}
                  onChange={(e) => setShootLocation(e.target.value)}
                  placeholder="Studio / Client Location"
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">
                  Shoot Date (IST)
                </label>
                <input
                  type="date"
                  required
                  value={shootDate}
                  onChange={(e) => setShootDate(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">
                  Call Time (IST 24h)
                </label>
                <input
                  type="time"
                  required
                  value={shootTime}
                  onChange={(e) => setShootTime(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">
                  Lead Crew Member
                </label>
                <select
                  value={shootCrewIds[0] ?? ''}
                  onChange={(e) => setShootCrewIds(e.target.value ? [e.target.value] : [])}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                >
                  <option value="">Select crew...</option>
                  {staffOptions.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name} ({s.role})
                    </option>
                  ))}
                </select>
              </div>
              <div className="sm:col-span-3">
                <label className="mb-1 block text-xs font-medium text-slate-700">
                  Shot List (one shot per line)
                </label>
                <textarea
                  rows={2}
                  value={shootShotsRaw}
                  onChange={(e) => setShootShotsRaw(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-xs"
                />
              </div>
              <div className="sm:col-span-3 flex justify-end">
                <button
                  type="submit"
                  disabled={busyKey === 'create-shoot' || clients.length === 0}
                  className="rounded-xl bg-slate-900 px-4 py-2 text-xs font-semibold text-white disabled:opacity-50"
                >
                  Save Shoot
                </button>
              </div>
            </form>
          )}

          {visibleShoots.length === 0 ? (
            <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500 shadow-sm">
              No shoots scheduled.
            </div>
          ) : (
            <div className="space-y-3">
              {visibleShoots.map((shoot) => (
                <div
                  key={shoot.id}
                  className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm"
                >
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <div className="flex flex-wrap items-center gap-2 text-[11px]">
                        <span className="font-medium text-slate-500">{shoot.clientName}</span>
                        {shoot.clientConfirmed ? (
                          <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 font-semibold text-emerald-700">
                            <CheckCircle2 className="h-3 w-3" />
                            Client Confirmed
                          </span>
                        ) : (
                          <span className="rounded-full bg-amber-50 px-2 py-0.5 font-medium text-amber-800">
                            Awaiting Client Confirmation
                          </span>
                        )}
                      </div>
                      <h3 className="mt-1 font-semibold text-slate-900">{shoot.title}</h3>
                      <p className="mt-0.5 text-xs text-slate-600">
                        {shoot.shootDate} at {shoot.shootTime} IST • {shoot.location}
                        {shoot.crewNames.length > 0 ? ` • Crew: ${shoot.crewNames.join(', ')}` : ''}
                      </p>
                    </div>

                    <select
                      aria-label={`Shoot status for ${shoot.title}`}
                      disabled={busyKey === shoot.id}
                      value={shoot.status}
                      onChange={(e) =>
                        void handleShootPatch(shoot, { status: e.target.value as ShootStatus })
                      }
                      className={`rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-semibold ${SHOOT_STATUS_STYLE[shoot.status]}`}
                    >
                      {(isAdmin
                        ? SHOOT_STATUSES
                        : (['scheduled', 'confirmed', 'completed'] as const)
                      ).map((st) => (
                        <option key={st} value={st}>
                          {st}
                        </option>
                      ))}
                    </select>
                  </div>

                  {shoot.shotListJson.length > 0 && (
                    <div className="mt-3 space-y-1.5 border-t border-slate-100 pt-3">
                      {shoot.shotListJson.map((shot) => (
                        <label
                          key={shot.id}
                          className="flex items-center gap-2 text-xs text-slate-700"
                        >
                          <input
                            type="checkbox"
                            checked={shot.done}
                            disabled={busyKey === shoot.id}
                            onChange={(e) => {
                              const nextShots = shoot.shotListJson.map((s) =>
                                s.id === shot.id ? { ...s, done: e.target.checked } : s,
                              );
                              void handleShootPatch(shoot, { shotList: nextShots });
                            }}
                            className="rounded border-slate-300"
                          />
                          <span className={shot.done ? 'line-through text-slate-400' : ''}>
                            {shot.shot}
                          </span>
                        </label>
                      ))}
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {isAdmin && tab === 'templates' && (
        <div className="space-y-6">
          <form
            onSubmit={handleApplyTemplate}
            className="grid gap-3 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:grid-cols-4"
          >
            <div className="sm:col-span-4">
              <h2 className="font-semibold text-slate-900">Apply Task Template to Project</h2>
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">Template</label>
              <select
                required
                value={applyTplId}
                onChange={(e) => setApplyTplId(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              >
                <option value="">Select template...</option>
                {templatesList.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">Target Project</label>
              <select
                required
                value={applyProjectId}
                onChange={(e) => setApplyProjectId(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              >
                <option value="">Select project...</option>
                {projects.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.clientName} — {p.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">Start Date</label>
              <input
                type="date"
                required
                value={applyStartDate}
                onChange={(e) => setApplyStartDate(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">Assignee</label>
              <select
                value={applyAssigneeId}
                onChange={(e) => setApplyAssigneeId(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              >
                <option value="">Unassigned</option>
                {staffOptions.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
            </div>
            <div className="sm:col-span-4 flex justify-end">
              <button
                type="submit"
                disabled={busyKey === 'apply-tpl' || !applyTplId || !applyProjectId}
                className="rounded-xl bg-slate-900 px-4 py-2 text-xs font-semibold text-white disabled:opacity-50"
              >
                Apply Template
              </button>
            </div>
          </form>

          {isOwner && (
            <form
              onSubmit={handleCreateTemplate}
              className="grid gap-3 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:grid-cols-2"
            >
              <div className="sm:col-span-2">
                <h2 className="font-semibold text-slate-900">Create Reusable Template (Owner)</h2>
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">
                  Template Name
                </label>
                <input
                  required
                  value={tplName}
                  onChange={(e) => setTplName(e.target.value)}
                  placeholder="e.g. Monthly Reels Production"
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">
                  Default Task Title
                </label>
                <input
                  required
                  value={tplTaskTitle}
                  onChange={(e) => setTplTaskTitle(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">Description</label>
                <input
                  value={tplDesc}
                  onChange={(e) => setTplDesc(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">
                  Checklist Steps (one per line)
                </label>
                <textarea
                  rows={2}
                  value={tplChecklistRaw}
                  onChange={(e) => setTplChecklistRaw(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-xs"
                />
              </div>
              <div className="sm:col-span-2 flex justify-end">
                <button
                  type="submit"
                  disabled={busyKey === 'create-tpl'}
                  className="rounded-xl bg-sky-600 px-4 py-2 text-xs font-semibold text-white hover:bg-sky-700 disabled:opacity-50"
                >
                  Save Template
                </button>
              </div>
            </form>
          )}
        </div>
      )}

      {isAdmin && tab === 'workload' && (
        <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 uppercase text-slate-500">
                <tr>
                  <th className="px-4 py-3">Team Member</th>
                  <th className="px-4 py-3">Role</th>
                  <th className="px-4 py-3">Open Tasks</th>
                  <th className="px-4 py-3">Due Today</th>
                  <th className="px-4 py-3">Overdue</th>
                  <th className="px-4 py-3">Upcoming Shoots</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {workloadList.map((row) => (
                  <tr key={row.userId} className="hover:bg-slate-50">
                    <td className="px-4 py-3 font-semibold text-slate-900">{row.name}</td>
                    <td className="px-4 py-3 text-slate-600">{row.role}</td>
                    <td className="px-4 py-3 font-semibold text-slate-800">{row.openTasksCount}</td>
                    <td className="px-4 py-3 text-amber-700">{row.dueTodayCount}</td>
                    <td className="px-4 py-3 font-semibold text-rose-700">
                      {row.overdueTasksCount}
                    </td>
                    <td className="px-4 py-3 text-sky-700">{row.upcomingShootsCount}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
