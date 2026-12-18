import { z } from 'zod';
import { getDb } from '@/db';
import { apiError, handleRouteError } from '@/lib/api-error';
import { buildSafeObjectKey, getStorageProvider, validateProofUpload } from '@/lib/storage';
import { requireRole } from '@/modules/identity-access/auth-server';
import { assertClientAccess } from '@/modules/identity-access/guards';
import { listAssignedClientIds } from '@/modules/clients-packages/service';

export const runtime = 'nodejs';

const ClientIdSchema = z.string().uuid('Valid clientId is required');

export async function POST(request: Request) {
  try {
    const ctx = await requireRole(['super_admin', 'admin_manager']);
    const formData = await request.formData();
    const clientIdRaw = formData.get('clientId');
    const fileEntry = formData.get('file');

    const clientParsed = ClientIdSchema.safeParse(clientIdRaw);
    if (!clientParsed.success) {
      return apiError(422, 'VALIDATION_ERROR', 'Valid clientId is required');
    }

    if (ctx.role !== 'super_admin') {
      const assigned = await listAssignedClientIds(getDb(), ctx.userId);
      assertClientAccess(ctx, clientParsed.data, assigned);
    }

    if (!(fileEntry instanceof File)) {
      return apiError(422, 'VALIDATION_ERROR', 'Receipt proof file is required');
    }

    const buffer = Buffer.from(await fileEntry.arrayBuffer());
    const mimeType = validateProofUpload(buffer, fileEntry.type || 'application/octet-stream');
    const key = buildSafeObjectKey('payment-proofs', clientParsed.data, fileEntry.name || 'proof');

    const storage = getStorageProvider();
    await storage.putObject({
      key,
      body: buffer,
      contentType: mimeType,
    });

    return Response.json(
      {
        data: {
          proofStorageKey: key,
          proofFilename: fileEntry.name || 'proof',
          proofMimeType: mimeType,
          storageKind: storage.kind,
        },
      },
      { status: 201 },
    );
  } catch (error) {
    return handleRouteError(error);
  }
}
