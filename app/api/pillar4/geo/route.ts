import { NextResponse } from 'next/server';
import { getInitialPillar4GeoFromHeaders } from '@/lib/geo';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

export async function GET(request: Request) {
  const geo = getInitialPillar4GeoFromHeaders(request.headers);
  return NextResponse.json(
    {
      success: true,
      geo,
    },
    { headers: { 'Cache-Control': 'no-store' } }
  );
}
