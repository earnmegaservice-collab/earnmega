import { supabase } from './supabase';

function isMultipartOrBinaryBody(body: BodyInit | null | undefined): boolean {
  if (!body) return false;
  if (typeof FormData !== 'undefined' && body instanceof FormData) return true;
  if (typeof Blob !== 'undefined' && body instanceof Blob) return true;
  if (typeof URLSearchParams !== 'undefined' && body instanceof URLSearchParams) return true;
  if (body instanceof ArrayBuffer || ArrayBuffer.isView(body)) return true;
  return false;
}

/** fetch() that carries the signed-in user's access token, so API routes can identify the caller. */
export async function authFetch(input: string, init: RequestInit = {}): Promise<Response> {
  const { data } = await supabase.auth.getSession();
  const headers = new Headers(init.headers || {});
  if (!headers.has('Content-Type') && init.body && !isMultipartOrBinaryBody(init.body)) {
    headers.set('Content-Type', 'application/json');
  }
  if (data?.session?.access_token) {
    headers.set('Authorization', `Bearer ${data.session.access_token}`);
  }
  return fetch(input, { ...init, headers, cache: 'no-store' });
}
