import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  BadgeCheck,
  Bell,
  BellRing,
  CheckSquare,
  ChevronRight,
  Disc3,
  ListMusic,
  Loader2,
  MoreVertical,
  Music2,
  Play,
  Plus,
  Radio,
  Shuffle,
  Square,
  User,
  Users,
  X,
} from 'lucide-react';
import { CoverArt } from './CoverArt';
import { ProfileIndexationBar, type ProfileIndexMode } from './ProfileIndexationBar';
import { formatTime } from '../lib/importers';
import { safeApiFetchJson } from '../lib/directResolver';
import {
  appendPipedParam,
  fetchPipedArtistDirect,
  fetchPipedPlaylistDirect,
  getPipedHeaders,
} from '../lib/pipedClient';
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
  onAddTracksToQueue?: (tracks: Track[]) => void;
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
  onAddTracksToQueue,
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
  const [indexActive, setIndexActive] = useState(false);
  const [indexMode, setIndexMode] = useState<ProfileIndexMode>('auto');
  const [indexedIds, setIndexedIds] = useState<Set<string>>(() => new Set());
  const [extraIndexedTracks, setExtraIndexedTracks] = useState<Track[]>([]);
  const [autoIndexingBusy, setAutoIndexingBusy] = useState(false);
  const autoIndexCancelRef = useRef(false);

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
    autoIndexCancelRef.current = true;
    setIndexActive(false);
    setIndexMode('auto');
    setIndexedIds(new Set());
    setExtraIndexedTracks([]);
    setAutoIndexingBusy(false);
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

    const loadArtist = async () => {
      try {
        const apiRes = await safeApiFetchJson<YouTubeArtistFocusResponse>(
          appendPipedParam(`/api/yt-artist?${params.toString()}`),
          { timeoutMs: 14000, headers: getPipedHeaders() }
        );
        const hasUseful =
          apiRes?.artist &&
          ((apiRes.topSongs?.length || 0) > 0 ||
            (apiRes.albums?.length || 0) > 0 ||
            (apiRes.singles?.length || 0) > 0 ||
            (apiRes.playlists?.length || 0) > 0);
        const pipedFallback = hasUseful ? null : await fetchPipedArtistDirect(currentSeed.id, currentSeed.title);
        const res: YouTubeArtistFocusResponse | null = hasUseful
          ? apiRes
          : pipedFallback?.artist
          ? {
              ...pipedFallback,
              artist: {
                ...pipedFallback.artist,
                description: apiRes?.artist?.description || pipedFallback.artist.description,
              },
              relatedArtists:
                pipedFallback.relatedArtists.length > 0
                  ? pipedFallback.relatedArtists
                  : apiRes?.relatedArtists || [],
            }
          : apiRes;
        if (cancelled) return;
        if (!res || !res.artist) {
          setError(
            es
              ? 'No se pudo cargar el perfil del artista con Piped / YouTube Music.'
              : 'Could not load artist profile via Piped / YouTube Music.'
          );
          setData(null);
          return;
        }
        setData(res);
      } catch {
        const directRes = await fetchPipedArtistDirect(currentSeed.id, currentSeed.title).catch(() => null);
        if (cancelled) return;
        if (directRes?.artist) {
          setData(directRes);
        } else {
          setError(
            es
              ? 'Error de conexión al consultar Piped / YouTube Music.'
              : 'Connection error while loading Piped / YouTube Music.'
          );
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    };
    void loadArtist();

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
          appendPipedParam(`/api/playlist?listId=${encodeURIComponent(item.id)}`),
          { timeoutMs: 15000, headers: getPipedHeaders() }
        );
        const apiTracks = (res?.tracks || []).filter((t) => Boolean(t?.id));
        const fallback = apiTracks.length > 0 ? null : await fetchPipedPlaylistDirect(item.id);
        const tracks = apiTracks.length > 0 ? apiTracks : (fallback?.tracks || []).filter((t) => Boolean(t?.id));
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

  const indexableTracks = useMemo<Track[]>(() => {
    if (inlineCollection) return inlineCollection.tracks;
    const seen = new Set<string>();
    const out: Track[] = [];
    for (const tr of [...topSongs, ...extraIndexedTracks]) {
      const k = tr.id || tr.youtubeId;
      if (!k || seen.has(k)) continue;
      seen.add(k);
      out.push(tr);
    }
    return out;
  }, [extraIndexedTracks, inlineCollection, topSongs]);

  useEffect(() => {
    if (!indexActive || indexMode !== 'auto' || indexableTracks.length === 0) return;
    setIndexedIds((prev) => {
      const next = new Set(prev);
      let changed = false;
      for (const tr of indexableTracks) {
        if (!next.has(tr.id)) {
          next.add(tr.id);
          changed = true;
        }
      }
      return changed ? next : prev;
    });
  }, [indexActive, indexMode, indexableTracks]);

  const selectedIndexedTracks = useMemo(
    () => indexableTracks.filter((tr) => indexedIds.has(tr.id)),
    [indexableTracks, indexedIds]
  );

  const toggleIndexedTrack = useCallback((trackId: string) => {
    setIndexedIds((prev) => {
      const next = new Set(prev);
      if (next.has(trackId)) next.delete(trackId);
      else next.add(trackId);
      return next;
    });
  }, []);

  const triggerAutoCatalogIndex = useCallback(async () => {
    if (inlineCollection || autoIndexingBusy) return;
    const releaseQueue = [...albums, ...singles, ...playlists].slice(0, 6);
    if (!releaseQueue.length) return;
    autoIndexCancelRef.current = false;
    setAutoIndexingBusy(true);
    try {
      for (const item of releaseQueue) {
        if (autoIndexCancelRef.current) break;
        const res = await safeApiFetchJson<{ tracks?: Track[] }>(
          appendPipedParam(`/api/playlist?listId=${encodeURIComponent(item.id)}`),
          { timeoutMs: 12000, headers: getPipedHeaders() }
        );
        const apiTracks = (res?.tracks || []).filter((t) => Boolean(t?.id));
        const fallback = apiTracks.length > 0 ? null : await fetchPipedPlaylistDirect(item.id);
        const found = apiTracks.length > 0 ? apiTracks : (fallback?.tracks || []).filter((t) => Boolean(t?.id));
        if (autoIndexCancelRef.current) break;
        if (found.length > 0) {
          setExtraIndexedTracks((prev) => {
            const seen = new Set(prev.map((x) => x.youtubeId || x.id));
            return [...prev, ...found.filter((x) => !seen.has(x.youtubeId || x.id))];
          });
        }
      }
    } catch {
      // Non-fatal
    } finally {
      setAutoIndexingBusy(false);
    }
  }, [albums, autoIndexingBusy, inlineCollection, playlists, singles]);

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

      {/* Top Profile Indexation Mode */}
      <div className="relative z-10 px-4 pb-2 mx-auto w-full max-w-4xl shrink-0">
        <ProfileIndexationBar
          active={indexActive}
          mode={indexMode}
          selectedCount={selectedIndexedTracks.length}
          totalCount={indexableTracks.length}
          indexingBusy={loading || autoIndexingBusy || Boolean(inlineCollection?.loading)}
          accentColor={accentColor}
          es={es}
          onToggleActive={() => {
            const nextActive = !indexActive;
            setIndexActive(nextActive);
            if (!nextActive) {
              autoIndexCancelRef.current = true;
            } else if (indexMode === 'auto') {
              setIndexedIds(new Set(indexableTracks.map((t) => t.id)));
              void triggerAutoCatalogIndex();
            }
          }}
          onModeChange={(nextMode) => {
            setIndexMode(nextMode);
            if (nextMode === 'auto') {
              setIndexedIds(new Set(indexableTracks.map((t) => t.id)));
              void triggerAutoCatalogIndex();
            } else {
              autoIndexCancelRef.current = true;
            }
          }}
          onSelectAll={() => setIndexedIds(new Set(indexableTracks.map((t) => t.id)))}
          onSelectNone={() => setIndexedIds(new Set())}
          onPlaySelected={() => {
            if (!selectedIndexedTracks.length) return;
            onPlayQueue(selectedIndexedTracks, 0);
          }}
          onShuffleSelected={() => {
            if (!selectedIndexedTracks.length) return;
            const sh = [...selectedIndexedTracks].sort(() => Math.random() - 0.5);
            onPlayQueue(sh, 0);
          }}
          onAddToQueueSelected={
            onAddTracksToQueue
              ? () => {
                  if (!selectedIndexedTracks.length) return;
                  onAddTracksToQueue(selectedIndexedTracks);
                }
              : undefined
          }
          onSavePlaylistSelected={
            onSaveAsPlaylist
              ? () => {
                  if (!selectedIndexedTracks.length) return;
                  const label = inlineCollection ? inlineCollection.item.title : heroTitle;
                  onSaveAsPlaylist(
                    `${label} · ${es ? 'Selección' : 'Selection'}`,
                    `${selectedIndexedTracks.length} ${es ? 'pistas indexadas' : 'indexed tracks'}`,
                    selectedIndexedTracks
                  );
                }
              : undefined
          }
        />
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
                  const checked = indexedIds.has(tr.id);
                  return (
                    <div
                      key={`${tr.id}_${idx}`}
                      {...createTapAndLongPressHandlers(
                        () => (indexActive ? toggleIndexedTrack(tr.id) : onPlayQueue(inlineCollection.tracks, idx)),
                        () => onOpenContext(tr)
                      )}
                      role="button"
                      tabIndex={0}
                      className={`flex items-center gap-3 px-3.5 py-2.5 cursor-pointer transition-colors hover:bg-white/[0.05] touch-pan-y ${
                        indexActive && checked ? 'bg-white/[0.08]' : isCurrent ? 'bg-white/[0.06]' : ''
                      }`}
                    >
                      {indexActive ? (
                        <span className="w-6 flex items-center justify-center shrink-0">
                          {checked ? (
                            <CheckSquare className="h-4 w-4" style={{ color: accentColor }} />
                          ) : (
                            <Square className="h-4 w-4 text-zinc-500" />
                          )}
                        </span>
                      ) : (
                        <span className="w-6 text-center text-xs font-mono-tabular text-zinc-500 shrink-0">
                          {idx + 1}
                        </span>
                      )}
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
                      {/* Overview Details & Stats Strip */}
                      <section className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-0.5" data-horizontal-scroll="true">
                        <div className="shrink-0 rounded-xl bg-white/[0.06] border border-white/[0.08] px-3 py-2 flex items-center gap-2">
                          <Music2 className="h-3.5 w-3.5 shrink-0" style={{ color: accentColor }} />
                          <div className="leading-tight">
                            <p className="text-xs font-bold text-white font-mono-tabular">{topSongs.length}</p>
                            <p className="text-[10px] text-zinc-400">{es ? 'Canciones' : 'Songs'}</p>
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            setAlbumFilter('albums');
                            setActiveTab('albums');
                          }}
                          className="shrink-0 rounded-xl bg-white/[0.06] hover:bg-white/[0.11] border border-white/[0.08] px-3 py-2 flex items-center gap-2 text-left transition-colors"
                        >
                          <Disc3 className="h-3.5 w-3.5 shrink-0" style={{ color: accentColor }} />
                          <div className="leading-tight">
                            <p className="text-xs font-bold text-white font-mono-tabular">{albums.length}</p>
                            <p className="text-[10px] text-zinc-400">{es ? 'Álbumes' : 'Albums'}</p>
                          </div>
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setAlbumFilter('singles');
                            setActiveTab('albums');
                          }}
                          className="shrink-0 rounded-xl bg-white/[0.06] hover:bg-white/[0.11] border border-white/[0.08] px-3 py-2 flex items-center gap-2 text-left transition-colors"
                        >
                          <Disc3 className="h-3.5 w-3.5 shrink-0 text-zinc-300" />
                          <div className="leading-tight">
                            <p className="text-xs font-bold text-white font-mono-tabular">{singles.length}</p>
                            <p className="text-[10px] text-zinc-400">Singles</p>
                          </div>
                        </button>
                        <button
                          type="button"
                          onClick={() => setActiveTab('playlists')}
                          className="shrink-0 rounded-xl bg-white/[0.06] hover:bg-white/[0.11] border border-white/[0.08] px-3 py-2 flex items-center gap-2 text-left transition-colors"
                        >
                          <ListMusic className="h-3.5 w-3.5 shrink-0" style={{ color: accentColor }} />
                          <div className="leading-tight">
                            <p className="text-xs font-bold text-white font-mono-tabular">{playlists.length}</p>
                            <p className="text-[10px] text-zinc-400">Playlists</p>
                          </div>
                        </button>
                        <div className="shrink-0 rounded-xl bg-white/[0.06] border border-white/[0.08] px-3 py-2 flex items-center gap-2">
                          <Users className="h-3.5 w-3.5 shrink-0 text-zinc-300" />
                          <div className="leading-tight">
                            <p className="text-xs font-bold text-white font-mono-tabular">{relatedArtists.length}</p>
                            <p className="text-[10px] text-zinc-400">{es ? 'Recomendados' : 'Similar'}</p>
                          </div>
                        </div>
                      </section>

                      {/* Artist Recommendations (Positioned Higher Up Above Description & Musical Catalog) */}
                      <section className="space-y-2.5">
                        <div className="flex items-center justify-between px-0.5">
                          <h2 className="text-xs font-semibold uppercase tracking-wider text-zinc-400 inline-flex items-center gap-1.5">
                            <Users className="h-3.5 w-3.5" style={{ color: accentColor }} />
                            <span>{es ? 'Recomendaciones de artista' : 'Artist recommendations'}</span>
                          </h2>
                          {relatedArtists.length > 0 && (
                            <span className="text-[11px] font-mono-tabular text-zinc-500">
                              {relatedArtists.length}
                            </span>
                          )}
                        </div>
                        {relatedArtists.length > 0 ? (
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
                                  className="h-[76px] w-[76px] border border-white/10 group-hover:border-white/25 shadow-lg"
                                  rounded="rounded-full"
                                />
                                <span className="text-xs font-medium text-zinc-200 group-hover:text-white truncate w-full">
                                  {rel.title}
                                </span>
                                {rel.subtitle && (
                                  <span className="text-[10px] text-zinc-500 truncate w-full -mt-1">
                                    {rel.subtitle}
                                  </span>
                                )}
                              </button>
                            ))}
                          </div>
                        ) : (
                          <div className="rounded-2xl bg-[#0e0e10] border border-white/[0.06] px-4 py-3 text-xs text-zinc-500">
                            {es
                              ? 'No hay recomendaciones de artista disponibles todavía.'
                              : 'No artist recommendations available yet.'}
                          </div>
                        )}
                      </section>

                      {/* Artist Bio / Description / Acerca de */}
                      {summary?.description && (
                        <section className="rounded-2xl bg-[#0e0e10] border border-white/[0.06] p-4 space-y-2">
                          <h2 className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
                            {es ? 'Descripción · Biografía · Acerca de' : 'Description · Biography · About'}
                          </h2>
                          <p
                            className={`text-xs leading-relaxed text-zinc-300 whitespace-pre-wrap ${
                              bioExpanded ? '' : 'line-clamp-4'
                            }`}
                          >
                            {summary.description}
                          </p>
                          {summary.description.length > 200 && (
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
                              const checked = indexedIds.has(tr.id);
                              return (
                                <div
                                  key={`${tr.id}_${idx}`}
                                  {...createTapAndLongPressHandlers(
                                    () => (indexActive ? toggleIndexedTrack(tr.id) : onPlayQueue(topSongs, idx)),
                                    () => onOpenContext(tr)
                                  )}
                                  role="button"
                                  tabIndex={0}
                                  className={`flex items-center gap-3 px-3.5 py-2.5 cursor-pointer transition-colors hover:bg-white/[0.05] touch-pan-y ${
                                    indexActive && checked ? 'bg-white/[0.08]' : isCurrent ? 'bg-white/[0.06]' : ''
                                  }`}
                                >
                                  {indexActive ? (
                                    <span className="w-6 flex items-center justify-center shrink-0">
                                      {checked ? (
                                        <CheckSquare className="h-4 w-4" style={{ color: accentColor }} />
                                      ) : (
                                        <Square className="h-4 w-4 text-zinc-500" />
                                      )}
                                    </span>
                                  ) : (
                                    <span className="w-6 text-center text-xs font-mono-tabular text-zinc-500 shrink-0">
                                      {idx + 1}
                                    </span>
                                  )}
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

                      {indexActive && extraIndexedTracks.length > 0 && (
                        <section className="space-y-2.5">
                          <div className="flex items-center justify-between px-0.5">
                            <h2 className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
                              {es ? 'Catálogo indexado de álbumes y playlists' : 'Indexed catalog from albums & playlists'}
                            </h2>
                            <span className="text-[11px] font-mono-tabular text-zinc-500">
                              {extraIndexedTracks.length}
                            </span>
                          </div>
                          <div className="divide-y divide-white/[0.05] rounded-2xl bg-[#0e0e10] border border-white/[0.06] overflow-hidden max-h-80 overflow-y-auto">
                            {extraIndexedTracks.map((tr, idx) => {
                              const checked = indexedIds.has(tr.id);
                              const isCurrent = tr.id === currentTrackId;
                              return (
                                <div
                                  key={`extra_${tr.id}_${idx}`}
                                  onClick={() => toggleIndexedTrack(tr.id)}
                                  role="button"
                                  tabIndex={0}
                                  className={`flex items-center gap-3 px-3.5 py-2 cursor-pointer transition-colors hover:bg-white/[0.05] ${
                                    checked ? 'bg-white/[0.08]' : ''
                                  }`}
                                >
                                  <span className="w-6 flex items-center justify-center shrink-0">
                                    {checked ? (
                                      <CheckSquare className="h-4 w-4" style={{ color: accentColor }} />
                                    ) : (
                                      <Square className="h-4 w-4 text-zinc-500" />
                                    )}
                                  </span>
                                  <CoverArt track={tr} alt={tr.title} className="h-10 w-10 shrink-0" rounded="rounded-lg" />
                                  <div className="min-w-0 flex-1">
                                    <p className="text-xs font-semibold truncate" style={{ color: isCurrent ? accentColor : '#f4f4f5' }}>
                                      {tr.title}
                                    </p>
                                    <p className="text-[11px] text-zinc-400 truncate">
                                      {[tr.artist, tr.album].filter(Boolean).join(' • ')}
                                    </p>
                                  </div>
                                  {tr.duration > 0 && (
                                    <span className="text-[10px] font-mono-tabular text-zinc-500 shrink-0">
                                      {formatTime(tr.duration)}
                                    </span>
                                  )}
                                </div>
                              );
                            })}
                          </div>
                        </section>
                      )}

                      {/* Albums & Singles Preview Rail */}
                      {(albums.length > 0 || singles.length > 0) && (
                        <section className="space-y-2.5">
                          <div className="flex items-center justify-between px-0.5">
                            <h2 className="text-xs font-semibold uppercase tracking-wider text-zinc-400 inline-flex items-center gap-1.5">
                              <Disc3 className="h-3.5 w-3.5" style={{ color: accentColor }} />
                              <span>{es ? 'Álbumes y singles' : 'Albums & singles'}</span>
                            </h2>
                            <button
                              type="button"
                              onClick={() => {
                                setAlbumFilter('all');
                                setActiveTab('albums');
                              }}
                              className="text-[11px] font-semibold inline-flex items-center gap-0.5 hover:opacity-80"
                              style={{ color: accentColor }}
                            >
                              <span>{es ? 'Ver todo' : 'See all'}</span>
                              <ChevronRight className="h-3.5 w-3.5" />
                            </button>
                          </div>
                          <div
                            data-horizontal-scroll="true"
                            className="flex items-start gap-3 overflow-x-auto no-scrollbar pb-1"
                            style={{ touchAction: 'pan-x pan-y', WebkitOverflowScrolling: 'touch' }}
                          >
                            {[...albums, ...singles].slice(0, 12).map((item) => (
                              <button
                                key={`preview_${item.kind}_${item.id}`}
                                type="button"
                                onClick={() => void handleOpenInlineCollection(item)}
                                className="w-[124px] shrink-0 text-left group space-y-1.5"
                              >
                                <div className="relative aspect-square rounded-xl overflow-hidden bg-zinc-900 border border-white/[0.08] group-hover:border-white/25 transition-colors">
                                  <CoverArt
                                    src={item.cover}
                                    alt={item.title}
                                    className="h-full w-full"
                                    rounded="rounded-none"
                                  />
                                </div>
                                <p className="text-xs font-semibold text-zinc-100 truncate leading-snug">
                                  {item.title}
                                </p>
                                <p className="text-[10px] text-zinc-400 truncate">
                                  {item.subtitle || (item.kind === 'single' ? 'Single / EP' : es ? 'Álbum' : 'Album')}
                                </p>
                              </button>
                            ))}
                          </div>
                        </section>
                      )}

                      {/* Playlists Preview Rail */}
                      {playlists.length > 0 && (
                        <section className="space-y-2.5">
                          <div className="flex items-center justify-between px-0.5">
                            <h2 className="text-xs font-semibold uppercase tracking-wider text-zinc-400 inline-flex items-center gap-1.5">
                              <ListMusic className="h-3.5 w-3.5" style={{ color: accentColor }} />
                              <span>Playlists</span>
                            </h2>
                            <button
                              type="button"
                              onClick={() => setActiveTab('playlists')}
                              className="text-[11px] font-semibold inline-flex items-center gap-0.5 hover:opacity-80"
                              style={{ color: accentColor }}
                            >
                              <span>{es ? 'Ver todo' : 'See all'}</span>
                              <ChevronRight className="h-3.5 w-3.5" />
                            </button>
                          </div>
                          <div
                            data-horizontal-scroll="true"
                            className="flex items-start gap-3 overflow-x-auto no-scrollbar pb-1"
                            style={{ touchAction: 'pan-x pan-y', WebkitOverflowScrolling: 'touch' }}
                          >
                            {playlists.slice(0, 12).map((item) => (
                              <button
                                key={`preview_pl_${item.id}`}
                                type="button"
                                onClick={() => void handleOpenInlineCollection(item)}
                                className="w-[124px] shrink-0 text-left group space-y-1.5"
                              >
                                <div className="relative aspect-square rounded-xl overflow-hidden bg-zinc-900 border border-white/[0.08] group-hover:border-white/25 transition-colors">
                                  <CoverArt
                                    src={item.cover}
                                    alt={item.title}
                                    className="h-full w-full"
                                    rounded="rounded-none"
                                  />
                                </div>
                                <p className="text-xs font-semibold text-zinc-100 truncate leading-snug">
                                  {item.title}
                                </p>
                                <p className="text-[10px] text-zinc-400 truncate">
                                  {item.subtitle || 'Playlist'}
                                </p>
                              </button>
                            ))}
                          </div>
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
