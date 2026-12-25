// Usage: npm run photos:personas -- --limit=50 [--model=z-image-turbo]
import fs from 'fs';
import path from 'path';
import dotenv from 'dotenv';
import { createClient } from '@supabase/supabase-js';
import { generatePersonaPhotosBatch } from '../lib/server/persona/photos';

const envLocal = path.join(process.cwd(), '.env.local');
if (fs.existsSync(envLocal)) dotenv.config({ path: envLocal });
dotenv.config();

function parseArg(prefix: string): string | undefined {
  const hit = process.argv.find((a) => a.startsWith(prefix));
  return hit ? hit.slice(prefix.length) : undefined;
}

async function main() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim();
  const key = (process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SERVICE_KEY)?.trim();
  if (!url || !key) {
    console.error('Missing NEXT_PUBLIC_SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY in environment.');
    process.exit(1);
  }
  if (!process.env.MAGIC_HOUR_API_KEY?.trim()) {
    console.error('Missing MAGIC_HOUR_API_KEY in environment.');
    process.exit(1);
  }

  const admin = createClient(url, key, { auth: { autoRefreshToken: false, persistSession: false } });
  const limit = Number(parseArg('--limit=') || 50);
  const model = parseArg('--model=') || undefined;

  console.log(`Generating persona photos via Magic Hour (limit=${limit}, model=${model || 'z-image-turbo'})...`);
  const res = await generatePersonaPhotosBatch(admin, { limit, model });
  console.log(JSON.stringify(res, null, 2));

  if (!res.ok) {
    process.exit(1);
  }
}

main().catch((err) => {
  console.error('generate-persona-photos failed:', err);
  process.exit(1);
});
