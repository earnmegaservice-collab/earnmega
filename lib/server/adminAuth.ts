// Shared Master Admin verification matching `components/SupremeAdminGate.tsx`.
import { NextResponse } from 'next/server';
import type { SupabaseClient, User } from '@supabase/supabase-js';
import { getServiceRoleClient, resolveAuthedUser } from './safeSpace';

export const MASTER_ADMIN_EMAILS = [
  'horpalservice@gmail.com',
  'geestablish@gmail.com',
  'earnmegaservice@gmail.com',
  'geemingss@gmail.com',
  'moses@horpal.com',
  'admin@horpal.com',
] as const;

export function isMasterAdminEmail(email?: string | null): boolean {
  if (!email) return false;
  return (MASTER_ADMIN_EMAILS as readonly string[]).includes(email.trim().toLowerCase());
}

export interface MasterAdminAuthResult {
  ok: boolean;
  admin?: SupabaseClient;
  user?: User;
  response?: NextResponse;
}

export async function requireMasterAdmin(
  request: Request
): Promise<MasterAdminAuthResult> {
  try {
    const admin = getServiceRoleClient();
    const authHeader = request.headers.get('authorization') || request.headers.get('Authorization') || '';
    const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';

    let user: User | null = null;
    if (token) {
      const { data, error } = await admin.auth.getUser(token);
      if (!error && data?.user) {
        user = data.user;
      }
    }

    if (!user) {
      try {
        user = await resolveAuthedUser(request, admin);
      } catch {
        user = null;
      }
    }

    if (!user) {
      return {
        ok: false,
        response: NextResponse.json({ success: false, error: 'Admin authorization required.' }, { status: 401 }),
      };
    }

    if (!isMasterAdminEmail(user.email)) {
      return {
        ok: false,
        response: NextResponse.json({ success: false, error: 'Forbidden: master admin only.' }, { status: 403 }),
      };
    }

    return { ok: true, admin, user };
  } catch (err: any) {
    return {
      ok: false,
      response: NextResponse.json(
        { success: false, error: err?.message || 'Admin auth failed.' },
        { status: 500 }
      ),
    };
  }
}
