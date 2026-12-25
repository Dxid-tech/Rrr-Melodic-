import React from 'react';
import { ShoppingBag } from 'lucide-react';
import { isAndroidApkRuntime, openExternalUrl } from './androidBridge';
import type { Track } from '../types';

export interface StoreLinkItem {
  id: 'beatport' | 'amazon' | 'discogs';
  label: string;
  url: string;
}

const NOISE_TAG_REGEX =
  /\s*[\(\[](?:official\s*(?:music\s*)?video|official\s*audio|lyric(?:s)?\s*video|audio|video\s*oficial|hd|4k|hq|visualizer|feat\.[^)\]]*)[\)\]]/gi;

function cleanQueryPart(raw: string | undefined): string {
  return String(raw || '')
    .replace(/\s*-\s*topic\s*$/i, '')
    .replace(NOISE_TAG_REGEX, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function buildTrackStoreLinks(track: Track, es: boolean): StoreLinkItem[] {
  const artist = cleanQueryPart(track.artist);
  let title = cleanQueryPart(track.title);
  if (artist && title) {
    const lowerArtist = artist.toLowerCase();
    const lowerTitle = title.toLowerCase();
    if (lowerTitle.startsWith(`${lowerArtist} - `)) {
      title = title.slice(artist.length + 3).trim();
    } else if (lowerTitle.startsWith(`${lowerArtist} – `)) {
      title = title.slice(artist.length + 3).trim();
    }
  }
  const query = [artist, title].filter(Boolean).join(' ').replace(/\s+/g, ' ').trim() || title || artist;
  const encoded = encodeURIComponent(query);
  const amazonHost = es ? 'www.amazon.es' : 'www.amazon.com';

  return [
    {
      id: 'beatport',
      label: 'Beatport',
      url: `https://www.beatport.com/search?q=${encoded}`,
    },
    {
      id: 'amazon',
      label: 'Amazon',
      url: `https://${amazonHost}/s?k=${encoded}&i=digital-music`,
    },
    {
      id: 'discogs',
      label: 'Discogs',
      url: `https://www.discogs.com/search/?q=${encoded}&type=all`,
    },
  ];
}

const BeatportIcon: React.FC<{ className?: string }> = ({ className = 'w-4 h-4' }) => (
  <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
    <path
      d="M5.5 13.5V10.5C5.5 6.91 8.41 4 12 4C15.59 4 18.5 6.91 18.5 10.5V13.5"
      stroke="#01FF95"
      strokeWidth="2.1"
      strokeLinecap="round"
    />
    <rect x="3.5" y="12.5" width="3.5" height="6.5" rx="1.75" fill="#01FF95" />
    <circle cx="15" cy="15.5" r="3.2" stroke="#01FF95" strokeWidth="2.1" />
    <path d="M11.8 9.2V15.5" stroke="#01FF95" strokeWidth="2.1" strokeLinecap="round" />
  </svg>
);

const AmazonIcon: React.FC<{ className?: string }> = ({ className = 'w-4 h-4' }) => (
  <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
    <path
      d="M8.6 9.2C8.9 7.9 10.2 7.1 12.1 7.1C14.3 7.1 15.5 8.1 15.5 10.1V14.3C15.5 14.9 15.7 15.4 16 15.8"
      stroke="#FFFFFF"
      strokeWidth="2"
      strokeLinecap="round"
    />
    <path
      d="M15.4 11.4C13.7 11.2 10.2 11.1 9 12.5C8.1 13.6 8.8 15.3 10.7 15.3C12.4 15.3 13.9 14.4 15.4 13"
      stroke="#FFFFFF"
      strokeWidth="1.9"
      strokeLinecap="round"
    />
    <path
      d="M4.5 17.5C8.7 20.3 15.2 20.3 19.3 17.7"
      stroke="#FF9900"
      strokeWidth="2.1"
      strokeLinecap="round"
    />
    <path
      d="M17.2 16.6L20 17.3L18.9 20"
      stroke="#FF9900"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </svg>
);

const DiscogsIcon: React.FC<{ className?: string }> = ({ className = 'w-4 h-4' }) => (
  <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
    <circle cx="12" cy="12" r="9" stroke="#E4E4E7" strokeWidth="1.9" />
    <path d="M7.1 8.5C8.1 7.2 9.8 6.4 12 6.4" stroke="#A1A1AA" strokeWidth="1.5" strokeLinecap="round" />
    <path d="M16.9 15.5C15.9 16.8 14.2 17.6 12 17.6" stroke="#A1A1AA" strokeWidth="1.5" strokeLinecap="round" />
    <circle cx="12" cy="12" r="3.2" fill="#38BDF8" fillOpacity="0.22" stroke="#38BDF8" strokeWidth="1.7" />
    <circle cx="12" cy="12" r="1.1" fill="#FFFFFF" />
  </svg>
);

function renderStoreIcon(id: StoreLinkItem['id']) {
  if (id === 'beatport') return <BeatportIcon className="w-4 h-4 shrink-0" />;
  if (id === 'amazon') return <AmazonIcon className="w-4 h-4 shrink-0" />;
  return <DiscogsIcon className="w-4 h-4 shrink-0" />;
}

interface TrackStoreLinksProps {
  track: Track;
  es: boolean;
  onOpened?: () => void;
  className?: string;
  compact?: boolean;
}

export const TrackStoreLinks: React.FC<TrackStoreLinksProps> = ({
  track,
  es,
  onOpened,
  className = '',
  compact = false,
}) => {
  const links = buildTrackStoreLinks(track, es);

  const handleClick = (e: React.MouseEvent<HTMLAnchorElement>, url: string) => {
    if (isAndroidApkRuntime()) {
      e.preventDefault();
      openExternalUrl(url).catch(() => {
        // Fallback silently if no external handler is available on device
      });
    }
    onOpened?.();
  };

  return (
    <div className={`${compact ? 'space-y-1.5' : 'space-y-2'} ${className}`}>
      {!compact && (
        <div className="flex items-center gap-2 px-1">
          <ShoppingBag className="w-4 h-4 shrink-0 mix-neon-icon" strokeWidth={2} />
          <p className="text-[11px] font-semibold uppercase tracking-wider text-zinc-300">
            {es ? 'Comprar en tiendas' : 'Buy on stores'}
          </p>
        </div>
      )}
      <div className="grid grid-cols-3 gap-1.5 sm:gap-2">
        {links.map((item) => (
          <a
            key={item.id}
            href={item.url}
            target="_blank"
            rel="noopener noreferrer"
            onClick={(e) => handleClick(e, item.url)}
            className={`mix-neon-chip ${
              compact ? 'min-h-[38px] rounded-full px-2' : 'min-h-[42px] rounded-xl px-2.5'
            } flex items-center justify-center gap-1.5 text-[11px] sm:text-xs font-semibold text-white transition-transform active:scale-95 no-underline whitespace-nowrap`}
            aria-label={`${es ? 'Buscar y comprar en' : 'Search and buy on'} ${item.label}`}
            title={`${es ? 'Buscar en' : 'Search on'} ${item.label}`}
          >
            {renderStoreIcon(item.id)}
            <span>{item.label}</span>
          </a>
        ))}
      </div>
    </div>
  );
};
