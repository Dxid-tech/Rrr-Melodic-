import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  BadgeCheck,
  Bell,
  BellRing,
  Disc3,
  ListMusic,
  Loader2,
  MoreVertical,
  Play,
  Plus,
  Radio,
  Shuffle,
  User,
  Users,
  X,
} from 'lucide-react';
import { CoverArt } from './CoverArt';
import { formatTime } from '../lib/importers';
import { safeApiFetchJson } from '../lib/directResolver';
import { createTapAndLongPressHandlers } from '../lib/touchGuard';
import { resolveLanguage } from '../i18n';
import type {
  Language,
  RemoteCollection,
  Track,
  YouTubeArtistCollectionItem,
  YouTubeArtistFocusResponse,
  YouTubeArtistTabId,
} from '../types';

export interface ArtistFocusSeed {
  id?: string;
  title: string;
  subtitle?: string;
  cover?: string;
}

interface ArtistFocusViewProps {
  artist: ArtistFocusSeed | null;
  lang: Language;
  accentColor: string;
  currentTrackId?: string;
  subscribedIds: Set<string>;
  onToggleSubscribe: (item: RemoteCollection) => void;
  onPlayQueue: (tracks: Track[], index: number) => void;
  onOpenContext: (track: Track) => void;
  onStartRadio: (track: Track) => void;
  onSaveAsPlaylist?: (name: string, desc: string, tracks: Track[]) => void;
  onToast?: (msg: string) => void;
  onClose: () => void;
}

const TABS: YouTubeArtistTabId[] = ['artist', 'albums', 'playlists'];

interface InlineCollectionState {
  item: YouTubeArtistCollectionItem;
  loading: boolean;
  tracks: Track[];
  error: string | null;
}

