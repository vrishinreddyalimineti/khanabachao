import React from 'react';

export default function KhanaBachaoLogo({ size = 38, showText = true, subtitle = 'Smarter Stock. Less Waste.' }) {
  return (
    <div className="inline-flex items-center gap-2.5 select-none">
      <svg
        width={size}
        height={size}
        viewBox="0 0 64 64"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        className="shrink-0"
        aria-label="KhanaBachao Logo"
      >
        <rect width="64" height="64" rx="16" fill="#191919" />
        <rect x="2" y="2" width="60" height="60" rx="14" stroke="#D6B77B" strokeOpacity="0.45" strokeWidth="1.5" />
        <path
          d="M23 22V18C23 13.03 27.03 9 32 9C36.97 9 41 13.03 41 18V22"
          stroke="#D6B77B"
          strokeWidth="3"
          strokeLinecap="round"
        />
        <rect x="14" y="21" width="36" height="33" rx="6" fill="#242424" stroke="#D6B77B" strokeWidth="2.6" />
        <path
          d="M24 29V46M24 38L34.5 29M28.5 34.5L36 46"
          stroke="#D6B77B"
          strokeWidth="3.2"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <path d="M39 45C44.5 45 48 40.5 48 34.5C42.5 34.5 38.5 38 39 45Z" fill="#D6B77B" />
        <path d="M39.5 44.5C41.5 41.5 44 39 46.5 36.5" stroke="#191919" strokeWidth="1.4" strokeLinecap="round" />
      </svg>
      {showText && (
        <div className="min-w-0 leading-tight">
          <div className="text-base font-extrabold tracking-tight text-cream">
            Khana<span className="text-gold">Bachao</span>
          </div>
          {subtitle && (
            <div className="truncate text-[10px] font-medium text-muted">{subtitle}</div>
          )}
        </div>
      )}
    </div>
  );
}
