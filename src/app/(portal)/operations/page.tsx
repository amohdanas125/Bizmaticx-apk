import { redirect } from 'next/navigation';
import { OperationsManager } from '@/components/operations/OperationsManager';
import {
  serializeShoot,
  serializeTask,
  serializeTemplate,
} from '@/components/operations/operations-labels';
import { serializeProject } from '@/components/work/work-labels';
import { getDb } from '@/db';
import { listClients } from '@/modules/clients-packages/service';
import { requirePortalAuth } from '@/modules/identity-access/auth-server';
import {
  getOperationsSummary,
  getTeamWorkload,
  listShoots,
  listTaskTemplates,
  listTasks,
} from '@/modules/operations-shoots/service';
import { listAssignableStaff, listProjects } from '@/modules/work-storage/service';

export const dynamic = 'force-dynamic';

export default async function OperationsPage() {
  const ctx = await requirePortalAuth();
  if (ctx.role === 'client') {
    redirect('/my-work');
  }

  const db = getDb();
  const isAdmin = ctx.role === 'super_admin' || ctx.role === 'admin_manager';

  const [clientsRes, projects, tasks, shoots, templates, workload, summary, staff] =
    await Promise.all([
      listClients(db, ctx, { pageSize: 100 }),
      listProjects(db, ctx),
      listTasks(db, ctx),
      listShoots(db, ctx),
      isAdmin ? listTaskTemplates(db, ctx) : Promise.resolve([]),
      isAdmin ? getTeamWorkload(db, ctx) : Promise.resolve([]),
      getOperationsSummary(db, ctx),
      isAdmin ? listAssignableStaff(db, ctx) : Promise.resolve([]),
    ]);

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">Tasks, Shoots & Workload</h1>
        <p className="mt-1 text-sm text-slate-600">
          Daily task checklists, overdue alerts, reusable templates, shoot calendar, and crew capacity.
        </p>
      </div>

      <OperationsManager
        initialTasks={tasks.map(serializeTask)}
        initialShoots={shoots.map(serializeShoot)}
        initialTemplates={templates.map(serializeTemplate)}
        initialWorkload={workload}
        initialSummary={summary}
        clients={clientsRes.items.map((c) => ({ id: c.id, businessName: c.businessName }))}
        projects={projects.map(serializeProject)}
        staffOptions={staff}
        currentUserRole={ctx.role}
      />
    </div>
  );
}
