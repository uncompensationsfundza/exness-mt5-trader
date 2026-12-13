import React, { useId } from 'react';

/**
 * Gorgeous bespoke universal multi-broker algorithmic trading crest.
 * Uses scoped gradient IDs via React useId() so multiple sizes render cleanly on one page.
 */
export const UniversalBotMark: React.FC<{ className?: string }> = ({ className = 'w-12 h-12' }) => {
  const uid = useId().replace(/:/g, '');
  const shieldBg = `ubm-bg-${uid}`;
  const bezelGrad = `ubm-bezel-${uid}`;
  const arcGrad = `ubm-arc-${uid}`;
  const goldCandle = `ubm-gold-${uid}`;
  const emeraldCandle = `ubm-emerald-${uid}`;
  const cyanCandle = `ubm-cyan-${uid}`;
  const pulseGrad = `ubm-pulse-${uid}`;
  const sheenGrad = `ubm-sheen-${uid}`;

  return (
    <svg viewBox="0 0 64 64" fill="none" className={className} aria-hidden="true">
      <defs>
        <linearGradient id={shieldBg} x1="8" y1="6" x2="56" y2="58" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#162542" />
          <stop offset="55%" stopColor="#0D172B" />
          <stop offset="100%" stopColor="#070D19" />
        </linearGradient>

        <linearGradient id={bezelGrad} x1="6" y1="6" x2="58" y2="58" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#FDE68A" />
          <stop offset="38%" stopColor="#F59E0B" />
          <stop offset="70%" stopColor="#38BDF8" />
          <stop offset="100%" stopColor="#10B981" />
        </linearGradient>

        <linearGradient id={arcGrad} x1="12" y1="14" x2="52" y2="50" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#38BDF8" stopOpacity="0.9" />
          <stop offset="50%" stopColor="#FBBF24" stopOpacity="0.95" />
          <stop offset="100%" stopColor="#10B981" stopOpacity="0.9" />
        </linearGradient>

        <linearGradient id={cyanCandle} x1="20" y1="26" x2="20" y2="43" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#7DD3FC" />
          <stop offset="100%" stopColor="#0284C7" />
        </linearGradient>

        <linearGradient id={emeraldCandle} x1="32" y1="20" x2="32" y2="42" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#6EE7B7" />
          <stop offset="100%" stopColor="#059669" />
        </linearGradient>

        <linearGradient id={goldCandle} x1="44" y1="15" x2="44" y2="38" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#FEF08A" />
          <stop offset="50%" stopColor="#FBBF24" />
          <stop offset="100%" stopColor="#D97706" />
        </linearGradient>

        <linearGradient id={pulseGrad} x1="14" y1="45" x2="51" y2="16" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#38BDF8" />
          <stop offset="52%" stopColor="#FDE047" />
          <stop offset="100%" stopColor="#FFFFFF" />
        </linearGradient>

        <linearGradient id={sheenGrad} x1="32" y1="5" x2="32" y2="30" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#FFFFFF" stopOpacity="0.18" />
          <stop offset="100%" stopColor="#FFFFFF" stopOpacity="0" />
        </linearGradient>
      </defs>

      {/* Outer octagonal crest frame */}
      <path
        d="M21 5.5H43L58.5 21V43L43 58.5H21L5.5 43V21L21 5.5Z"
        fill={`url(#${shieldBg})`}
        stroke={`url(#${bezelGrad})`}
        strokeWidth="2.4"
        strokeLinejoin="round"
      />

      {/* Subtle inner facet border & top glass sheen */}
      <path
        d="M22.2 8.5H41.8L55.5 22.2V41.8L41.8 55.5H22.2L8.5 41.8V22.2L22.2 8.5Z"
        stroke="#94A3B8"
        strokeOpacity="0.18"
        strokeWidth="1"
        strokeLinejoin="round"
      />
      <path
        d="M21.5 6.8H42.5L56.8 21.2L56.8 27C44 22.5 20 22.5 7.2 27V21.2L21.5 6.8Z"
        fill={`url(#${sheenGrad})`}
      />

      {/* Multi-broker orbital ring */}
      <circle
        cx="32"
        cy="32"
        r="20.5"
        stroke={`url(#${arcGrad})`}
        strokeWidth="1.25"
        strokeOpacity="0.45"
        strokeDasharray="6 4"
      />

      {/* Precision Candlesticks (FX · Gold · Crypto) */}
      {/* Candle 1: Cyan */}
      <line x1="20" y1="24" x2="20" y2="46" stroke="#7DD3FC" strokeWidth="1.8" strokeLinecap="round" />
      <rect x="17.2" y="29" width="5.6" height="12.5" rx="1.6" fill={`url(#${cyanCandle})`} />

      {/* Candle 2: Emerald */}
      <line x1="32" y1="19" x2="32" y2="45" stroke="#6EE7B7" strokeWidth="1.8" strokeLinecap="round" />
      <rect x="29.2" y="23.5" width="5.6" height="15" rx="1.6" fill={`url(#${emeraldCandle})`} />

      {/* Candle 3: Sovereign Gold */}
      <line x1="44" y1="14.5" x2="44" y2="40" stroke="#FDE047" strokeWidth="1.8" strokeLinecap="round" />
      <rect x="41.2" y="18.5" width="5.6" height="14.5" rx="1.6" fill={`url(#${goldCandle})`} />

      {/* Sweeping Breakout Pulse & Apex Arrow */}
      <path
        d="M13.5 44.5L24.5 34.5L32.5 38L49.5 18.5"
        stroke={`url(#${pulseGrad})`}
        strokeWidth="2.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M42.5 18.2L50.2 17.8L49.6 25.4"
        stroke="#FEF08A"
        strokeWidth="2.6"
        strokeLinecap="round"
        strokeLinejoin="round"
      />

      {/* Core node accent */}
      <circle cx="13.5" cy="44.5" r="2.2" fill="#38BDF8" />
      <circle cx="32.5" cy="38" r="2" fill="#FDE047" />
    </svg>
  );
};

