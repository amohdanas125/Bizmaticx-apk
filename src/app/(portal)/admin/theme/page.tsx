import { redirect } from 'next/navigation';
import { ThemeStudioManager } from '@/components/admin/ThemeStudioManager';
import { requirePortalAuth } from '@/modules/identity-access/auth-server';

export const dynamic = 'force-dynamic';

export default async function ThemeStudioPage() {
  const ctx = await requirePortalAuth();
  if (ctx.role !== 'super_admin') {
    redirect('/dashboard');
  }

  return <ThemeStudioManager />;
}
