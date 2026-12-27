import React, { useId } from 'react';

interface SolanaLogoProps {
  className?: string;
  size?: number;
  /** Optional variant: 'mark' renders the bare Solana emblem, 'badge' wraps it in a crisp dark circular coin backing. */
  variant?: 'mark' | 'badge';
}

export const SolanaLogo: React.FC<SolanaLogoProps> = ({
  className = 'w-4 h-4',
  size,
  variant = 'mark',
}) => {
  const reactId = useId();
  const gradId = `sol-brand-grad-${reactId.replace(/:/g, '')}`;
  const style = size ? { width: size, height: size } : undefined;

  const mark = (
    <svg
      viewBox="0 0 397.7 311.7"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      preserveAspectRatio="xMidYMid meet"
      className={variant === 'badge' ? 'w-[60%] h-[60%] block' : `${className} block shrink-0`}
      style={variant === 'badge' ? undefined : style}
      aria-hidden="true"
    >
      <defs>
        <linearGradient
          id={gradId}
          x1="360.8791"
          y1="351.4553"
          x2="141.213"
          y2="-69.2936"
          gradientTransform="matrix(1 0 0 -1 0 314)"
          gradientUnits="userSpaceOnUse"
        >
          <stop offset="0" stopColor="#00FFA3" />
          <stop offset="1" stopColor="#DC1FFF" />
        </linearGradient>
      </defs>
      <path
        fill={`url(#${gradId})`}
        d="M64.6,237.9c2.4-2.4,5.7-3.8,9.2-3.8h317.4c5.8,0,8.7,7,4.6,11.1l-62.7,62.7c-2.4,2.4-5.7,3.8-9.2,3.8H6.5c-5.8,0-8.7-7-4.6-11.1L64.6,237.9z"
      />
      <path
        fill={`url(#${gradId})`}
        d="M64.6,3.8C67.1,1.4,70.4,0,73.8,0h317.4c5.8,0,8.7,7,4.6,11.1l-62.7,62.7c-2.4,2.4-5.7,3.8-9.2,3.8H6.5c-5.8,0-8.7-7-4.6-11.1L64.6,3.8z"
      />
      <path
        fill={`url(#${gradId})`}
        d="M333.1,120.1c-2.4-2.4-5.7-3.8-9.2-3.8H6.5c-5.8,0-8.7,7-4.6,11.1l62.7,62.7c2.4,2.4,5.7,3.8,9.2,3.8h317.4c5.8,0,8.7-7,4.6-11.1L333.1,120.1z"
      />
    </svg>
  );

  if (variant === 'badge') {
    return (
      <span
        className={`inline-flex items-center justify-center rounded-full bg-[#090B0E] border border-[#263042] shrink-0 ${className}`}
        style={style}
      >
        {mark}
      </span>
    );
  }

  return mark;
};
