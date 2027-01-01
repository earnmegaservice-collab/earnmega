'use client';

import React, { useEffect, useState } from 'react';
import { VolumeX } from 'lucide-react';

export function formatMuteRemaining(mutedUntil?: string | null): string | null {
  if (!mutedUntil) return null;
  const ms = new Date(mutedUntil).getTime() - Date.now();
  if (!Number.isFinite(ms) || ms <= 0) return null;
  const totalMinutes = Math.ceil(ms / 60000);
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  if (hours > 0) return `${hours}h ${minutes}m left`;
  return `${minutes}m left`;
}

export function MutedCountdownBanner({ mutedUntil }: { mutedUntil?: string | null }) {
  const [label, setLabel] = useState<string | null>(() => formatMuteRemaining(mutedUntil));

  useEffect(() => {
    setLabel(formatMuteRemaining(mutedUntil));
    if (!mutedUntil) return;
    const id = setInterval(() => {
      setLabel(formatMuteRemaining(mutedUntil));
    }, 30_000);
    return () => clearInterval(id);
  }, [mutedUntil]);

  if (!label) return null;

  return (
    <div className="mx-2 mb-2 rounded-xl border border-purple-500/50 bg-purple-950/60 px-3 py-2 flex items-center gap-2 text-xs text-purple-100">
      <VolumeX className="w-4 h-4 text-purple-300 shrink-0" />
      <span>
        <strong>You are temporarily muted</strong> ({label}) and cannot send messages or post statuses right now.
      </span>
    </div>
  );
}

export default MutedCountdownBanner;
