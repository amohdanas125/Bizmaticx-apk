import { z } from 'zod';
import { getDb } from '@/db';
import { apiError, handleRouteError } from '@/lib/api-error';
import { getClientBillingPortalView, listInvoices } from '@/modules/billing-payments/service';
import { formatInrFromPaise } from '@/modules/clients-packages/lifecycle';
import { listClients } from '@/modules/clients-packages/service';
import { listLeads } from '@/modules/crm-leads/service';
import { requireReadyAuth } from '@/modules/identity-access/auth-server';

export const runtime = 'nodejs';

const SearchQuerySchema = z.object({
  q: z.string().trim().max(80).default(''),
});

export interface CommandSearchResult {
  id: string;
  kind: 'client' | 'invoice' | 'lead';
  title: string;
  subtitle: string;
  href: string;
}

export async function GET(request: Request) {
  try {
    const ctx = await requireReadyAuth();
    const url = new URL(request.url);
    const parsed = SearchQuerySchema.safeParse({
      q: url.searchParams.get('q') ?? '',
    });
    if (!parsed.success) {
      return apiError(422, 'VALIDATION_ERROR', 'Invalid search query', parsed.error.flatten());
    }

    const q = parsed.data.q.trim();
    if (q.length < 2) {
      return Response.json({ data: [] satisfies CommandSearchResult[] });
    }

    const db = getDb();
    const needle = q.toLowerCase();
    const results: CommandSearchResult[] = [];

    if (ctx.role === 'client') {
      const billing = await getClientBillingPortalView(db, ctx);
      for (const inv of billing.invoices) {
        if (
          inv.invoiceNo.toLowerCase().includes(needle) ||
          inv.status.toLowerCase().includes(needle)
        ) {
          results.push({
            id: `inv-${inv.id}`,
            kind: 'invoice',
            title: inv.invoiceNo,
            subtitle: `${formatInrFromPaise(inv.totalPaise)} • Due ${inv.dueDate} • ${inv.status}`,
            href: '/my-payments',
          });
          if (results.length >= 6) break;
        }
      }
      return Response.json({ data: results });
    }

    const isAdmin = ctx.role === 'super_admin' || ctx.role === 'admin_manager';

    const [clientsRes, invoicesList, leadsList] = await Promise.all([
      listClients(db, ctx, { page: 1, pageSize: 5, search: q }),
      isAdmin ? listInvoices(db, ctx) : Promise.resolve([]),
      isAdmin ? listLeads(db, ctx, { search: q }) : Promise.resolve([]),
    ]);

    for (const c of clientsRes.items) {
      results.push({
        id: `client-${c.id}`,
        kind: 'client',
        title: c.businessName,
        subtitle: `${c.contactName} • ${c.status}`,
        href: `/admin/clients/${c.id}`,
      });
    }

    for (const inv of invoicesList) {
      if (
        inv.invoiceNo.toLowerCase().includes(needle) ||
        (inv.clientName ?? '').toLowerCase().includes(needle)
      ) {
        results.push({
          id: `inv-${inv.id}`,
          kind: 'invoice',
          title: inv.invoiceNo,
          subtitle: `${inv.clientName ?? 'Client'} • ${formatInrFromPaise(inv.totalPaise)} • ${inv.status}`,
          href: '/admin/invoices',
        });
        if (results.length >= 10) break;
      }
    }

    for (const lead of leadsList.slice(0, 4)) {
      results.push({
        id: `lead-${lead.id}`,
        kind: 'lead',
        title: lead.businessName,
        subtitle: `CRM ${lead.stage} • ${lead.contactName}`,
        href: '/admin/leads',
      });
    }

    return Response.json({ data: results.slice(0, 12) });
  } catch (error) {
    return handleRouteError(error);
  }
}
