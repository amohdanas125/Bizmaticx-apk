import { PortalShell } from '@/components/layout/PortalShell';
import { requirePortalAuth } from '@/modules/identity-access/auth-server';

export const dynamic = 'force-dynamic';

export default async function PortalLayout({ children }: { children: React.ReactNode }) {
  const ctx = await requirePortalAuth();

  return <PortalShell user={ctx}>{children}</PortalShell>;
}
