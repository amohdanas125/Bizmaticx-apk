import { redirect } from 'next/navigation';
import {
  WorkStudioManager,
} from '@/components/work/WorkStudioManager';
import {
  serializeClientFile,
  serializeProject,
  serializeWorkItem,
} from '@/components/work/work-labels';
import { getDb } from '@/db';
import { listClients } from '@/modules/clients-packages/service';
import { requirePortalAuth } from '@/modules/identity-access/auth-server';
import {
  listAssignableStaff,
  listFiles,
  listProjects,
  listWorkItems,
} from '@/modules/work-storage/service';

export const dynamic = 'force-dynamic';

export default async function WorkStudioPage() {
  const ctx = await requirePortalAuth();
  if (ctx.role === 'client') {
    redirect('/my-work');
  }

  const db = getDb();
  const isAdmin = ctx.role === 'super_admin' || ctx.role === 'admin_manager';

  const [clientsRes, projects, workItems, files, staff] = await Promise.all([
    listClients(db, ctx, { pageSize: 100 }),
    listProjects(db, ctx),
    listWorkItems(db, ctx),
    listFiles(db, ctx),
    isAdmin ? listAssignableStaff(db, ctx) : Promise.resolve([]),
  ]);

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">Work Studio & Deliverables</h1>
        <p className="mt-1 text-sm text-slate-600">
          Track client reels, shoots, posters, and drafts from Brief Received to Published.
        </p>
      </div>

      <WorkStudioManager
        initialProjects={projects.map(serializeProject)}
        initialWorkItems={workItems.map(serializeWorkItem)}
        initialFiles={files.map(serializeClientFile)}
        clients={clientsRes.items.map((c) => ({ id: c.id, businessName: c.businessName }))}
        staffOptions={staff}
        currentUserRole={ctx.role}
      />
    </div>
  );
}
