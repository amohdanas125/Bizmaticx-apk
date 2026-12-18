import { SecuritySettings } from '@/components/auth/SecuritySettings';
import { requirePortalAuth } from '@/modules/identity-access/auth-server';

export const dynamic = 'force-dynamic';

export default async function SecurityPage() {
  const ctx = await requirePortalAuth();

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">Account Security</h1>
        <p className="mt-1 text-sm text-slate-600">
          Update your password and configure Two-Factor Authentication.
        </p>
      </div>
      <SecuritySettings role={ctx.role} mfaEnabled={ctx.mfaEnabled} />
    </div>
  );
}
