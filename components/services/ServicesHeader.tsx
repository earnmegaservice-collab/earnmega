'use client';

import React from 'react';
import Link from 'next/link';
import { ArrowLeft, ArrowUpRight, Package } from 'lucide-react';
import { GlobalCurrencySwitcher } from '@/components/GlobalCurrencySwitcher';

export type Pillar4NavKey = 'services' | 'bundles' | 'bookings' | 'apply';

interface ServicesHeaderProps {
  active: Pillar4NavKey;
  user: any;
  ordersCount?: number;
  onOpenAuth?: () => void;
}

export function ServicesHeader({
  active,
  user,
  ordersCount = 0,
  onOpenAuth,
}: ServicesHeaderProps) {
  const navItems: Array<{
    key: Pillar4NavKey;
    label: string;
    href: string;
    external?: boolean;
  }> = [
    { key: 'services', label: 'Services', href: '/services' },
    { key: 'bundles', label: 'Power Bundles', href: '/services?tab=bundles' },
    {
      key: 'bookings',
      label: ordersCount > 0 ? `My Bookings (${ordersCount})` : 'My Bookings',
      href: '/services/bookings',
    },
    { key: 'apply', label: 'Work With HorPal', href: '/services/apply', external: true },
  ];

  return (
    <header className="sticky top-0 z-40 bg-[#050508]/90 backdrop-blur-2xl border-b border-[#E8BD54]/20">
      <div className="max-w-7xl mx-auto h-16 sm:h-20 px-4 sm:px-6 lg:px-8 flex items-center justify-between gap-3">
        {/* Left: Back to Hub + Brand */}
        <div className="flex items-center gap-3 min-w-0">
          <Link
            href="/"
            className="inline-flex items-center gap-1.5 min-h-[40px] px-3 rounded-full bg-white/5 hover:bg-white/10 border border-white/10 text-sm font-semibold text-zinc-200 transition shrink-0"
          >
            <ArrowLeft className="w-4 h-4" />
            <span className="hidden sm:inline">Hub</span>
          </Link>
          <Link href="/services" className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-[#F6E3A1] to-[#A8741A] flex items-center justify-center text-black font-black text-sm shrink-0">
              P4
            </div>
            <span className="font-bold text-base sm:text-lg tracking-tight text-[#F6E3A1] truncate">
              HorPal Services
            </span>
          </Link>
        </div>

        {/* Center: Desktop Nav */}
        <nav className="hidden lg:flex items-center gap-1.5" aria-label="Pillar 4 Navigation">
          {navItems.map((item) => {
            const isActive = active === item.key;
            if (item.key === 'apply') {
              return (
                <Link
                  key={item.key}
                  href={item.href}
                  className={`ml-2 inline-flex items-center gap-1.5 min-h-[44px] px-5 rounded-full text-sm font-bold border transition whitespace-nowrap ${
                    isActive
                      ? 'bg-[#E8BD54] text-black border-[#E8BD54]'
                      : 'bg-[#E8BD54]/12 hover:bg-[#E8BD54]/22 text-[#F6E3A1] border-[#E8BD54]/40'
                  }`}
                >
                  {item.label}
                  <ArrowUpRight className="w-4 h-4" />
                </Link>
              );
            }
            return (
              <Link
                key={item.key}
                href={item.href}
                className={`inline-flex items-center gap-1.5 min-h-[44px] px-4 rounded-full text-sm font-semibold transition whitespace-nowrap ${
                  isActive
                    ? 'bg-white/12 text-white'
                    : 'text-zinc-300 hover:text-white hover:bg-white/5'
                }`}
              >
                {item.key === 'bookings' && <Package className="w-4 h-4 text-[#E8BD54]" />}
                {item.label}
              </Link>
            );
          })}
        </nav>

        {/* Right: Currency + Auth */}
        <div className="flex items-center gap-2 shrink-0">
          <GlobalCurrencySwitcher compact />
          {!user && onOpenAuth && (
            <button
              type="button"
              onClick={onOpenAuth}
              className="min-h-[42px] px-4 rounded-full bg-gradient-to-r from-[#F6E3A1] to-[#E8BD54] text-black font-bold text-sm cursor-pointer whitespace-nowrap hover:brightness-105 transition"
            >
              Free Entry
            </button>
          )}
        </div>
      </div>

      {/* Mobile / Tablet Nav Strip */}
      <nav
        className="lg:hidden border-t border-white/10 px-4 py-2 flex items-center gap-2 overflow-x-auto no-scrollbar"
        aria-label="Mobile Pillar 4 Navigation"
      >
        {navItems.map((item) => {
          const isActive = active === item.key;
          if (item.key === 'apply') {
            return (
              <Link
                key={item.key}
                href={item.href}
                className={`inline-flex items-center gap-1 min-h-[40px] px-4 rounded-full text-sm font-bold border whitespace-nowrap shrink-0 ${
                  isActive
                    ? 'bg-[#E8BD54] text-black border-[#E8BD54]'
                    : 'bg-[#E8BD54]/12 text-[#F6E3A1] border-[#E8BD54]/40'
                }`}
              >
                {item.label}
                <ArrowUpRight className="w-3.5 h-3.5" />
              </Link>
            );
          }
          return (
            <Link
              key={item.key}
              href={item.href}
              className={`inline-flex items-center gap-1.5 min-h-[40px] px-4 rounded-full text-sm font-semibold whitespace-nowrap shrink-0 ${
                isActive
                  ? 'bg-white/15 text-white'
                  : 'bg-white/5 text-zinc-300'
              }`}
            >
              {item.label}
            </Link>
          );
        })}
      </nav>
    </header>
  );
}
