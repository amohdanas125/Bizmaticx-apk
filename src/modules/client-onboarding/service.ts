import { and, desc, eq, inArray, or } from 'drizzle-orm';
import type { AppDatabase, DbExecutor } from '@/db';
import {
  branchClientLinks,
  branches,
  branchUserAssignments,
  clientOnboardingInvites,
  clients,
  leadActivities,
  leads,
  notifications,
  packages,
  userClientAssignments,
  users,
} from '@/db/schema';
import { AppError } from '@/lib/api-error';
import { listAssignedClientIds } from '@/modules/clients-packages/service';
import { recordAuditLog } from '@/modules/identity-access/audit';
import {
  generateSessionToken,
  hashPassword,
  hashToken,
} from '@/modules/identity-access/crypto';
import { assertClientAccess, assertHasRole } from '@/modules/identity-access/guards';
import type { AuthContext } from '@/modules/identity-access/types';
import { getUserBranchId } from '@/modules/multi-branch-teams/service';
import type { OnboardingInviteRecord, PublicOnboardingPreview } from './types';

function getPgErrorCode(err: unknown): string | null {
  if (!err || typeof err !== 'object') return null;
  if ('code' in err && typeof (err as { code?: unknown }).code === 'string') {
    return (err as { code: string }).code;
  }
  if ('cause' in err) {
    return getPgErrorCode((err as { cause?: unknown }).cause);
  }
  return null;
}

async function hydrateInvites(
  db: DbExecutor,
  rows: (typeof clientOnboardingInvites.$inferSelect)[],
): Promise<OnboardingInviteRecord[]> {
  if (rows.length === 0) return [];

  const clientIds = Array.from(
    new Set(rows.map((r) => r.clientId).filter((id): id is string => Boolean(id))),
  );
  const branchIds = Array.from(
    new Set(rows.map((r) => r.branchId).filter((id): id is string => Boolean(id))),
  );
  const pkgIds = Array.from(
    new Set(rows.map((r) => r.suggestedPackageId).filter((id): id is string => Boolean(id))),
  );
  const userIds = Array.from(new Set(rows.map((r) => r.createdBy)));

  const [clientRows, branchRows, pkgRows, userRows] = await Promise.all([
    clientIds.length > 0
      ? db
          .select({ id: clients.id, businessName: clients.businessName })
          .from(clients)
          .where(inArray(clients.id, clientIds))
      : Promise.resolve([]),
    branchIds.length > 0
      ? db
          .select({ id: branches.id, name: branches.name })
          .from(branches)
          .where(inArray(branches.id, branchIds))
      : Promise.resolve([]),
    pkgIds.length > 0
      ? db
          .select({ id: packages.id, name: packages.name })
          .from(packages)
          .where(inArray(packages.id, pkgIds))
      : Promise.resolve([]),
    db
      .select({ id: users.id, name: users.name })
      .from(users)
      .where(inArray(users.id, userIds)),
  ]);

  const clientMap = new Map(clientRows.map((c) => [c.id, c.businessName]));
  const branchMap = new Map(branchRows.map((b) => [b.id, b.name]));
  const pkgMap = new Map(pkgRows.map((p) => [p.id, p.name]));
  const userMap = new Map(userRows.map((u) => [u.id, u.name]));
  const now = new Date();

  return rows.map((row) => ({
    id: row.id,
    clientId: row.clientId,
    clientName: row.clientId ? (clientMap.get(row.clientId) ?? null) : null,
    leadId: row.leadId,
    branchId: row.branchId,
    branchName: row.branchId ? (branchMap.get(row.branchId) ?? null) : null,
    inviteeName: row.inviteeName,
    inviteeEmail: row.inviteeEmail,
    inviteePhone: row.inviteePhone,
    suggestedPackageId: row.suggestedPackageId,
    suggestedPackageName: row.suggestedPackageId
      ? (pkgMap.get(row.suggestedPackageId) ?? null)
      : null,
    status: row.status === 'pending' && row.expiresAt < now ? 'expired' : row.status,
    expiresAt: row.expiresAt,
    completedAt: row.completedAt,
    submittedProfileJson: row.submittedProfileJson,
    createdBy: row.createdBy,
    createdByName: userMap.get(row.createdBy) ?? 'Staff',
    createdAt: row.createdAt,
  }));
}

