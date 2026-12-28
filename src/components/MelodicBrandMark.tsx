import React, { useEffect, useState } from 'react';
import melodicLogoHd from '../assets/images/melodic_logo_hd_1798055501443.jpg';
import melodicLogoMini from '../assets/images/melodic_logo_mini_1798055501369.jpg';

export const MELODIC_LOGO_HD = melodicLogoHd;
export const MELODIC_LOGO_MINI = melodicLogoMini;

const transparentCache: Partial<Record<'mini' | 'hd', string>> = {};
const inflightProcessing: Partial<Record<'mini' | 'hd', Promise<string>>> = {};

function stripDarkBackground(src: string, variant: 'mini' | 'hd'): Promise<string> {
  const cached = transparentCache[variant];
  if (cached) return Promise.resolve(cached);
  const existing = inflightProcessing[variant];
  if (existing) return existing;

  const job = new Promise<string>((resolve) => {
    if (typeof window === 'undefined' || typeof document === 'undefined') {
      resolve(src);
      return;
    }
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      try {
        const w = img.naturalWidth || img.width;
        const h = img.naturalHeight || img.height;
        if (!w || !h) {
          resolve(src);
          return;
        }
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d', { willReadFrequently: true });
        if (!ctx) {
          resolve(src);
          return;
        }
        ctx.drawImage(img, 0, 0, w, h);
        const imageData = ctx.getImageData(0, 0, w, h);
        const data = imageData.data;

        const lowCut = 20;
        const highCut = 64;
        const span = highCut - lowCut;

        for (let i = 0; i < data.length; i += 4) {
          const r = data[i];
          const g = data[i + 1];
          const b = data[i + 2];
          const maxC = r > g ? (r > b ? r : b) : g > b ? g : b;

          if (maxC <= lowCut) {
            data[i + 3] = 0;
          } else if (maxC < highCut) {
            const t = (maxC - lowCut) / span;
            const smoothAlpha = t * t * (3 - 2 * t);
            data[i + 3] = Math.round(smoothAlpha * data[i + 3]);
            // Un-premultiply anti-aliased edge against black background to prevent dark halo
            const boost = 1 / Math.max(0.32, smoothAlpha);
            data[i] = Math.min(255, Math.round(r * boost));
            data[i + 1] = Math.min(255, Math.round(g * boost));
            data[i + 2] = Math.min(255, Math.round(b * boost));
          }
        }

        ctx.putImageData(imageData, 0, 0);
        const outUrl = canvas.toDataURL('image/png');
        transparentCache[variant] = outUrl;
        resolve(outUrl);
      } catch {
        resolve(src);
      }
    };
    img.onerror = () => resolve(src);
    img.src = src;
  });

  inflightProcessing[variant] = job;
  return job;
}

interface MelodicBrandMarkProps {
  className?: string;
  variant?: 'mini' | 'hd';
  alt?: string;
  removeBlackBg?: boolean;
}

export const MelodicBrandMark: React.FC<MelodicBrandMarkProps> = ({
  className = 'w-9 h-9 rounded-xl',
  variant = 'mini',
  alt = 'Melodic',
  removeBlackBg = true,
}) => {
  const rawSrc = variant === 'hd' ? MELODIC_LOGO_HD : MELODIC_LOGO_MINI;
  const [resolvedSrc, setResolvedSrc] = useState<string>(
    () => (removeBlackBg ? transparentCache[variant] || rawSrc : rawSrc)
  );

  useEffect(() => {
    if (!removeBlackBg) {
      setResolvedSrc(rawSrc);
      return;
    }
    const cached = transparentCache[variant];
    if (cached) {
      setResolvedSrc(cached);
      return;
    }
    let cancelled = false;
    void stripDarkBackground(rawSrc, variant).then((cleanSrc) => {
      if (!cancelled) setResolvedSrc(cleanSrc);
    });
    return () => {
      cancelled = true;
    };
  }, [rawSrc, removeBlackBg, variant]);

  return (
    <img
      src={resolvedSrc}
      alt={alt}
      referrerPolicy="no-referrer"
      decoding="async"
      draggable={false}
      className={`object-cover select-none ${className}`}
    />
  );
};
