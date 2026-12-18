import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createTestDb, type TestDbHandle } from '../../helpers/pglite-db';
import { auditLogs } from '@/db/schema';
import { assignClientUser, createClient } from '@/modules/clients-packages/service';
import {
  authenticateSessionToken,
  changePassword,
  createUserByAdmin,
  loginWithCredentials,
  seedOwnerAccount,
} from '@/modules/identity-access/service';
import { createProject } from '@/modules/work-storage/service';
import {
  applyTaskTemplate,
  clientConfirmShoot,
  createShoot,
  createTask,
  createTaskTemplate,
  getOperationsSummary,
  getTeamWorkload,
  listShoots,
  listTasks,
  updateShoot,
  updateTask,
} from '@/modules/operations-shoots/service';

describe('operations-shoots/service (PGlite PostgreSQL)', () => {
  let handle: TestDbHandle;

  beforeEach(async () => {
    handle = await createTestDb();
  });

  afterEach(async () => {
    await handle.close();
  });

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

    const mkReadyUser = async (
      username: string,
      role: 'admin_manager' | 'employee' | 'client',
      clientId: string | null = null,
    ) => {
      await createUserByAdmin(handle.db, ownerCtx, {
        name: username,
        username,
        role,
        clientId,
        temporaryPassword: 'TempUserPass!2026',
      });
      const login = await loginWithCredentials(handle.db, {
        identifier: username,
        password: 'TempUserPass!2026',
      });
      await changePassword(handle.db, (await authenticateSessionToken(handle.db, login.rawToken))!, {
        currentPassword: 'TempUserPass!2026',
        newPassword: 'ReadyUserPass!2026',
      });
      return (await authenticateSessionToken(handle.db, login.rawToken))!;
    };

    const clientA = await createClient(handle.db, ownerCtx, {
      businessName: 'Alpha Ops Studio',
      contactName: 'Rohan',
      phone: '9800006001',
      status: 'active',
    });
    const clientB = await createClient(handle.db, ownerCtx, {
      businessName: 'Beta Ops Brand',
      contactName: 'Kiran',
      phone: '9800006002',
      status: 'active',
    });

    const mgrCtx = await mkReadyUser('ops_mgr', 'admin_manager');
    const empCtx = await mkReadyUser('ops_emp', 'employee');
    const clientACtx = await mkReadyUser('ops_client_a', 'client', clientA.id);
    const clientBCtx = await mkReadyUser('ops_client_b', 'client', clientB.id);

    await assignClientUser(handle.db, ownerCtx, clientA.id, mgrCtx.userId);
    await assignClientUser(handle.db, ownerCtx, clientA.id, empCtx.userId);

    return { ownerCtx, mgrCtx, empCtx, clientA, clientB, clientACtx, clientBCtx };
  }

  it('enforces template ownership, employee task/checklist scoping, overdue computation & workload view', async () => {
    const { ownerCtx, mgrCtx, empCtx, clientA, clientB, clientACtx } = await setupActors();

    const projA = await createProject(handle.db, mgrCtx, {
      clientId: clientA.id,
      name: 'Jan Reels Setup',
      startDate: '2026-12-01',
    });
    const projB = await createProject(handle.db, ownerCtx, {
      clientId: clientB.id,
      name: 'Beta Project',
      startDate: '2026-12-01',
    });

    // Only Owner can create Task Templates; Manager gets 403
    await expect(
      createTaskTemplate(handle.db, mgrCtx, {
        name: 'Blocked Manager Template',
        defaultTasks: [
          { title: 'Scripting', priority: 'medium', offsetDueDays: 2, checklistLabels: ['Hook'] },
        ],
      }),
    ).rejects.toMatchObject({ status: 403 });

    const template = await createTaskTemplate(handle.db, ownerCtx, {
      name: 'Monthly Reel Launch Checklist',
      description: 'Standard monthly production checklist',
      defaultTasks: [
        {
          title: 'Write Reel Hooks & Script',
          priority: 'high',
          offsetDueDays: 2,
          checklistLabels: ['3 Hook options', 'CTA finalized'],
        },
        {
          title: 'Edit & Color Grade',
          priority: 'medium',
          offsetDueDays: 5,
          checklistLabels: ['Captions added', 'Audio synced'],
        },
      ],
    });

    // Manager applies template to assigned Client A project -> creates 2 tasks
    const applied = await applyTaskTemplate(handle.db, mgrCtx, template.id, {
      projectId: projA.id,
      startDate: '2020-01-01', // deliberately past so dueDate is overdue
      assignedUserId: empCtx.userId,
    });
    expect(applied.length).toBe(2);
    expect(applied[0].dueDate).toBe('2020-01-03');
    expect(applied[0].isOverdue).toBe(true);
    expect(applied[0].checklistJson.length).toBe(2);

    // Owner creates task on Client B
    await createTask(handle.db, ownerCtx, {
      projectId: projB.id,
      title: 'Beta Strategy Call',
      priority: 'low',
      status: 'todo',
      startDate: '2026-12-12',
      dueDate: '2026-12-20',
    });

    // Employee sees only Client A tasks, updates checklist & status, blocked from Client B & templates/workload
    const empTasks = await listTasks(handle.db, empCtx);
    expect(empTasks.length).toBe(2);
    expect(empTasks.every((t) => t.clientId === clientA.id)).toBe(true);

    const updatedTask = await updateTask(handle.db, empCtx, applied[0].id, {
      status: 'done',
      checklist: applied[0].checklistJson.map((item) => ({ ...item, done: true })),
    });
    expect(updatedTask.status).toBe('done');
    expect(updatedTask.isOverdue).toBe(false);
    expect(updatedTask.checklistJson.every((i) => i.done)).toBe(true);

    await expect(listTasks(handle.db, empCtx, { clientId: clientB.id })).rejects.toMatchObject({
      status: 403,
    });
    await expect(getTeamWorkload(handle.db, empCtx)).rejects.toMatchObject({ status: 403 });
    await expect(listTasks(handle.db, clientACtx)).rejects.toMatchObject({ status: 403 });

    // Manager workload view shows 1 remaining open overdue task for empCtx
    const workload = await getTeamWorkload(handle.db, mgrCtx);
    const empRow = workload.find((w) => w.userId === empCtx.userId);
    expect(empRow).toBeDefined();
    expect(empRow!.openTasksCount).toBe(1);
    expect(empRow!.overdueTasksCount).toBe(1);
  });

  it('manages shoot calendar, crew shot-list updates, and tenant-isolated client shoot confirmation', async () => {
    const { ownerCtx, mgrCtx, empCtx, clientA, clientACtx, clientBCtx } = await setupActors();

    const projA = await createProject(handle.db, ownerCtx, {
      clientId: clientA.id,
      name: 'Studio Shoot',
      startDate: '2026-12-10',
    });

    const shoot = await createShoot(handle.db, mgrCtx, {
      clientId: clientA.id,
      projectId: projA.id,
      title: 'Gym Transformation Shoot Day',
      shootDate: '2099-01-15',
      shootTime: '11:00',
      location: 'Alpha Fitness Studio, Pune',
      crewUserIds: [empCtx.userId],
      shotList: [
        { id: 's1', shot: 'Intro hook slow-mo', done: false },
        { id: 's2', shot: 'Trainer workout montage', done: false },
      ],
    });

    expect(shoot.status).toBe('scheduled');
    expect(shoot.clientConfirmed).toBe(false);
    expect(shoot.crewNames).toEqual(['ops_emp']);

    // Cross-tenant isolation: Client B gets 403 trying to view or confirm Client A shoot
    await expect(listShoots(handle.db, clientBCtx)).resolves.toEqual([]);
    await expect(clientConfirmShoot(handle.db, clientBCtx, shoot.id)).rejects.toMatchObject({
      status: 403,
    });

    // Client A views shoot and confirms -> sets clientConfirmed=true & status='confirmed'
    const clientAShoots = await listShoots(handle.db, clientACtx);
    expect(clientAShoots.map((s) => s.id)).toEqual([shoot.id]);

    const confirmed = await clientConfirmShoot(handle.db, clientACtx, shoot.id);
    expect(confirmed.clientConfirmed).toBe(true);
    expect(confirmed.status).toBe('confirmed');
    expect(confirmed.clientConfirmedAt).toBeInstanceOf(Date);
    expect(confirmed.clientConfirmedByUserId).toBe(clientACtx.userId);

    // Assigned employee marks shot-list item done
    const afterShot = await updateShoot(handle.db, empCtx, shoot.id, {
      shotList: [
        { id: 's1', shot: 'Intro hook slow-mo', done: true },
        { id: 's2', shot: 'Trainer workout montage', done: false },
      ],
    });
    expect(afterShot.shotListJson[0].done).toBe(true);

    const summary = await getOperationsSummary(handle.db, mgrCtx);
    expect(summary.upcomingShootsCount).toBe(1);
    expect(summary.pendingClientConfirmShootsCount).toBe(0);

    const logs = await handle.db.select().from(auditLogs);
    expect(logs.some((l) => l.action === 'shoot.client_confirmed')).toBe(true);
  });
});
