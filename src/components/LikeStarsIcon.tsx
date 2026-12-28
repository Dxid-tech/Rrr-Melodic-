import React from 'react';
import { MelodicBrandMark } from './MelodicBrandMark';

export interface LikeStarsIconProps {
  className?: string;
  style?: React.CSSProperties;
  filled?: boolean;
  strokeWidth?: number;
}

export const LikeStarsIcon: React.FC<LikeStarsIconProps> = ({
  className = 'w-4 h-4',
  style,
}) => {
  return (
    <span
      className={`melodic-vinyl-badge !p-[1.5px] shrink-0 ${className}`}
      style={{
        background: 'transparent',
        boxShadow: 'none',
        filter: 'none',
        animation: 'none',
        ...style,
      }}
      aria-hidden="true"
    >
      <span
        className="melodic-vinyl-ring melodic-vinyl-ring-static"
        style={{ animation: 'none' }}
        aria-hidden="true"
      />
      <span className="melodic-vinyl-inner flex items-center justify-center">
        <MelodicBrandMark className="w-full h-full rounded-full pointer-events-none" />
      </span>
    </span>
  );
};
