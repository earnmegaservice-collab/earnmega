import { NextResponse } from 'next/server';
import { fetchServerFxRates } from '@/lib/currency/globalFx';

export const revalidate = 21600; // 6 hours

export async function GET() {
  const { rates, source, updatedAt } = await fetchServerFxRates();
  return NextResponse.json(
    {
      success: true,
      base: 'GHS',
      source,
      updatedAt,
      rates,
    },
    {
      status: 200,
      headers: {
        'Cache-Control': 'public, s-maxage=21600, stale-while-revalidate=3600',
      },
    }
  );
}
