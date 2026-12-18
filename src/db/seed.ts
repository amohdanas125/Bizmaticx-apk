import 'dotenv/config';
import dotenv from 'dotenv';
import path from 'node:path';
import { getDb } from './index';
import { getBootstrapAdminEnv } from '@/lib/env';
import { seedOwnerAccount } from '@/modules/identity-access/service';
import { seedDefaultPackages } from '@/modules/clients-packages/seed-packages';
import { seedDefaultMessageTemplates } from '@/modules/messaging-automation/service';
import { seedDefaultAutomationRules } from '@/modules/advanced-analytics/service';

dotenv.config({ path: path.resolve(process.cwd(), '.env.local'), override: true });

async function main() {
  const adminEnv = getBootstrapAdminEnv();
  const db = getDb();
  const owner = await seedOwnerAccount(db, {
    name: adminEnv.BOOTSTRAP_ADMIN_NAME,
    email: adminEnv.BOOTSTRAP_ADMIN_EMAIL,
    password: adminEnv.BOOTSTRAP_ADMIN_PASSWORD,
  });

  const pkgSeed = await seedDefaultPackages(db, owner.id);
  await seedDefaultMessageTemplates(db, owner.id);
  await seedDefaultAutomationRules(db, owner.id);

  console.log(`Owner account seeded successfully: ${owner.username} (role: ${owner.role})`);
  console.log(
    pkgSeed.createdNames.length > 0
      ? `Default packages seeded: ${pkgSeed.createdNames.join(', ')}`
      : 'Default packages already present (Ignite, Elevate, Dominate).',
  );
  process.exit(0);
}

main().catch((err) => {
  console.error('Failed to seed database:', err);
  process.exit(1);
});
