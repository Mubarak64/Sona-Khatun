import React from 'react';
import type { SiteSettings } from '../types/domain';

export function BrandMark({
  settings,
  compact = false,
  subtitle,
}: {
  settings?: Partial<SiteSettings>;
  compact?: boolean;
  subtitle?: string;
}) {
  const name = (settings?.siteName || 'NEXSCAN PRO').trim() || 'NEXSCAN PRO';
  const customLogo = (settings?.logoUrl || '').trim();
  const safeCustomLogo =
    customLogo.startsWith('https://') || customLogo.startsWith('http://') || customLogo.startsWith('/');

  return (
    <div className="inline-flex items-center gap-2.5 min-w-0 shrink-0">
      {safeCustomLogo ? (
        <img
          src={customLogo}
          alt={name}
          className="w-8 h-8 rounded-lg object-cover border border-slate-700/70 shrink-0"
        />
      ) : (
        <svg
          width="32"
          height="32"
          viewBox="0 0 36 36"
          fill="none"
          xmlns="http://www.w3.org/2000/svg"
          aria-hidden="true"
          className="shrink-0"
        >
          <defs>
            <linearGradient id="nxpHexGrad" x1="4" y1="3" x2="32" y2="33" gradientUnits="userSpaceOnUse">
              <stop offset="0%" stopColor="#246BFE" />
              <stop offset="100%" stopColor="#00D9FF" />
            </linearGradient>
          </defs>
          <rect width="36" height="36" rx="9" fill="#101827" stroke="url(#nxpHexGrad)" strokeWidth="1.5" />
          <path
            d="M18 6.5L27.5 12V24L18 29.5L8.5 24V12L18 6.5Z"
            stroke="url(#nxpHexGrad)"
            strokeWidth="1.75"
            strokeLinejoin="round"
          />
          <path
            d="M12.5 21.5V14.5L23.5 21.5V14.5"
            stroke="#FFFFFF"
            strokeWidth="1.9"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <circle cx="23.5" cy="14.5" r="1.75" fill="#00D9FF" />
        </svg>
      )}
      <div className="min-w-0 leading-tight text-left">
        <span className="block font-bold tracking-tight text-slate-900 dark:text-white whitespace-nowrap font-['Plus_Jakarta_Sans'] text-base">
          {name}
        </span>
        {!compact && subtitle && (
          <span className="block text-[11px] font-medium text-[#246BFE] dark:text-[#00D9FF] truncate">
            {subtitle}
          </span>
        )}
      </div>
    </div>
  );
}
