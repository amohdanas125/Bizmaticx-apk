import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createTestDb, type TestDbHandle } from '../../helpers/pglite-db';
import { auditLogs, notifications } from '@/db/schema';
import { assignClientUser, assignContractToClient, createClient } from '@/modules/clients-packages/service';
import { addDaysIso, getIstTodayIso } from '@/modules/clients-packages/lifecycle';
import {
  authenticateSessionToken,
  changePassword,
  createUserByAdmin,
  loginWithCredentials,
  seedOwnerAccount,
} from '@/modules/identity-access/service';
import {
  addTicketReply,
  createSupportTicket,
  getNotificationFeed,
  getSupportTicketById,
  listSupportTickets,
  listTicketReplies,
  markNotificationsRead,
  updateSupportTicket,
} from '@/modules/support-notifications/service';

describe('support-notifications/service (PGlite PostgreSQL)', () => {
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
      businessName: 'Alpha Support Co',
      contactName: 'Rohan',
      phone: '9800007001',
      status: 'active',
    });
    const clientB = await createClient(handle.db, ownerCtx, {
      businessName: 'Beta Support Co',
      contactName: 'Neha',
      phone: '9800007002',
      status: 'active',
    });

    const mgrCtx = await mkReadyUser('sup_mgr', 'admin_manager');
    const empAssigned = await mkReadyUser('sup_emp_a', 'employee');
    const empUnassigned = await mkReadyUser('sup_emp_b', 'employee');
    const clientACtx = await mkReadyUser('sup_client_a', 'client', clientA.id);
    const clientBCtx = await mkReadyUser('sup_client_b', 'client', clientB.id);

    await assignClientUser(handle.db, ownerCtx, clientA.id, mgrCtx.userId);
    await assignClientUser(handle.db, ownerCtx, clientA.id, empAssigned.userId);

    return {
      ownerCtx,
      mgrCtx,
      empAssigned,
      empUnassigned,
      clientA,
      clientB,
      clientACtx,
      clientBCtx,
    };
  }

  it('enforces client tenant isolation, employee ticket scoping, and hides internal staff notes from clients', async () => {
    const {
      ownerCtx,
      mgrCtx,
      empAssigned,
      empUnassigned,
      clientA,
      clientB,
      clientACtx,
      clientBCtx,
    } = await setupActors();

    // Client cannot pass another client's clientId
    await expect(
      createSupportTicket(handle.db, clientACtx, {
        clientId: clientB.id,
        category: 'billing',
        priority: 'high',
        subject: 'Cross tenant spoof',
        description: 'Attempting to spoof clientId',
      }),
    ).rejects.toMatchObject({ status: 403 });

    // Attachment belonging to another client is blocked (403)
    await expect(
      createSupportTicket(handle.db, clientACtx, {
        category: 'deliverables',
        priority: 'high',
        subject: 'Spoofed attachment key',
        description: 'Attempting to attach another client key.',
        attachmentStorageKey: `support-attachments/${clientB.id}/proof.png`,
        attachmentFilename: 'proof.png',
        attachmentMimeType: 'image/png',
      }),
    ).rejects.toMatchObject({ status: 403 });

    const ticketA = await createSupportTicket(handle.db, clientACtx, {
      category: 'deliverables',
      priority: 'high',
      subject: 'Reel audio out of sync',
      description: 'Second cut around 0:12 needs music shift.',
      attachmentStorageKey: `support-attachments/${clientA.id}/proof.png`,
      attachmentFilename: 'proof.png',
      attachmentMimeType: 'image/png',
    });
    expect(ticketA.clientId).toBe(clientA.id);
    expect(ticketA.status).toBe('open');

    // Cross-tenant isolation: Client B gets empty list and 403 on direct reads/replies
    expect(await listSupportTickets(handle.db, clientBCtx)).toEqual([]);
    await expect(getSupportTicketById(handle.db, clientBCtx, ticketA.id)).rejects.toMatchObject({
      status: 403,
    });
    await expect(listTicketReplies(handle.db, clientBCtx, ticketA.id)).rejects.toMatchObject({
      status: 403,
    });
    await expect(
      addTicketReply(handle.db, clientBCtx, ticketA.id, {
        isInternalNote: false,
        body: 'Cross tenant intrusion',
      }),
    ).rejects.toMatchObject({ status: 403 });

    // Unassigned employee gets 403; assigned employee views ticket and posts internal note + public reply
    expect(await listSupportTickets(handle.db, empUnassigned)).toEqual([]);
    await expect(getSupportTicketById(handle.db, empUnassigned, ticketA.id)).rejects.toMatchObject({
      status: 403,
    });

    await addTicketReply(handle.db, empAssigned, ticketA.id, {
      isInternalNote: true,
      body: 'Internal check: check Premiere timeline frame 310.',
    });
    await addTicketReply(handle.db, empAssigned, ticketA.id, {
      isInternalNote: false,
      body: 'Fixed audio sync and re-uploaded draft.',
    });

    // Staff sees both replies (internal + public); Client A sees ONLY public reply!
    const staffReplies = await listTicketReplies(handle.db, mgrCtx, ticketA.id);
    expect(staffReplies.length).toBe(2);
    expect(staffReplies.some((r) => r.isInternalNote)).toBe(true);

    const clientReplies = await listTicketReplies(handle.db, clientACtx, ticketA.id);
    expect(clientReplies.length).toBe(1);
    expect(clientReplies[0].isInternalNote).toBe(false);
    expect(clientReplies[0].body).toContain('Fixed audio sync');

    // Client cannot mark their own reply as internal_note
    await expect(
      addTicketReply(handle.db, clientACtx, ticketA.id, {
        isInternalNote: true,
        body: 'Fake internal note',
      }),
    ).rejects.toMatchObject({ status: 403 });

    // Manager resolves ticket; audit logs recorded
    const resolved = await updateSupportTicket(handle.db, ownerCtx, ticketA.id, {
      status: 'resolved',
      assignedToUserId: empAssigned.userId,
    });
    expect(resolved.status).toBe('resolved');
    expect(resolved.resolvedAt).toBeInstanceOf(Date);

    const logs = await handle.db.select().from(auditLogs);
    expect(logs.some((l) => l.action === 'support_ticket.created')).toBe(true);
    expect(logs.some((l) => l.action === 'support_ticket.updated')).toBe(true);
  });

  it('aggregates persisted notifications and live expiring-package / ticket alerts safely per user', async () => {
    const { ownerCtx, mgrCtx, clientA, clientACtx } = await setupActors();

    // Expiring soon contract (ends in 3 days IST)
    const today = getIstTodayIso();
    await assignContractToClient(handle.db, ownerCtx, {
      clientId: clientA.id,
      packageName: 'Ignite',
      agreedPricePaise: 1299900,
      durationDays: 30,
      startDate: addDaysIso(today, -27),
      endDate: addDaysIso(today, 3),
    });

    const ticket = await createSupportTicket(handle.db, clientACtx, {
      category: 'general',
      priority: 'medium',
      subject: 'Need renewal call',
      description: 'Please call tomorrow afternoon.',
    });

    // Owner feed highlights open support ticket alert while ticket is open
    const openOwnerFeed = await getNotificationFeed(handle.db, ownerCtx);
    expect(openOwnerFeed.items.some((i) => i.type === 'open_support_tickets')).toBe(true);

    // Staff public reply moves status to waiting_on_client & notifies Client A
    await addTicketReply(handle.db, mgrCtx, ticket.id, {
      isInternalNote: false,
      body: 'Scheduled call at 3 PM IST.',
    });

    const clientFeed = await getNotificationFeed(handle.db, clientACtx);
    expect(clientFeed.unreadPersistedCount).toBe(1);
    expect(clientFeed.items.some((i) => i.type === 'package_expiring')).toBe(true);
    expect(clientFeed.items.some((i) => i.source === 'persisted')).toBe(true);

    // Mark notifications read clears unread persisted count cleanly for Client A only
    await markNotificationsRead(handle.db, clientACtx);
    const afterRead = await getNotificationFeed(handle.db, clientACtx);
    expect(afterRead.unreadPersistedCount).toBe(0);

    const dbNotifs = await handle.db.select().from(notifications);
    const clientANotifs = dbNotifs.filter((n) => n.userId === clientACtx.userId);
    const staffNotifs = dbNotifs.filter((n) => n.userId !== clientACtx.userId);
    expect(clientANotifs.length).toBeGreaterThanOrEqual(1);
    expect(clientANotifs.every((n) => n.readAt instanceof Date)).toBe(true);
    expect(staffNotifs.some((n) => n.readAt === null)).toBe(true);

    // Client reply re-opens ticket (in_progress) so Owner alert becomes active again
    const clientReplyResult = await addTicketReply(handle.db, clientACtx, ticket.id, {
      isInternalNote: false,
      body: 'Confirmed for 3 PM IST!',
    });
    expect(clientReplyResult.body).toContain('Confirmed');

    const updatedTicket = await getSupportTicketById(handle.db, ownerCtx, ticket.id);
    expect(updatedTicket.status).toBe('in_progress');

    const ownerFeed = await getNotificationFeed(handle.db, ownerCtx);
    expect(ownerFeed.items.some((i) => i.type === 'open_support_tickets')).toBe(true);
  });
});
