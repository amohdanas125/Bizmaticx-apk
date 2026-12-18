import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createTestDb, type TestDbHandle } from '../../helpers/pglite-db';
import { auditLogs } from '@/db/schema';
import { LocalStorageProvider } from '@/lib/storage';
import { assignClientUser, createClient } from '@/modules/clients-packages/service';
import {
  authenticateSessionToken,
  changePassword,
  createUserByAdmin,
  loginWithCredentials,
  seedOwnerAccount,
} from '@/modules/identity-access/service';
import {
  addWorkComment,
  clientApproveWorkItem,
  completeFileUpload,
  createProject,
  createWorkItem,
  getClientWorkPortalView,
  getWorkSummary,
  listFiles,
  listProjects,
  listWorkItems,
  presignFileUpload,
  resolveFileDownload,
  updateWorkItem,
  uploadLocalAssetWithToken,
} from '@/modules/work-storage/service';

describe('work-storage/service (PGlite PostgreSQL)', () => {
  let handle: TestDbHandle;
  const tempDirs: string[] = [];

  beforeEach(async () => {
    handle = await createTestDb();
  });

  afterEach(async () => {
    await handle.close();
    for (const dir of tempDirs.splice(0)) {
      await fs.rm(dir, { recursive: true, force: true });
    }
  });

  async function makeTempStorage() {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'bmx-work-storage-'));
    tempDirs.push(dir);
    return new LocalStorageProvider(dir);
  }

  async function setupActors() {
    await seedOwnerAccount(handle.db, {
      name: 'Owner User',
      email: 'owner@bizmaticx.com',
      password: 'OwnerPassword!2026',
    });
    const ownerLogin = await loginWithCredentials(handle.db, {
      identifier: 'owner@bizmaticx.com',
      password: 'OwnerPassword!2026',
    });
    const ownerCtx = (await authenticateSessionToken(handle.db, ownerLogin.rawToken))!;

    await createUserByAdmin(handle.db, ownerCtx, {
      name: 'Manager Alpha',
      username: 'mgr_alpha',
      role: 'admin_manager',
      temporaryPassword: 'TempManager!2026',
    });
    const mgrLogin = await loginWithCredentials(handle.db, {
      identifier: 'mgr_alpha',
      password: 'TempManager!2026',
    });
    await changePassword(
      handle.db,
      (await authenticateSessionToken(handle.db, mgrLogin.rawToken))!,
      { currentPassword: 'TempManager!2026', newPassword: 'ManagerReady!2026' },
    );
    const mgrCtx = (await authenticateSessionToken(handle.db, mgrLogin.rawToken))!;

    await createUserByAdmin(handle.db, ownerCtx, {
      name: 'Editor Staff',
      username: 'emp_editor',
      role: 'employee',
      temporaryPassword: 'TempEmp!2026',
    });
    const empLogin = await loginWithCredentials(handle.db, {
      identifier: 'emp_editor',
      password: 'TempEmp!2026',
    });
    await changePassword(
      handle.db,
      (await authenticateSessionToken(handle.db, empLogin.rawToken))!,
      { currentPassword: 'TempEmp!2026', newPassword: 'EmpReady!2026' },
    );
    const empCtx = (await authenticateSessionToken(handle.db, empLogin.rawToken))!;

    const clientA = await createClient(handle.db, ownerCtx, {
      businessName: 'Alpha Fitness',
      contactName: 'Rahul',
      phone: '9800003001',
      status: 'active',
    });
    const clientB = await createClient(handle.db, ownerCtx, {
      businessName: 'Beta Salon',
      contactName: 'Neha',
      phone: '9800003002',
      status: 'active',
    });

    await assignClientUser(handle.db, ownerCtx, clientA.id, mgrCtx.userId);
    await assignClientUser(handle.db, ownerCtx, clientA.id, empCtx.userId);

    await createUserByAdmin(handle.db, ownerCtx, {
      name: 'Rahul Client',
      username: 'client_alpha',
      role: 'client',
      clientId: clientA.id,
      temporaryPassword: 'TempClientA!2026',
    });
    const clientALogin = await loginWithCredentials(handle.db, {
      identifier: 'client_alpha',
      password: 'TempClientA!2026',
    });
    await changePassword(
      handle.db,
      (await authenticateSessionToken(handle.db, clientALogin.rawToken))!,
      { currentPassword: 'TempClientA!2026', newPassword: 'ClientAReady!2026' },
    );
    const clientACtx = (await authenticateSessionToken(handle.db, clientALogin.rawToken))!;

    await createUserByAdmin(handle.db, ownerCtx, {
      name: 'Neha Client',
      username: 'client_beta',
      role: 'client',
      clientId: clientB.id,
      temporaryPassword: 'TempClientB!2026',
    });
    const clientBLogin = await loginWithCredentials(handle.db, {
      identifier: 'client_beta',
      password: 'TempClientB!2026',
    });
    await changePassword(
      handle.db,
      (await authenticateSessionToken(handle.db, clientBLogin.rawToken))!,
      { currentPassword: 'TempClientB!2026', newPassword: 'ClientBReady!2026' },
    );
    const clientBCtx = (await authenticateSessionToken(handle.db, clientBLogin.rawToken))!;

    return { ownerCtx, mgrCtx, empCtx, clientA, clientB, clientACtx, clientBCtx };
  }

  it('enforces client tenant isolation, employee scoping, and client draft/revision/approval workflow', async () => {
    const { ownerCtx, mgrCtx, empCtx, clientA, clientB, clientACtx, clientBCtx } =
      await setupActors();

    const projectA = await createProject(handle.db, mgrCtx, {
      clientId: clientA.id,
      name: 'December Reels Campaign',
      description: 'Gym winter launch reels',
      startDate: '2026-12-01',
      dueDate: '2026-12-31',
      status: 'active',
    });

    const projectB = await createProject(handle.db, ownerCtx, {
      clientId: clientB.id,
      name: 'Salon Launch Campaign',
      startDate: '2026-12-01',
      status: 'active',
    });

    // Employee sees assigned Client A project, cannot create projects or see unassigned Client B
    const empProjects = await listProjects(handle.db, empCtx);
    expect(empProjects.map((p) => p.id)).toEqual([projectA.id]);
    await expect(listProjects(handle.db, empCtx, { clientId: clientB.id })).rejects.toMatchObject({
      status: 403,
    });
    await expect(
      createProject(handle.db, empCtx, {
        clientId: clientA.id,
        name: 'Unauthorized Staff Project',
        startDate: '2026-12-05',
      }),
    ).rejects.toMatchObject({ status: 403 });

    const reelItem = await createWorkItem(handle.db, mgrCtx, {
      projectId: projectA.id,
      title: 'Reel #1 — Transformation Hook',
      platform: 'Instagram Reels',
      contentType: 'reel',
      stage: 'brief_received',
      plannedShootDate: '2026-12-10',
      draftReviewDate: '2026-12-13',
      dueDate: '2026-12-15',
      assignedUserId: empCtx.userId,
      externalPreviewUrl: 'https://drive.google.com/file/d/preview-demo',
    });

    // Assigned employee updates stage up to review, blocked from published
    const afterEdit = await updateWorkItem(handle.db, empCtx, reelItem.id, {
      stage: 'review',
    });
    expect(afterEdit.stage).toBe('review');
    await expect(
      updateWorkItem(handle.db, empCtx, reelItem.id, { stage: 'published' }),
    ).rejects.toMatchObject({ status: 403 });

    // Client A sees in-progress / review stages and submits 4 revisions with no cap
    const portalBefore = await getClientWorkPortalView(handle.db, clientACtx);
    expect(portalBefore.workItems.map((i) => i.id)).toEqual([reelItem.id]);
    expect(portalBefore.workItems[0].stage).toBe('review');

    for (let i = 1; i <= 4; i++) {
      const res = await addWorkComment(handle.db, clientACtx, reelItem.id, {
        commentType: 'revision_request',
        body: `Revision note #${i}`,
      });
      expect(res.workItem.revisionCount).toBe(i);
      expect(res.workItem.stage).toBe('changes');
    }

    // Cross-tenant isolation: Client B gets 403 on Client A work items & comments
    await expect(listWorkItems(handle.db, clientBCtx, { clientId: clientA.id })).rejects.toMatchObject(
      { status: 403 },
    );
    await expect(
      addWorkComment(handle.db, clientBCtx, reelItem.id, {
        commentType: 'note',
        body: 'Cross tenant intrusion',
      }),
    ).rejects.toMatchObject({ status: 403 });
    await expect(
      clientApproveWorkItem(handle.db, clientBCtx, reelItem.id, 'Cross tenant approval'),
    ).rejects.toMatchObject({ status: 403 });

    // Client A approves work item -> records approver, timestamp, comment & audit log
    const approved = await clientApproveWorkItem(
      handle.db,
      clientACtx,
      reelItem.id,
      'Looks sharp, approved for posting!',
    );
    expect(approved.stage).toBe('approved');
    expect(approved.approvedByUserId).toBe(clientACtx.userId);
    expect(approved.approvedAt).toBeInstanceOf(Date);
    expect(approved.revisionCount).toBe(4);

    // Owner publishes after approval
    const published = await updateWorkItem(handle.db, ownerCtx, reelItem.id, {
      stage: 'published',
      publishDate: '2026-12-16',
    });
    expect(published.stage).toBe('published');

    const summary = await getWorkSummary(handle.db, ownerCtx);
    expect(summary.activeProjectsCount).toBe(2);
    expect(summary.deliveredThisMonthCount).toBe(1);
    expect(projectB.status).toBe('active');

    const logs = await handle.db.select().from(auditLogs);
    expect(logs.some((l) => l.action === 'work_item.client_approved')).toBe(true);
    expect(logs.some((l) => l.action === 'work_item.revision_requested')).toBe(true);
  });

  it('enforces admin-only file uploads, internal_only hiding, and tenant-safe download resolution', async () => {
    const storage = await makeTempStorage();
    const { ownerCtx, mgrCtx, empCtx, clientA, clientB, clientACtx, clientBCtx } =
      await setupActors();

    const projectA = await createProject(handle.db, ownerCtx, {
      clientId: clientA.id,
      name: 'Brand Assets & Reels',
      startDate: '2026-12-01',
    });

    const pngBytes = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x01]);

    // Employee & Client are blocked from uploading files in Phase 1
    await expect(
      presignFileUpload(handle.db, empCtx, storage, {
        clientId: clientA.id,
        projectId: projectA.id,
        folder: 'reels',
        filename: 'edit1.png',
        mimeType: 'image/png',
        sizeBytes: pngBytes.length,
        visibility: 'client_visible',
      }),
    ).rejects.toMatchObject({ status: 403 });

    await expect(
      presignFileUpload(handle.db, clientACtx, storage, {
        clientId: clientA.id,
        folder: 'brand_assets',
        filename: 'logo.png',
        mimeType: 'image/png',
        sizeBytes: pngBytes.length,
        visibility: 'client_visible',
      }),
    ).rejects.toMatchObject({ status: 403 });

    // Assigned Manager uploads 1 client_visible file and 1 internal_only file
    const visibleTicket = await presignFileUpload(handle.db, mgrCtx, storage, {
      clientId: clientA.id,
      projectId: projectA.id,
      folder: 'brand_assets',
      filename: 'alpha-logo.png',
      mimeType: 'image/png',
      sizeBytes: pngBytes.length,
      visibility: 'client_visible',
    });
    expect(visibleTicket.uploadMode).toBe('local');

    // Completing before actual bytes exist in storage is rejected
    await expect(
      completeFileUpload(handle.db, mgrCtx, storage, visibleTicket.uploadToken),
    ).rejects.toMatchObject({ status: 422 });

    await uploadLocalAssetWithToken(
      handle.db,
      mgrCtx,
      storage,
      visibleTicket.uploadToken,
      pngBytes,
      'image/png',
    );
    const visibleFile = await completeFileUpload(
      handle.db,
      mgrCtx,
      storage,
      visibleTicket.uploadToken,
    );
    expect(visibleFile.folder).toBe('brand_assets');

    // Replay of completed upload token fails with 409 CONFLICT
    await expect(
      completeFileUpload(handle.db, mgrCtx, storage, visibleTicket.uploadToken),
    ).rejects.toMatchObject({ status: 409 });

    const internalTicket = await presignFileUpload(handle.db, ownerCtx, storage, {
      clientId: clientA.id,
      projectId: projectA.id,
      folder: 'reels',
      filename: 'internal-shoot-notes.png',
      mimeType: 'image/png',
      sizeBytes: pngBytes.length,
      visibility: 'internal_only',
    });
    await uploadLocalAssetWithToken(
      handle.db,
      ownerCtx,
      storage,
      internalTicket.uploadToken,
      pngBytes,
      'image/png',
    );
    const internalFile = await completeFileUpload(
      handle.db,
      ownerCtx,
      storage,
      internalTicket.uploadToken,
    );

    // Client A sees only client_visible files; internal_only download throws 403
    const clientAList = await listFiles(handle.db, clientACtx);
    expect(clientAList.map((f) => f.id)).toEqual([visibleFile.id]);
    await expect(resolveFileDownload(handle.db, clientACtx, internalFile.id)).rejects.toMatchObject(
      { status: 403 },
    );
    const resolvedForClient = await resolveFileDownload(handle.db, clientACtx, visibleFile.id);
    expect(resolvedForClient.id).toBe(visibleFile.id);

    // Assigned Employee can view & download assigned client deliverables
    const empFiles = await listFiles(handle.db, empCtx, { clientId: clientA.id });
    expect(empFiles.length).toBe(2);
    await expect(resolveFileDownload(handle.db, empCtx, visibleFile.id)).resolves.toMatchObject({
      id: visibleFile.id,
    });

    // Cross-tenant isolation: Client B gets 403 on Client A files; Manager unassigned to Client B gets 403
    await expect(resolveFileDownload(handle.db, clientBCtx, visibleFile.id)).rejects.toMatchObject(
      { status: 403 },
    );
    await expect(
      presignFileUpload(handle.db, mgrCtx, storage, {
        clientId: clientB.id,
        folder: 'brand_assets',
        filename: 'beta.png',
        mimeType: 'image/png',
        sizeBytes: pngBytes.length,
        visibility: 'client_visible',
      }),
    ).rejects.toMatchObject({ status: 403 });
  });
});
