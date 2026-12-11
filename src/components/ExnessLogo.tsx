import React from 'react';

export const PlatformMark: React.FC<{ className?: string }> = ({ className = 'w-9 h-7' }) => (
  <svg viewBox="0 0 64 38" fill="none" className={className} aria-hidden="true">
    <rect x="2" y="3" width="60" height="32" rx="7" fill="#111827" stroke="#F59E0B" strokeWidth="2.2" />
    <path
      d="M12 25V13L19.5 21L27 13V25"
      stroke="#FBBF24"
      strokeWidth="3.2"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
    <path
      d="M34 14H46M40 14V25"
      stroke="#38BDF8"
      strokeWidth="3.2"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
    <path
      d="M49 23L53 15L57 18"
      stroke="#34D399"
      strokeWidth="2.6"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </svg>
);

export const ExnessMark: React.FC<{ className?: string }> = ({ className = 'w-9 h-7' }) => (
  <svg viewBox="0 0 64 38" fill="none" className={className} aria-hidden="true">
    {/* Stylized Exness yellow EX mark */}
    <path
      d="M4 19C4 11 10.5 6 19 6C24.5 6 28.5 8.5 31 12.2L25.8 16.5C24.1 14 21.8 12.6 18.8 12.6C13.6 12.6 10.4 15.3 10.4 19C10.4 22.8 13.8 25.4 19.2 25.4C22.4 25.4 25 24 27 21.4L32.2 25.6C29 29.8 24.4 32 18.8 32C10.2 32 4 27 4 19Z"
      fill="#FFCF00"
    />
    <path
      d="M11 19.2H27.5"
      stroke="#FFCF00"
      strokeWidth="5.2"
      strokeLinecap="round"
    />
    <path
      d="M35.5 7.5L57.5 30.5M57.5 7.5L35.5 30.5"
      stroke="#FFCF00"
      strokeWidth="6"
      strokeLinecap="round"
    />
  </svg>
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
