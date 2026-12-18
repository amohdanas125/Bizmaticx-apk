import { redirect } from 'next/navigation';
import { getServerAuthContext } from '@/modules/identity-access/auth-server';

export const dynamic = 'force-dynamic';

export default async function HomePage() {
  const ctx = await getServerAuthContext();
  if (
    !ctx ||
    ctx.mustChangePassword ||
    (ctx.mfaEnabled && !ctx.mfaVerified)
  ) {
    redirect('/login');
  }
  redirect('/dashboard');
}
