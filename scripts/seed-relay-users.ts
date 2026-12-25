// Usage: npm run seed:relay [-- --offset=0 --limit=100]
import fs from 'fs';
import path from 'path';
import dotenv from 'dotenv';
import { createClient } from '@supabase/supabase-js';
import { seedRelayAccountsBatch } from '../lib/server/persona/seed';

const envLocal = path.join(process.cwd(), '.env.local');
if (fs.existsSync(envLocal)) dotenv.config({ path: envLocal });
dotenv.config();

function parseNumArg(prefix: string): number | undefined {
  const hit = process.argv.find((a) => a.startsWith(prefix));
  if (!hit) return undefined;
  const n = Number(hit.slice(prefix.length));
  return Number.isFinite(n) ? n : undefined;
}

async function main() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim();
  const key = (process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SERVICE_KEY)?.trim();
  if (!url || !key) {
    console.error('Missing NEXT_PUBLIC_SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY in environment.');
    process.exit(1);
  }

  const admin = createClient(url, key, { auth: { autoRefreshToken: false, persistSession: false } });
  const offset = parseNumArg('--offset=') ?? 0;
  const limit = parseNumArg('--limit=') ?? 100;

  console.log(`Seeding admin relay accounts & colour avatars (offset=${offset}, limit=${limit})...`);
  const res = await seedRelayAccountsBatch(admin, { offset, limit });
  console.log(JSON.stringify(res, null, 2));

  if (res.errors.length > 0) {
    console.warn(`Completed with ${res.errors.length} error(s). Re-run safely to retry.`);
    process.exitCode = 1;
  }
}

main().catch((err) => {
  console.error('seed-relay-users failed:', err);
  process.exit(1);
});