export const ArtistFocusView: React.FC<ArtistFocusViewProps> = ({
  artist,
  lang,
  accentColor,
  currentTrackId,
  subscribedIds,
  onToggleSubscribe,
  onPlayQueue,
  onOpenContext,
  onStartRadio,
  onSaveAsPlaylist,
  onToast,
  onClose,
}) => {
  const es = resolveLanguage(lang) === 'es';
  const [stack, setStack] = useState<ArtistFocusSeed[]>([]);
  const [activeTab, setActiveTab] = useState<YouTubeArtistTabId>('artist');
  const [albumFilter, setAlbumFilter] = useState<'all' | 'albums' | 'singles'>('all');
  const [data, setData] = useState<YouTubeArtistFocusResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [bioExpanded, setBioExpanded] = useState(false);
  const [inlineCollection, setInlineCollection] = useState<InlineCollectionState | null>(null);

  // Swipe gesture state (GPU translate3d tracking)
  const pagerRef = useRef<HTMLDivElement | null>(null);
  const touchRef = useRef<{
    startX: number;
    startY: number;
    startTime: number;
    locked: 'h' | 'v' | null;
    ignored: boolean;
  } | null>(null);
  const [dragOffsetPx, setDragOffsetPx] = useState(0);
  const [isDragging, setIsDragging] = useState(false);

  const currentSeed = stack.length > 0 ? stack[stack.length - 1] : null;
  const activeTabIdx = Math.max(0, TABS.indexOf(activeTab));

  // Sync stack whenever caller opens a new artist
  useEffect(() => {
    if (!artist) {
      setStack([]);
      setData(null);
      setError(null);
      setInlineCollection(null);
      setActiveTab('artist');
      setAlbumFilter('all');
      setBioExpanded(false);
      return;
    }
    setStack([artist]);
    setInlineCollection(null);
    setActiveTab('artist');
    setAlbumFilter('all');
    setBioExpanded(false);
  }, [artist]);

  // Fetch YouTube Music artist focus profile whenever active seed changes
  useEffect(() => {
    if (!currentSeed) return;
    let cancelled = false;
    setLoading(true);
    setError(null);
    setData(null);
    setBioExpanded(false);

    const params = new URLSearchParams();
    if (currentSeed.id && /^UC[\w-]{20,26}$/.test(currentSeed.id)) {
      params.set('id', currentSeed.id);
    }
    if (currentSeed.title) {
      params.set('q', currentSeed.title);
    }

    safeApiFetchJson<YouTubeArtistFocusResponse>(`/api/yt-artist?${params.toString()}`, {
      timeoutMs: 14000,
    })
      .then((res) => {
        if (cancelled) return;
        if (!res || !res.artist) {
          setError(
            es
              ? 'No se pudo cargar el perfil del artista desde YouTube Music.'
              : 'Could not load artist profile from YouTube Music.'
          );
          setData(null);
          return;
        }
        setData(res);
      })
      .catch(() => {
        if (cancelled) return;
        setError(
          es
            ? 'Error de conexión al consultar YouTube Music.'
            : 'Connection error while loading YouTube Music.'
        );
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [currentSeed, es]);

  const handleBack = useCallback(() => {
    if (inlineCollection) {
      setInlineCollection(null);
      return;
    }
    if (stack.length > 1) {
      setStack((prev) => prev.slice(0, -1));
      setActiveTab('artist');
      setAlbumFilter('all');
      return;
    }
    onClose();
  }, [inlineCollection, onClose, stack.length]);

  // Keyboard navigation (Escape back, Left/Right tab switch)
  useEffect(() => {
    if (!currentSeed) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        handleBack();
      } else if (!inlineCollection && e.key === 'ArrowRight') {
        const next = Math.min(TABS.length - 1, activeTabIdx + 1);
        setActiveTab(TABS[next]);
      } else if (!inlineCollection && e.key === 'ArrowLeft') {
        const prev = Math.max(0, activeTabIdx - 1);
        setActiveTab(TABS[prev]);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [activeTabIdx, currentSeed, handleBack, inlineCollection]);

  const handleOpenInlineCollection = useCallback(
    async (item: YouTubeArtistCollectionItem) => {
      if (item.kind === 'artist') {
        setInlineCollection(null);
        setActiveTab('artist');
        setAlbumFilter('all');
        setStack((prev) => [
          ...prev,
          { id: item.id, title: item.title, subtitle: item.subtitle, cover: item.cover },
        ]);
        return;
      }
      setInlineCollection({ item, loading: true, tracks: [], error: null });
      try {
        const res = await safeApiFetchJson<{ tracks?: Track[] }>(
          `/api/playlist?listId=${encodeURIComponent(item.id)}`,
          { timeoutMs: 15000 }
        );
        const tracks = (res?.tracks || []).filter((t) => Boolean(t?.id));
        if (!tracks.length) {
          setInlineCollection({
            item,
            loading: false,
            tracks: [],
            error: es ? 'No se encontraron pistas en esta colección.' : 'No tracks found in this collection.',
          });
          return;
        }
        setInlineCollection({ item, loading: false, tracks, error: null });
      } catch {
        setInlineCollection({
          item,
          loading: false,
          tracks: [],
          error: es ? 'No se pudo cargar la colección.' : 'Could not load this collection.',
        });
      }
    },
    [es]
  );

  // Touch swipe handlers for Namida-style horizontal paging
  const handleTouchStart = useCallback((e: React.TouchEvent<HTMLDivElement>) => {
    if (e.touches.length !== 1) return;
    const target = e.target as HTMLElement | null;
    const insideHorizontalShelf = Boolean(target?.closest('[data-horizontal-scroll="true"]'));
    touchRef.current = {
      startX: e.touches[0].clientX,
      startY: e.touches[0].clientY,
      startTime: Date.now(),
      locked: null,
      ignored: insideHorizontalShelf,
    };
    setIsDragging(false);
    setDragOffsetPx(0);
  }, []);

  const handleTouchMove = useCallback(
    (e: React.TouchEvent<HTMLDivElement>) => {
      const state = touchRef.current;
      if (!state || state.ignored || e.touches.length !== 1) return;
      const dx = e.touches[0].clientX - state.startX;
      const dy = e.touches[0].clientY - state.startY;
      if (!state.locked) {
        if (Math.abs(dx) < 10 && Math.abs(dy) < 10) return;
        if (Math.abs(dx) > Math.abs(dy) * 1.15) {
          state.locked = 'h';
          setIsDragging(true);
        } else {
          state.locked = 'v';
          return;
        }
      }
      if (state.locked === 'h') {
        const atStartEdge = activeTabIdx === 0 && dx > 0;
        const atEndEdge = activeTabIdx === TABS.length - 1 && dx < 0;
        const resisted = atStartEdge || atEndEdge ? dx * 0.28 : dx;
        setDragOffsetPx(resisted);
      }
    },
    [activeTabIdx]
  );

  const handleTouchEnd = useCallback(
    (e: React.TouchEvent<HTMLDivElement>) => {
      const state = touchRef.current;
      touchRef.current = null;
      if (!state || state.ignored || state.locked !== 'h' || e.changedTouches.length !== 1) {
        setIsDragging(false);
        setDragOffsetPx(0);
        return;
      }
      const dx = e.changedTouches[0].clientX - state.startX;
      const elapsed = Math.max(16, Date.now() - state.startTime);
      const velocity = Math.abs(dx) / elapsed;
      const width = pagerRef.current?.clientWidth || window.innerWidth || 360;
      const shouldSwitch = Math.abs(dx) > width * 0.2 || (Math.abs(dx) > 42 && velocity > 0.35);
      if (shouldSwitch) {
        if (dx < 0 && activeTabIdx < TABS.length - 1) {
          setActiveTab(TABS[activeTabIdx + 1]);
        } else if (dx > 0 && activeTabIdx > 0) {
          setActiveTab(TABS[activeTabIdx - 1]);
        }
      }
      setIsDragging(false);
      setDragOffsetPx(0);
    },
    [activeTabIdx]
  );

  const summary = data?.artist;
  const heroTitle = summary?.name || currentSeed?.title || (es ? 'Artista' : 'Artist');
  const heroCover = summary?.cover || currentSeed?.cover || '';
  const heroBanner = summary?.banner || heroCover;
  const heroSubtitle = summary?.subtitle || currentSeed?.subtitle || '';
  const artistId = summary?.id || currentSeed?.id || '';
  const isSubscribed = Boolean(artistId && subscribedIds.has(artistId));

  const topSongs = data?.topSongs || [];
  const albums = data?.albums || [];
  const singles = data?.singles || [];
  const playlists = data?.playlists || [];
  const relatedArtists = data?.relatedArtists || [];

  const filteredReleases = useMemo(() => {
    if (albumFilter === 'albums') return albums;
    if (albumFilter === 'singles') return singles;
    return [...albums, ...singles];
  }, [albumFilter, albums, singles]);

  const handlePlayAll = useCallback(
    (shuffle = false) => {
      if (!topSongs.length) return;
      const list = shuffle ? [...topSongs].sort(() => Math.random() - 0.5) : topSongs;
      onPlayQueue(list, 0);
    },
    [onPlayQueue, topSongs]
  );

  const handleRadioClick = useCallback(() => {
    if (!topSongs.length) {
      onToast?.(es ? 'No hay canciones para iniciar la radio' : 'No songs to start radio');
      return;
    }
    onStartRadio(topSongs[0]);
  }, [es, onStartRadio, onToast, topSongs]);

  const handleSubscribe = useCallback(() => {
    if (!artistId) return;
    onToggleSubscribe({
      id: artistId,
      kind: 'artist',
      title: heroTitle,
      subtitle: heroSubtitle || 'YouTube Music',
      cover: heroCover,
    });
    onToast?.(
      isSubscribed
        ? es
          ? 'Suscripción eliminada'
          : 'Unsubscribed'
        : es
        ? `Suscrito a ${heroTitle}`
        : `Subscribed to ${heroTitle}`
    );
  }, [artistId, es, heroCover, heroSubtitle, heroTitle, isSubscribed, onToast, onToggleSubscribe]);

  if (!currentSeed) return null;

  const tabMeta: Array<{ id: YouTubeArtistTabId; label: string; count?: number }> = [
    { id: 'artist', label: es ? 'Artista' : 'Artist' },
    { id: 'albums', label: es ? 'Álbumes' : 'Albums', count: albums.length + singles.length },
    { id: 'playlists', label: 'Playlists', count: playlists.length },
  ];

  return (
    <div
      className="fixed inset-0 z-[110] flex flex-col bg-[#070708] text-zinc-100 select-none overflow-hidden"
      role="dialog"
      aria-modal="true"
      aria-label={heroTitle}
    >
      {/* Ambient blurred header backdrop */}
      {heroBanner && (
        <div className="pointer-events-none absolute inset-x-0 top-0 h-[340px] overflow-hidden" aria-hidden="true">
          <img
            src={heroBanner}
            alt=""
            className="h-full w-full object-cover opacity-35 blur-md scale-105"
          />
          <div className="absolute inset-0 bg-gradient-to-b from-black/45 via-[#070708]/75 to-[#070708]" />
        </div>
      )}

      {/* Top Sticky Header */}
      <div
        className="relative z-10 flex items-center justify-between gap-2 px-3 pb-2"
        style={{ paddingTop: 'max(12px, var(--safe-top, env(safe-area-inset-top, 12px)))' }}
      >
        <button
          type="button"
          onClick={handleBack}
          className="h-10 w-10 rounded-full bg-black/50 backdrop-blur-md border border-white/10 hover:bg-black/70 flex items-center justify-center text-white transition-transform active:scale-95 shrink-0"
          aria-label={es ? 'Volver' : 'Back'}
        >
          <ArrowLeft className="h-5 w-5" />
        </button>

        <p className="min-w-0 flex-1 truncate text-center text-sm font-semibold text-white/90">
          {inlineCollection ? inlineCollection.item.title : heroTitle}
        </p>

        <button
          type="button"
          onClick={onClose}
          className="h-10 w-10 rounded-full bg-black/50 backdrop-blur-md border border-white/10 hover:bg-black/70 flex items-center justify-center text-zinc-200 transition-transform active:scale-95 shrink-0"
          aria-label={es ? 'Cerrar' : 'Close'}
        >
          <X className="h-5 w-5" />
        </button>
      </div>

      {/* Inline Album / Playlist view */}
      {inlineCollection ? (
        <div className="relative z-10 flex-1 overflow-y-auto px-4 pb-28">
          <div className="mx-auto max-w-3xl space-y-5 pt-2">
            <div className="flex items-center gap-4">
              <div className="h-24 w-24 sm:h-28 sm:w-28 rounded-2xl overflow-hidden bg-zinc-900 border border-white/10 shadow-2xl shrink-0">
                <CoverArt
                  src={inlineCollection.item.cover || heroCover}
                  alt={inlineCollection.item.title}
                  className="h-full w-full"
                  rounded="rounded-none"
                />
              </div>
              <div className="min-w-0 flex-1 space-y-1.5">
                <p className="text-[11px] font-semibold uppercase tracking-wider text-zinc-400">
                  {inlineCollection.item.kind === 'album'
                    ? es
                      ? 'Álbum'
                      : 'Album'
                    : inlineCollection.item.kind === 'single'
                    ? 'Single / EP'
                    : 'Playlist'}
                </p>
                <h2 className="text-xl sm:text-2xl font-bold text-white leading-tight line-clamp-2">
                  {inlineCollection.item.title}
                </h2>
                <p className="text-xs text-zinc-400 truncate">
                  {inlineCollection.item.subtitle || heroTitle}
                </p>
              </div>
            </div>

            {inlineCollection.tracks.length > 0 && (
              <div className="flex items-center gap-2.5 flex-wrap">
                <button
                  type="button"
                  onClick={() => onPlayQueue(inlineCollection.tracks, 0)}
                  className="h-10 px-5 rounded-full font-bold text-sm text-black inline-flex items-center gap-2 shadow-lg transition-transform active:scale-95"
                  style={{ backgroundColor: accentColor }}
                >
                  <Play className="h-4 w-4 fill-current" />
                  <span>{es ? 'Reproducir' : 'Play'}</span>
                </button>
                <button
                  type="button"
                  onClick={() =>
                    onPlayQueue(
                      [...inlineCollection.tracks].sort(() => Math.random() - 0.5),
                      0
                    )
                  }
                  className="h-10 px-4 rounded-full bg-white/10 hover:bg-white/15 border border-white/10 text-sm font-semibold text-white inline-flex items-center gap-2 transition-colors"
                >
                  <Shuffle className="h-4 w-4" />
                  <span>{es ? 'Aleatorio' : 'Shuffle'}</span>
                </button>
                {onSaveAsPlaylist && (
                  <button
                    type="button"
                    onClick={() => {
                      onSaveAsPlaylist(
                        inlineCollection.item.title,
                        `${heroTitle} · YouTube Music`,
                        inlineCollection.tracks
                      );
                      onToast?.(
                        es
                          ? `Guardada (${inlineCollection.tracks.length} pistas)`
                          : `Saved (${inlineCollection.tracks.length} tracks)`
                      );
                    }}
                    className="h-10 px-4 rounded-full bg-white/10 hover:bg-white/15 border border-white/10 text-sm font-semibold text-white inline-flex items-center gap-2 transition-colors"
                  >
                    <Plus className="h-4 w-4" />
                    <span>{es ? 'Guardar' : 'Save'}</span>
                  </button>
                )}
              </div>
            )}

            {inlineCollection.loading ? (
              <div className="py-16 flex flex-col items-center justify-center gap-3 text-zinc-400">
                <Loader2 className="h-6 w-6 animate-spin" style={{ color: accentColor }} />
                <span className="text-xs">{es ? 'Cargando pistas...' : 'Loading tracks...'}</span>
              </div>
            ) : inlineCollection.error ? (
              <div className="rounded-2xl border border-white/10 bg-[#0e0e10] p-6 text-center text-sm text-zinc-400">
                {inlineCollection.error}
              </div>
            ) : (
              <div className="divide-y divide-white/[0.05] rounded-2xl bg-[#0e0e10] border border-white/[0.06] overflow-hidden">
                {inlineCollection.tracks.map((tr, idx) => {
                  const isCurrent = tr.id === currentTrackId;
                  return (
                    <div
                      key={`${tr.id}_${idx}`}
                      {...createTapAndLongPressHandlers(
                        () => onPlayQueue(inlineCollection.tracks, idx),
                        () => onOpenContext(tr)
                      )}
                      role="button"
                      tabIndex={0}
                      className={`flex items-center gap-3 px-3.5 py-2.5 cursor-pointer transition-colors hover:bg-white/[0.05] touch-pan-y ${
                        isCurrent ? 'bg-white/[0.06]' : ''
                      }`}
                    >
                      <span className="w-6 text-center text-xs font-mono-tabular text-zinc-500 shrink-0">
                        {idx + 1}
                      </span>
                      <CoverArt
                        track={tr}
                        alt={tr.title}
                        className="h-11 w-11 shrink-0"
                        rounded="rounded-lg"
                      />
                      <div className="min-w-0 flex-1">
                        <p
                          className="text-sm font-semibold truncate"
                          style={{ color: isCurrent ? accentColor : '#f4f4f5' }}
                        >
                          {tr.title}
                        </p>
                        <p className="text-xs text-zinc-400 truncate mt-0.5">{tr.artist}</p>
                      </div>
                      {tr.duration > 0 && (
                        <span className="text-[11px] font-mono-tabular text-zinc-500 shrink-0">
                          {formatTime(tr.duration)}
                        </span>
                      )}
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onOpenContext(tr);
                        }}
                        className="h-9 w-9 rounded-full hover:bg-white/10 text-zinc-400 hover:text-white flex items-center justify-center shrink-0"
                        aria-label={es ? 'Opciones' : 'Options'}
                      >
                        <MoreVertical className="h-4 w-4" />
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      ) : (
        <>
          {/* Compact Namida-style Artist Hero */}
          <div className="relative z-10 px-4 pt-1 pb-3 mx-auto w-full max-w-4xl">
            <div className="flex items-center gap-4">
              <div className="h-20 w-20 sm:h-24 sm:w-24 rounded-full overflow-hidden border-2 border-white/15 bg-zinc-900 shadow-2xl shrink-0">
                <CoverArt
                  src={heroCover}
                  alt={heroTitle}
                  className="h-full w-full"
                  rounded="rounded-full"
                />
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1.5">
                  <h1 className="text-2xl sm:text-3xl font-bold text-white truncate leading-tight">
                    {heroTitle}
                  </h1>
                  {(summary?.verified ?? true) && (
                    <BadgeCheck className="h-5 w-5 shrink-0" style={{ color: accentColor }} />
                  )}
                </div>
                {heroSubtitle && (
                  <p className="mt-0.5 text-xs text-zinc-300 truncate">{heroSubtitle}</p>
                )}
                <div className="mt-2.5 flex items-center gap-2 overflow-x-auto no-scrollbar" data-horizontal-scroll="true">
                  <button
                    type="button"
                    disabled={!topSongs.length}
                    onClick={() => handlePlayAll(false)}
                    className="h-9 px-4 rounded-full text-xs font-bold text-black inline-flex items-center gap-1.5 shadow-md transition-transform active:scale-95 disabled:opacity-40 shrink-0"
                    style={{ backgroundColor: accentColor }}
                  >
                    <Play className="h-3.5 w-3.5 fill-current" />
                    <span>{es ? 'Reproducir' : 'Play'}</span>
                  </button>
                  <button
                    type="button"
                    disabled={!topSongs.length}
                    onClick={() => handlePlayAll(true)}
                    className="h-9 w-9 rounded-full bg-white/10 hover:bg-white/15 border border-white/10 text-white inline-flex items-center justify-center transition-colors disabled:opacity-40 shrink-0"
                    aria-label={es ? 'Aleatorio' : 'Shuffle'}
                  >
                    <Shuffle className="h-4 w-4" />
                  </button>
                  <button
                    type="button"
                    disabled={!topSongs.length}
                    onClick={handleRadioClick}
                    className="h-9 w-9 rounded-full bg-white/10 hover:bg-white/15 border border-white/10 text-white inline-flex items-center justify-center transition-colors disabled:opacity-40 shrink-0"
                    aria-label="Radio"
                  >
                    <Radio className="h-4 w-4" />
                  </button>
                  {artistId && (
                    <button
                      type="button"
                      onClick={handleSubscribe}
                      className={`h-9 px-3.5 rounded-full text-xs font-semibold border inline-flex items-center gap-1.5 transition-colors shrink-0 ${
                        isSubscribed
                          ? 'bg-white text-black border-white'
                          : 'bg-white/10 hover:bg-white/15 text-white border-white/10'
                      }`}
                    >
                      {isSubscribed ? (
                        <>
                          <BellRing className="h-3.5 w-3.5" />
                          <span>{es ? 'Suscrito' : 'Subscribed'}</span>
                        </>
                      ) : (
                        <>
                          <Bell className="h-3.5 w-3.5" />
                          <span>{es ? 'Seguir' : 'Follow'}</span>
                        </>
                      )}
                    </button>
                  )}
                </div>
              </div>
            </div>
          </div>

          {/* Swipeable Tabs Bar with Animated Underline */}
          <div className="relative z-10 border-b border-white/[0.08] mx-auto w-full max-w-4xl">
            <div className="relative grid grid-cols-3">
              {tabMeta.map((tab) => {
                const active = activeTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setActiveTab(tab.id)}
                    className={`py-3 text-xs sm:text-sm font-semibold transition-colors inline-flex items-center justify-center gap-1.5 ${
                      active ? 'text-white' : 'text-zinc-400 hover:text-zinc-200'
                    }`}
                  >
                    <span>{tab.label}</span>
                    {typeof tab.count === 'number' && tab.count > 0 && (
                      <span className="text-[10px] font-mono-tabular text-zinc-500">
                        {tab.count}
                      </span>
                    )}
                  </button>
                );
              })}
              <div
                className="pointer-events-none absolute bottom-0 h-[2.5px] rounded-full"
                style={{
                  width: `${100 / TABS.length}%`,
                  backgroundColor: accentColor,
                  transform: `translate3d(calc(${activeTabIdx * 100}% - ${
                    dragOffsetPx / (pagerRef.current?.clientWidth || 360) * 100
                  }%), 0, 0)`,
                  transition: isDragging ? 'none' : 'transform 260ms cubic-bezier(0.22, 1, 0.36, 1)',
                }}
              />
            </div>
          </div>

          {/* Horizontally Swipeable Tab Pages (GPU translate3d) */}
          <div
            ref={pagerRef}
            className="relative z-10 flex-1 overflow-hidden"
            onTouchStart={handleTouchStart}
            onTouchMove={handleTouchMove}
            onTouchEnd={handleTouchEnd}
            onTouchCancel={handleTouchEnd}
          >
            <div
              className="flex h-full w-full"
              style={{
                transform: `translate3d(calc(-${activeTabIdx * 100}% + ${dragOffsetPx}px), 0, 0)`,
                transition: isDragging ? 'none' : 'transform 280ms cubic-bezier(0.22, 1, 0.36, 1)',
              }}
            >
              {/* PAGE 1: ARTISTA */}
              <div className="h-full w-full shrink-0 overflow-y-auto px-4 pt-4 pb-28">
                <div className="mx-auto max-w-4xl space-y-6">
                  {loading ? (
                    <div className="py-16 flex flex-col items-center justify-center gap-3 text-zinc-400">
                      <Loader2 className="h-6 w-6 animate-spin" style={{ color: accentColor }} />
                      <span className="text-xs">
                        {es ? 'Cargando artista de YouTube Music...' : 'Loading YouTube Music artist...'}
                      </span>
                    </div>
                  ) : error ? (
                    <div className="rounded-2xl border border-white/10 bg-[#0e0e10] p-6 text-center space-y-2">
                      <User className="mx-auto h-8 w-8 text-zinc-600" />
                      <p className="text-sm text-zinc-300">{error}</p>
                    </div>
                  ) : (
                    <>
                      {/* Top Songs */}
                      <section className="space-y-2.5">
                        <div className="flex items-center justify-between px-0.5">
                          <h2 className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
                            {es ? 'Canciones más escuchadas' : 'Top songs'}
                          </h2>
                          {topSongs.length > 0 && (
                            <span className="text-[11px] font-mono-tabular text-zinc-500">
                              {topSongs.length}
                            </span>
                          )}
                        </div>
                        {topSongs.length === 0 ? (
                          <div className="rounded-2xl bg-[#0e0e10] border border-white/[0.06] p-6 text-center text-xs text-zinc-500">
                            {es ? 'No se encontraron canciones.' : 'No top songs found.'}
                          </div>
                        ) : (
                          <div className="divide-y divide-white/[0.05] rounded-2xl bg-[#0e0e10] border border-white/[0.06] overflow-hidden">
                            {topSongs.map((tr, idx) => {
                              const isCurrent = tr.id === currentTrackId;
                              return (
                                <div
                                  key={`${tr.id}_${idx}`}
                                  {...createTapAndLongPressHandlers(
                                    () => onPlayQueue(topSongs, idx),
                                    () => onOpenContext(tr)
                                  )}
                                  role="button"
                                  tabIndex={0}
                                  className={`flex items-center gap-3 px-3.5 py-2.5 cursor-pointer transition-colors hover:bg-white/[0.05] touch-pan-y ${
                                    isCurrent ? 'bg-white/[0.06]' : ''
                                  }`}
                                >
                                  <span className="w-6 text-center text-xs font-mono-tabular text-zinc-500 shrink-0">
                                    {idx + 1}
                                  </span>
                                  <CoverArt
                                    track={tr}
                                    alt={tr.title}
                                    className="h-11 w-11 shrink-0"
                                    rounded="rounded-lg"
                                  />
                                  <div className="min-w-0 flex-1">
                                    <p
                                      className="text-sm font-semibold truncate"
                                      style={{ color: isCurrent ? accentColor : '#f4f4f5' }}
                                    >
                                      {tr.title}
                                    </p>
                                    <p className="text-xs text-zinc-400 truncate mt-0.5">
                                      {[tr.artist, tr.album].filter(Boolean).join(' • ')}
                                    </p>
                                  </div>
                                  {tr.duration > 0 && (
                                    <span className="text-[11px] font-mono-tabular text-zinc-500 shrink-0">
                                      {formatTime(tr.duration)}
                                    </span>
                                  )}
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      onOpenContext(tr);
                                    }}
                                    className="h-9 w-9 rounded-full hover:bg-white/10 text-zinc-400 hover:text-white flex items-center justify-center shrink-0"
                                    aria-label={es ? 'Opciones' : 'Options'}
                                  >
                                    <MoreVertical className="h-4 w-4" />
                                  </button>
                                </div>
                              );
                            })}
                          </div>
                        )}
                      </section>

                      {/* Related Artists */}
                      {relatedArtists.length > 0 && (
                        <section className="space-y-2.5">
                          <h2 className="px-0.5 text-xs font-semibold uppercase tracking-wider text-zinc-400 inline-flex items-center gap-1.5">
                            <Users className="h-3.5 w-3.5" style={{ color: accentColor }} />
                            <span>{es ? 'Puede que también te guste' : 'Fans might also like'}</span>
                          </h2>
                          <div
                            data-horizontal-scroll="true"
                            className="flex items-start gap-3 overflow-x-auto no-scrollbar pb-1"
                            style={{ touchAction: 'pan-x pan-y', WebkitOverflowScrolling: 'touch' }}
                          >
                            {relatedArtists.map((rel) => (
                              <button
                                key={rel.id}
                                type="button"
                                onClick={() => void handleOpenInlineCollection(rel)}
                                className="w-[88px] shrink-0 flex flex-col items-center gap-1.5 text-center group"
                              >
                                <CoverArt
                                  src={rel.cover}
                                  alt={rel.title}
                                  className="h-[80px] w-[80px] border border-white/10 group-hover:border-white/25 shadow-lg"
                                  rounded="rounded-full"
                                />
                                <span className="text-xs font-medium text-zinc-200 group-hover:text-white truncate w-full">
                                  {rel.title}
                                </span>
                              </button>
                            ))}
                          </div>
                        </section>
                      )}

                      {/* Artist Bio / Description */}
                      {summary?.description && (
                        <section className="rounded-2xl bg-[#0e0e10] border border-white/[0.06] p-4 space-y-2">
                          <h2 className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
                            {es ? 'Acerca de' : 'About'}
                          </h2>
                          <p
                            className={`text-xs leading-relaxed text-zinc-300 ${
                              bioExpanded ? '' : 'line-clamp-4'
                            }`}
                          >
                            {summary.description}
                          </p>
                          {summary.description.length > 220 && (
                            <button
                              type="button"
                              onClick={() => setBioExpanded((v) => !v)}
                              className="text-xs font-semibold"
                              style={{ color: accentColor }}
                            >
                              {bioExpanded ? (es ? 'Ver menos' : 'Show less') : es ? 'Leer más' : 'Read more'}
                            </button>
                          )}
                        </section>
                      )}
                    </>
                  )}
                </div>
              </div>

              {/* PAGE 2: ÁLBUMES & SINGLES */}
              <div className="h-full w-full shrink-0 overflow-y-auto px-4 pt-4 pb-28">
                <div className="mx-auto max-w-4xl space-y-4">
                  <div className="flex items-center gap-2 overflow-x-auto no-scrollbar" data-horizontal-scroll="true">
                    {[
                      { id: 'all' as const, label: es ? 'Todos' : 'All', count: albums.length + singles.length },
                      { id: 'albums' as const, label: es ? 'Álbumes' : 'Albums', count: albums.length },
                      { id: 'singles' as const, label: 'Singles y EPs', count: singles.length },
                    ].map((f) => {
                      const active = albumFilter === f.id;
                      return (
                        <button
                          key={f.id}
                          type="button"
                          onClick={() => setAlbumFilter(f.id)}
                          className={`h-8 px-3.5 rounded-full text-xs font-semibold border whitespace-nowrap shrink-0 transition-colors ${
                            active
                              ? 'bg-white text-black border-white'
                              : 'bg-white/[0.07] text-zinc-200 border-white/[0.10] hover:bg-white/[0.13]'
                          }`}
                        >
                          {f.label} ({f.count})
                        </button>
                      );
                    })}
                  </div>

                  {loading ? (
                    <div className="py-16 flex flex-col items-center justify-center gap-3 text-zinc-400">
                      <Loader2 className="h-6 w-6 animate-spin" style={{ color: accentColor }} />
                    </div>
                  ) : filteredReleases.length === 0 ? (
                    <div className="py-16 flex flex-col items-center justify-center gap-2 text-zinc-500">
                      <Disc3 className="h-9 w-9 text-zinc-600" />
                      <p className="text-sm">{es ? 'No hay lanzamientos disponibles.' : 'No releases found.'}</p>
                    </div>
                  ) : (
                    <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3.5">
                      {filteredReleases.map((item) => (
                        <button
                          key={`${item.kind}_${item.id}`}
                          type="button"
                          onClick={() => void handleOpenInlineCollection(item)}
                          className="text-left group space-y-1.5"
                        >
                          <div className="relative aspect-square rounded-2xl overflow-hidden bg-zinc-900 border border-white/[0.08] group-hover:border-white/25 transition-colors shadow-lg">
                            <CoverArt
                              src={item.cover}
                              alt={item.title}
                              className="h-full w-full"
                              rounded="rounded-none"
                            />
                            <span className="absolute bottom-2 right-2 h-8 w-8 rounded-full bg-black/70 backdrop-blur-sm border border-white/15 flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity">
                              <Play className="h-3.5 w-3.5 fill-white text-white" />
                            </span>
                          </div>
                          <p className="text-xs font-semibold text-zinc-100 truncate leading-snug">
                            {item.title}
                          </p>
                          <p className="text-[11px] text-zinc-400 truncate">
                            {item.subtitle || (item.kind === 'single' ? 'Single / EP' : es ? 'Álbum' : 'Album')}
                          </p>
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              </div>

              {/* PAGE 3: PLAYLISTS */}
              <div className="h-full w-full shrink-0 overflow-y-auto px-4 pt-4 pb-28">
                <div className="mx-auto max-w-4xl space-y-4">
                  {loading ? (
                    <div className="py-16 flex flex-col items-center justify-center gap-3 text-zinc-400">
                      <Loader2 className="h-6 w-6 animate-spin" style={{ color: accentColor }} />
                    </div>
                  ) : playlists.length === 0 ? (
                    <div className="py-16 flex flex-col items-center justify-center gap-2 text-zinc-500">
                      <ListMusic className="h-9 w-9 text-zinc-600" />
                      <p className="text-sm">{es ? 'No hay playlists del artista.' : 'No artist playlists found.'}</p>
                    </div>
                  ) : (
                    <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3.5">
                      {playlists.map((item) => (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() => void handleOpenInlineCollection(item)}
                          className="text-left group space-y-1.5"
                        >
                          <div className="relative aspect-square rounded-2xl overflow-hidden bg-zinc-900 border border-white/[0.08] group-hover:border-white/25 transition-colors shadow-lg">
                            <CoverArt
                              src={item.cover}
                              alt={item.title}
                              className="h-full w-full"
                              rounded="rounded-none"
                            />
                            <span className="absolute bottom-2 right-2 h-8 w-8 rounded-full bg-black/70 backdrop-blur-sm border border-white/15 flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity">
                              <Play className="h-3.5 w-3.5 fill-white text-white" />
                            </span>
                          </div>
                          <p className="text-xs font-semibold text-zinc-100 truncate leading-snug">
                            {item.title}
                          </p>
                          <p className="text-[11px] text-zinc-400 truncate">
                            {item.subtitle || 'Playlist'}
                          </p>
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </div>
          </div>
        </>
      )}
    </div>
  );
};