export async function listOnboardingInvites(
  db: AppDatabase,
  ctx: AuthContext,
): Promise<OnboardingInviteRecord[]> {
  assertHasRole(ctx, ['super_admin', 'admin_manager']);

  let rows: (typeof clientOnboardingInvites.$inferSelect)[];
  if (ctx.role === 'super_admin') {
    rows = await db
      .select()
      .from(clientOnboardingInvites)
      .orderBy(desc(clientOnboardingInvites.createdAt));
  } else {
    const [assignedClients, branchId] = await Promise.all([
      listAssignedClientIds(db, ctx.userId),
      getUserBranchId(db, ctx.userId),
    ]);
    const filters = [eq(clientOnboardingInvites.createdBy, ctx.userId)];
    if (assignedClients.length > 0) {
      filters.push(inArray(clientOnboardingInvites.clientId, assignedClients));
    }
    if (branchId) {
      filters.push(eq(clientOnboardingInvites.branchId, branchId));
    }
    rows = await db
      .select()
      .from(clientOnboardingInvites)
      .where(or(...filters))
      .orderBy(desc(clientOnboardingInvites.createdAt));
  }

  return hydrateInvites(db, rows);
}

export async function createOnboardingInvite(
  db: AppDatabase,
  ctx: AuthContext,
  input: {
    clientId?: string | null;
    leadId?: string | null;
    branchId?: string | null;
    inviteeName: string;
    inviteeEmail: string;
    inviteePhone: string;
    suggestedPackageId?: string | null;
    expiresInDays?: number;
  },
): Promise<{ invite: OnboardingInviteRecord; rawToken: string; invitePath: string }> {
  assertHasRole(ctx, ['super_admin', 'admin_manager']);

  if (input.clientId) {
    if (ctx.role !== 'super_admin') {
      const assigned = await listAssignedClientIds(db, ctx.userId);
      assertClientAccess(ctx, input.clientId, assigned);
    }
    const [cRow] = await db
      .select({ id: clients.id })
      .from(clients)
      .where(eq(clients.id, input.clientId))
      .limit(1);
    if (!cRow) {
      throw new AppError(404, 'NOT_FOUND', 'Client not found');
    }
  }

  if (input.leadId) {
    const [lRow] = await db
      .select()
      .from(leads)
      .where(eq(leads.id, input.leadId))
      .limit(1);
    if (!lRow) {
      throw new AppError(404, 'NOT_FOUND', 'Lead not found');
    }
    if (lRow.convertedClientId) {
      throw new AppError(409, 'CONFLICT', 'Lead is already converted into a client');
    }
  }

  let effectiveBranchId = input.branchId ?? null;
  if (ctx.role === 'admin_manager') {
    const mgrBranchId = await getUserBranchId(db, ctx.userId);
    if (effectiveBranchId && effectiveBranchId !== mgrBranchId) {
      throw new AppError(403, 'FORBIDDEN', 'Managers can only invite into their own branch');
    }
    effectiveBranchId = effectiveBranchId ?? mgrBranchId;
  } else if (effectiveBranchId) {
    const [bRow] = await db
      .select({ id: branches.id })
      .from(branches)
      .where(eq(branches.id, effectiveBranchId))
      .limit(1);
    if (!bRow) {
      throw new AppError(404, 'NOT_FOUND', 'Branch not found');
    }
  }

  const rawToken = generateSessionToken();
  const tokenHash = hashToken(rawToken);
  const expiresInDays = input.expiresInDays ?? 7;
  const expiresAt = new Date(Date.now() + expiresInDays * 24 * 60 * 60 * 1000);

  const inserted = await db.transaction(async (tx) => {
    const [row] = await tx
      .insert(clientOnboardingInvites)
      .values({
        clientId: input.clientId ?? null,
        leadId: input.leadId ?? null,
        branchId: effectiveBranchId,
        inviteeName: input.inviteeName.trim(),
        inviteeEmail: input.inviteeEmail.trim().toLowerCase(),
        inviteePhone: input.inviteePhone.trim(),
        suggestedPackageId: input.suggestedPackageId ?? null,
        tokenHash,
        status: 'pending',
        expiresAt,
        createdBy: ctx.userId,
      })
      .returning();

    await recordAuditLog(tx, {
      actorUserId: ctx.userId,
      action: 'client_onboarding.invited',
      entityType: 'onboarding_invite',
      entityId: row.id,
      afterJson: {
        inviteeEmail: row.inviteeEmail,
        clientId: row.clientId,
        leadId: row.leadId,
        branchId: row.branchId,
      },
    });
    return row;
  });

  const [hydrated] = await hydrateInvites(db, [inserted]);
  return {
    invite: hydrated,
    rawToken,
    invitePath: `/onboard/${rawToken}`,
  };
}

