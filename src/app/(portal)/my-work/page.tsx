import { redirect } from 'next/navigation';
import { MyWorkView } from '@/components/client/MyWorkView';
import { serializeShoot } from '@/components/operations/operations-labels';
import {
  serializeClientFile,
  serializeProject,
  serializeWorkComment,
  serializeWorkItem,
} from '@/components/work/work-labels';
import { getDb } from '@/db';
import { requirePortalAuth } from '@/modules/identity-access/auth-server';
import { listShoots } from '@/modules/operations-shoots/service';
import { getClientWorkPortalView } from '@/modules/work-storage/service';

export const dynamic = 'force-dynamic';

export default async function MyWorkPage() {
  const ctx = await requirePortalAuth();
  if (ctx.role !== 'client') {
    redirect('/work');
  }

  const db = getDb();
  const [view, shoots] = await Promise.all([
    getClientWorkPortalView(db, ctx),
    listShoots(db, ctx),
  ]);

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">Work Progress & Brand Files</h1>
        <p className="mt-1 text-sm text-slate-600">
          Track live stages from brief to final delivery, review drafts, request changes, or approve.
        </p>
      </div>

      <MyWorkView
        businessName={view.client.businessName}
        initialProjects={view.projects.map(serializeProject)}
        initialWorkItems={view.workItems.map(serializeWorkItem)}
        initialComments={view.comments.map(serializeWorkComment)}
        initialFiles={view.files.map(serializeClientFile)}
        initialShoots={shoots.map(serializeShoot)}
      />
    </div>
  );
}
