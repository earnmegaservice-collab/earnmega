import 'dotenv/config';
import dotenv from 'dotenv';
import path from 'node:path';
import { createClient } from '@supabase/supabase-js';
import { runPillar4Seed } from '../lib/pillar4/seedData';

dotenv.config({ path: path.resolve(process.cwd(), '.env.local') });

async function main() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

  if (!url || !serviceKey) {
    console.error('Missing NEXT_PUBLIC_SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY in environment.');
    process.exit(1);
  }

  const admin = createClient(url, serviceKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });

  console.log('Seeding HorPal Pillar 4 Marketplace (16 services, 3 bundles, ~195 50/50 countries)...');
  const summary = await runPillar4Seed(admin);
  console.log('Seed completed successfully:', summary);
}

main().catch((err) => {
  console.error('Seed failed:', err);
  process.exit(1);
});