export async function revokeOnboardingInvite(
  db: AppDatabase,
  ctx: AuthContext,
  inviteId: string,
): Promise<OnboardingInviteRecord> {
  assertHasRole(ctx, ['super_admin', 'admin_manager']);

  const [existing] = await db
    .select()
    .from(clientOnboardingInvites)
    .where(eq(clientOnboardingInvites.id, inviteId))
    .limit(1);
  if (!existing) {
    throw new AppError(404, 'NOT_FOUND', 'Onboarding invite not found');
  }

  if (ctx.role !== 'super_admin' && existing.createdBy !== ctx.userId) {
    const mgrBranchId = await getUserBranchId(db, ctx.userId);
    if (!mgrBranchId || existing.branchId !== mgrBranchId) {
      throw new AppError(403, 'FORBIDDEN', 'Cannot revoke onboarding invite created outside your scope');
    }
  }

  if (existing.status === 'completed') {
    throw new AppError(409, 'CONFLICT', 'Completed invite cannot be revoked');
  }

  const [updated] = await db.transaction(async (tx) => {
    const [row] = await tx
      .update(clientOnboardingInvites)
      .set({ status: 'revoked', updatedAt: new Date() })
      .where(eq(clientOnboardingInvites.id, inviteId))
      .returning();

    await recordAuditLog(tx, {
      actorUserId: ctx.userId,
      action: 'client_onboarding.revoked',
      entityType: 'onboarding_invite',
      entityId: inviteId,
      afterJson: { status: 'revoked' },
    });
    return [row];
  });

  const [hydrated] = await hydrateInvites(db, [updated]);
  return hydrated;
}

export async function getPublicOnboardingPreview(
  db: AppDatabase,
  rawToken: string,
): Promise<PublicOnboardingPreview> {
  const cleanToken = rawToken.trim();
  if (!cleanToken) {
    throw new AppError(404, 'NOT_FOUND', 'Onboarding invite link is invalid');
  }

  const tokenHash = hashToken(cleanToken);
  const [invite] = await db
    .select()
    .from(clientOnboardingInvites)
    .where(eq(clientOnboardingInvites.tokenHash, tokenHash))
    .limit(1);

  if (!invite) {
    throw new AppError(404, 'NOT_FOUND', 'Onboarding invite link is invalid or does not exist');
  }
  if (invite.status === 'completed') {
    throw new AppError(409, 'CONFLICT', 'This onboarding invite has already been completed');
  }
  if (invite.status === 'revoked') {
    throw new AppError(410, 'CONFLICT', 'This onboarding invite has been revoked by the agency');
  }
  if (invite.status === 'expired' || invite.expiresAt < new Date()) {
    throw new AppError(422, 'VALIDATION_ERROR', 'This onboarding invite link has expired');
  }

  let prefillBusinessName = '';
  let prefillBillingAddress: string | null = null;
  let prefillGstin: string | null = null;

  if (invite.clientId) {
    const [c] = await db
      .select()
      .from(clients)
      .where(eq(clients.id, invite.clientId))
      .limit(1);
    if (c) {
      prefillBusinessName = c.businessName;
      prefillBillingAddress = c.billingAddress;
      prefillGstin = c.gstin;
    }
  } else if (invite.leadId) {
    const [l] = await db
      .select({ businessName: leads.businessName })
      .from(leads)
      .where(eq(leads.id, invite.leadId))
      .limit(1);
    if (l) prefillBusinessName = l.businessName;
  }

  const activePkgs = await db
    .select({
      id: packages.id,
      name: packages.name,
      description: packages.description,
      templatePricePaise: packages.templatePricePaise,
      durationDays: packages.durationDays,
    })
    .from(packages)
    .where(eq(packages.active, true))
    .orderBy(packages.templatePricePaise);

  return {
    inviteId: invite.id,
    inviteeName: invite.inviteeName,
    inviteeEmail: invite.inviteeEmail,
    inviteePhone: invite.inviteePhone,
    prefillBusinessName,
    prefillBillingAddress,
    prefillGstin,
    suggestedPackageId: invite.suggestedPackageId,
    expiresAt: invite.expiresAt,
    packages: activePkgs,
  };
}