export const PlatformMark: React.FC<{ className?: string }> = ({ className = 'w-9 h-7' }) => (
  <UniversalBotMark className={className} />
);

export const ExnessMark: React.FC<{ className?: string }> = ({ className = 'w-9 h-7' }) => (
  <UniversalBotMark className={className} />
);

export const GoldBarsIcon: React.FC<{ className?: string }> = ({ className = 'w-6 h-5' }) => (
  <svg viewBox="0 0 36 26" fill="none" className={className} aria-hidden="true">
    {/* Bottom left gold bar */}
    <path d="M2 23L5.5 15H16.5L19 23H2Z" fill="url(#goldGrad1)" stroke="#92600A" strokeWidth="0.9" />
    <path d="M5.5 15L7 12.5H15L16.5 15H5.5Z" fill="#FDE047" />
    {/* Bottom right gold bar */}
    <path d="M17 23L20.5 15H31.5L34 23H17Z" fill="url(#goldGrad1)" stroke="#92600A" strokeWidth="0.9" />
    <path d="M20.5 15L22 12.5H30L31.5 15H20.5Z" fill="#FDE047" />
    {/* Top center gold bar */}
    <path d="M9.5 13.5L13 5.5H24L26.5 13.5H9.5Z" fill="url(#goldGrad2)" stroke="#92600A" strokeWidth="0.9" />
    <path d="M13 5.5L14.5 3H22.5L24 5.5H13Z" fill="#FEF08A" />
    <defs>
      <linearGradient id="goldGrad1" x1="2" y1="15" x2="19" y2="23" gradientUnits="userSpaceOnUse">
        <stop stopColor="#FACC15" />
        <stop offset="1" stopColor="#CA8A04" />
      </linearGradient>
      <linearGradient id="goldGrad2" x1="9.5" y1="5.5" x2="26.5" y2="13.5" gradientUnits="userSpaceOnUse">
        <stop stopColor="#FDE047" />
        <stop offset="1" stopColor="#D97706" />
      </linearGradient>
    </defs>
  </svg>
);
