import { redirect } from 'next/navigation';
import { FileVaultManager } from '@/components/work/FileVaultManager';
import { serializeClientFile, serializeProject } from '@/components/work/work-labels';
import { getDb } from '@/db';
import { listClients } from '@/modules/clients-packages/service';
import { requirePortalAuth } from '@/modules/identity-access/auth-server';
import { listFiles, listProjects } from '@/modules/work-storage/service';

export const dynamic = 'force-dynamic';

export default async function ClientFilesPage() {
  const ctx = await requirePortalAuth();
  if (ctx.role === 'client') {
    redirect('/my-work');
  }

  const db = getDb();
  const [clientsRes, projects, files] = await Promise.all([
    listClients(db, ctx, { pageSize: 100 }),
    listProjects(db, ctx),
    listFiles(db, ctx),
  ]);

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">Client Files & Backblaze Vault</h1>
        <p className="mt-1 text-sm text-slate-600">
          Organized folders across Brand Assets, Reels, Creatives, Reports, Invoices, and Agreements.
        </p>
      </div>

      <FileVaultManager
        initialFiles={files.map(serializeClientFile)}
        clients={clientsRes.items.map((c) => ({ id: c.id, businessName: c.businessName }))}
        projects={projects.map(serializeProject)}
        currentUserRole={ctx.role}
      />
    </div>
  );
}