export async function submitPublicOnboarding(
  db: AppDatabase,
  rawToken: string,
  input: {
    businessName: string;
    contactName: string;
    phone: string;
    email: string;
    billingAddress?: string | null;
    gstin?: string | null;
    brandBrief: string;
    targetAudience?: string | null;
    instagramHandle?: string | null;
    websiteUrl?: string | null;
    username: string;
    password: string;
    requestedPackageId?: string | null;
  },
): Promise<{ clientId: string; businessName: string; username: string }> {
  const tokenHash = hashToken(rawToken.trim());
  const normalizedUsername = input.username.trim().toLowerCase();
  const normalizedEmail = input.email.trim().toLowerCase();
  const passwordHash = await hashPassword(input.password);

  try {
    return await db.transaction(async (tx) => {
      const [invite] = await tx
        .select()
        .from(clientOnboardingInvites)
        .where(eq(clientOnboardingInvites.tokenHash, tokenHash))
        .for('update');

      if (!invite) {
        throw new AppError(404, 'NOT_FOUND', 'Onboarding invite link is invalid');
      }
      if (invite.status === 'completed') {
        throw new AppError(409, 'CONFLICT', 'This onboarding invite has already been completed');
      }
      if (invite.status === 'revoked') {
        throw new AppError(409, 'CONFLICT', 'This onboarding invite was revoked');
      }
      if (invite.status === 'expired' || invite.expiresAt < new Date()) {
        await tx
          .update(clientOnboardingInvites)
          .set({ status: 'expired', updatedAt: new Date() })
          .where(eq(clientOnboardingInvites.id, invite.id));
        throw new AppError(422, 'VALIDATION_ERROR', 'This onboarding invite link has expired');
      }

      const [existingUser] = await tx
        .select({ id: users.id })
        .from(users)
        .where(or(eq(users.username, normalizedUsername), eq(users.email, normalizedEmail)))
        .limit(1);
      if (existingUser) {
        throw new AppError(
          409,
          'CONFLICT',
          'That User ID or Email is already registered. Choose another User ID.',
        );
      }

      let requestedPkgName: string | null = null;
      if (input.requestedPackageId) {
        const [pkg] = await tx
          .select({ id: packages.id, name: packages.name })
          .from(packages)
          .where(and(eq(packages.id, input.requestedPackageId), eq(packages.active, true)))
          .limit(1);
        if (!pkg) {
          throw new AppError(422, 'VALIDATION_ERROR', 'Selected package is invalid');
        }
        requestedPkgName = pkg.name;
      }

      const briefNotes = [
        `Self-Onboarded Brief: ${input.brandBrief.trim()}`,
        input.targetAudience?.trim() ? `Target Audience: ${input.targetAudience.trim()}` : '',
        input.instagramHandle?.trim() ? `Instagram: ${input.instagramHandle.trim()}` : '',
        input.websiteUrl?.trim() ? `Website: ${input.websiteUrl.trim()}` : '',
        requestedPkgName ? `Starter Plan Selection: ${requestedPkgName}` : '',
      ]
        .filter(Boolean)
        .join(' | ');

      const now = new Date();
      let clientId = invite.clientId;
      let businessName = input.businessName.trim();

      if (clientId) {
        const [updatedClient] = await tx
          .update(clients)
          .set({
            businessName,
            contactName: input.contactName.trim(),
            phone: input.phone.trim(),
            email: normalizedEmail,
            billingAddress: input.billingAddress?.trim() || null,
            gstin: input.gstin?.trim() || null,
            status: 'active',
            notes: briefNotes,
            updatedAt: now,
          })
          .where(eq(clients.id, clientId))
          .returning();
        businessName = updatedClient.businessName;
      } else {
        const [newClient] = await tx
          .insert(clients)
          .values({
            businessName,
            contactName: input.contactName.trim(),
            phone: input.phone.trim(),
            email: normalizedEmail,
            billingAddress: input.billingAddress?.trim() || null,
            gstin: input.gstin?.trim() || null,
            status: 'active',
            ownerUserId: invite.createdBy,
            notes: briefNotes,
            createdBy: invite.createdBy,
          })
          .returning();
        clientId = newClient.id;
      }

      const [inviterRow] = await tx
        .select({ id: users.id, role: users.role })
        .from(users)
        .where(eq(users.id, invite.createdBy))
        .limit(1);
      if (inviterRow?.role === 'admin_manager') {
        await tx
          .insert(userClientAssignments)
          .values({
            userId: inviterRow.id,
            clientId,
            assignedBy: inviterRow.id,
          })
          .onConflictDoNothing();
      }

      const effectiveBranchId =
        invite.branchId ??
        (await (async () => {
          const [bRow] = await tx
            .select({ branchId: branchUserAssignments.branchId })
            .from(branchUserAssignments)
            .where(eq(branchUserAssignments.userId, invite.createdBy))
            .limit(1);
          return bRow?.branchId ?? null;
        })());

      if (effectiveBranchId) {
        await tx
          .insert(branchClientLinks)
          .values({
            branchId: effectiveBranchId,
            clientId,
            assignedBy: invite.createdBy,
          })
          .onConflictDoNothing();
      }

      if (invite.leadId) {
        await tx
          .update(leads)
          .set({
            stage: 'won',
            convertedClientId: clientId,
            convertedAt: now,
            updatedAt: now,
          })
          .where(eq(leads.id, invite.leadId));

        await tx.insert(leadActivities).values({
          leadId: invite.leadId,
          authorUserId: invite.createdBy,
          activityType: 'converted',
          body: `Client completed self-service onboarding (${businessName}).`,
        });
      }

      const [createdUser] = await tx
        .insert(users)
        .values({
          name: input.contactName.trim(),
          username: normalizedUsername,
          email: normalizedEmail,
          phone: input.phone.trim(),
          role: 'client',
          passwordHash,
          mustChangePassword: false,
          clientId,
          status: 'active',
          createdBy: invite.createdBy,
        })
        .returning();

      await tx
        .update(clientOnboardingInvites)
        .set({
          clientId,
          status: 'completed',
          completedAt: now,
          submittedProfileJson: {
            gstin: input.gstin?.trim() || null,
            billingAddress: input.billingAddress?.trim() || null,
            brandBrief: input.brandBrief.trim(),
            targetAudience: input.targetAudience?.trim() || null,
            instagramHandle: input.instagramHandle?.trim() || null,
            websiteUrl: input.websiteUrl?.trim() || null,
          },
          updatedAt: now,
        })
        .where(eq(clientOnboardingInvites.id, invite.id));

      await tx.insert(notifications).values({
        userId: invite.createdBy,
        type: 'client_onboarded',
        title: `Client Onboarded: ${businessName}`,
        body: `${input.contactName.trim()} completed self-service setup (@${normalizedUsername})${
          requestedPkgName ? ` and requested ${requestedPkgName}.` : '.'
        }`,
      });

      await recordAuditLog(tx, {
        actorUserId: createdUser.id,
        action: 'client_onboarding.completed',
        entityType: 'onboarding_invite',
        entityId: invite.id,
        afterJson: {
          clientId,
          businessName,
          username: normalizedUsername,
          requestedPkgName,
        },
      });

      return { clientId, businessName, username: normalizedUsername };
    });
  } catch (err) {
    if (getPgErrorCode(err) === '23505') {
      throw new AppError(409, 'CONFLICT', 'User ID or Email is already in use');
    }
    throw err;
  }
}
