import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  BadgeCheck,
  Bell,
  BellRing,
  Check,
  CheckSquare,
  Copy,
  Disc3,
  Download,
  ExternalLink,
  Film,
  Info,
  ListMusic,
  Loader2,
  MoreVertical,
  Music2,
  Play,
  Plus,
  Radio,
  Search,
  Share2,
  Shuffle,
  Square,
  Tv,
  Users,
  X,
} from 'lucide-react';
import { CoverArt } from './CoverArt';
import { ProfileIndexationBar, type ProfileIndexMode } from './ProfileIndexationBar';
import { formatTime } from '../lib/importers';
import { safeApiFetchJson } from '../lib/directResolver';
import { buildYouTubeChannelUrl } from '../lib/youtubeChannels';
import {
  appendPipedParam,
  fetchPipedArtistDirect,
  fetchPipedChannelDirect,
  fetchPipedNextPageDirect,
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
  YouTubeChannelContentResponse,
  YouTubeChannelPlaylist,
  YouTubeChannelSummary,
  YouTubeChannelTabId,
} from '../types';

type ChannelTrack = Track & {
  subtitle?: string;
  isShort?: boolean;
  isLive?: boolean;
  publishedText?: string;
  viewsText?: string;
};

type SortOrder = 'default' | 'az' | 'longest' | 'shortest';

interface YouTubeChannelModalProps {
  channel: YouTubeChannelSummary | null;
  lang: Language;
  accentColor: string;
  currentTrackId?: string;
  subscribedIds: Set<string>;
  onToggleSubscribe: (item: RemoteCollection) => void;
  onPlayQueue: (tracks: Track[], index: number) => void;
  onAddTracksToQueue?: (tracks: Track[]) => void;
  onOpenContext: (track: Track) => void;
  onStartRadio: (track: Track) => void;
  onSaveAsPlaylist: (name: string, desc: string, tracks: Track[]) => void;
  onSelectChannel?: (channel: YouTubeChannelSummary) => void;
  onToast: (msg: string) => void;
  onClose: () => void;
}

const MAX_AUTO_PAGES = 50;

export const YouTubeChannelModal: React.FC<YouTubeChannelModalProps> = ({
  channel: initialChannel,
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
  onSelectChannel,
  onToast,
  onClose,
}) => {
  const es = resolveLanguage(lang) === 'es';
  const [channelInfo, setChannelInfo] = useState<YouTubeChannelSummary | null>(initialChannel);
  const [activeTab, setActiveTab] = useState<YouTubeChannelTabId>('videos');
  const [availableTabs, setAvailableTabs] = useState<YouTubeChannelTabId[]>(['videos', 'playlists', 'about']);

  // Per-tab cache so switching tabs keeps already-loaded content
  const [tabItems, setTabItems] = useState<Record<string, ChannelTrack[]>>({});
  const [tabPlaylists, setTabPlaylists] = useState<YouTubeChannelPlaylist[]>([]);
  const [tabCont, setTabCont] = useState<Record<string, string | null>>({});
  const [tabHasMore, setTabHasMore] = useState<Record<string, boolean>>({});
  const [artistProfile, setArtistProfile] = useState<YouTubeArtistFocusResponse | null>(null);
  const [loadingArtistItemId, setLoadingArtistItemId] = useState<string | null>(null);
  const [loadingTab, setLoadingTab] = useState<boolean>(false);
  const [loadingMore, setLoadingMore] = useState<boolean>(false);
  const [loadingAll, setLoadingAll] = useState<boolean>(false);
  const [loadedPagesCount, setLoadedPagesCount] = useState<number>(0);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Filter / sort within loaded items
  const [filterText, setFilterText] = useState('');
  const [sortOrder, setSortOrder] = useState<SortOrder>('default');
  const [copiedId, setCopiedId] = useState(false);
  const [bioExpanded, setBioExpanded] = useState(false);

  // Nested playlist detail when clicking a channel playlist
  const [openPlaylist, setOpenPlaylist] = useState<{
    playlist: YouTubeChannelPlaylist;
    tracks: Track[];
    loading: boolean;
  } | null>(null);
  const [loadingPlaylistId, setLoadingPlaylistId] = useState<string | null>(null);
  const [playingPlaylistId, setPlayingPlaylistId] = useState<string | null>(null);
  const [loadedPlaylistIds, setLoadedPlaylistIds] = useState<Record<string, number>>({});
  const [indexActive, setIndexActive] = useState(false);
  const [indexMode, setIndexMode] = useState<ProfileIndexMode>('auto');
  const [indexedIds, setIndexedIds] = useState<Set<string>>(() => new Set());

  const playlistCacheRef = useRef<Map<string, { title: string; tracks: Track[] }>>(new Map());
  const stopLoadAllRef = useRef(false);
  const activeChannelIdRef = useRef<string | null>(initialChannel?.id || null);
  const autoPagedKeysRef = useRef<Set<string>>(new Set());
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const sentinelRef = useRef<HTMLDivElement | null>(null);
  const swipeStartRef = useRef<{ x: number; y: number; time: number } | null>(null);

  // Reset when channel changes
  useEffect(() => {
    activeChannelIdRef.current = initialChannel?.id || null;
    autoPagedKeysRef.current.clear();
    stopLoadAllRef.current = true;
    playlistCacheRef.current.clear();
    setChannelInfo(initialChannel);
    setActiveTab('videos');
    setAvailableTabs(['videos', 'playlists', 'about']);
    setTabItems({});
    setTabPlaylists([]);
    setTabCont({});
    setTabHasMore({});
    setArtistProfile(null);
    setBioExpanded(false);
    setLoadingTab(false);
    setLoadingMore(false);
    setLoadingAll(false);
    setLoadedPagesCount(0);
    setErrorMsg(null);
    setFilterText('');
    setSortOrder('default');
    setOpenPlaylist(null);
    setLoadingPlaylistId(null);
    setPlayingPlaylistId(null);
    setLoadedPlaylistIds({});
    setIndexActive(false);
    setIndexMode('auto');
    setIndexedIds(new Set());
  }, [initialChannel?.id]);

  // Cancel auto-loading on unmount
  useEffect(() => {
    return () => {
      stopLoadAllRef.current = true;
    };
  }, []);

  const mergeUniqueTracks = (prev: ChannelTrack[], incoming: ChannelTrack[]): ChannelTrack[] => {
    const seen = new Set(prev.map((t) => t.youtubeId || t.id));
    const next = [...prev];
    for (const item of incoming) {
      const k = item.youtubeId || item.id;
      if (!k || seen.has(k)) continue;
      seen.add(k);
      next.push(item);
    }
    return next;
  };

  const mergeUniquePlaylists = (
    prev: YouTubeChannelPlaylist[],
    incoming: YouTubeChannelPlaylist[]
  ): YouTubeChannelPlaylist[] => {
    const seen = new Set(prev.map((p) => p.id));
    const next = [...prev];
    for (const item of incoming) {
      if (!item.id || seen.has(item.id)) continue;
      seen.add(item.id);
      next.push(item);
    }
    return next;
  };

  const fetchTabInitial = useCallback(
    async (chId: string, tab: YouTubeChannelTabId, seedName?: string, seedCover?: string) => {
      setLoadingTab(true);
      setErrorMsg(null);
      try {
        const params = new URLSearchParams({ id: chId, tab });
        if (seedName) params.set('name', seedName);
        if (seedCover) params.set('cover', seedCover);
        const dataFromApi = await safeApiFetchJson<YouTubeChannelContentResponse>(
          appendPipedParam(`/api/yt-channel?${params.toString()}`),
          { timeoutMs: 12000, headers: getPipedHeaders() }
        );
        const hasUsefulApi =
          dataFromApi &&
          (tab === 'about'
            ? Boolean(dataFromApi.channel)
            : tab === 'playlists'
            ? (dataFromApi.playlists?.length || 0) > 0
            : (dataFromApi.items?.length || 0) > 0);
        const data = hasUsefulApi
          ? dataFromApi
          : (await fetchPipedChannelDirect(chId, tab, seedName, seedCover)) || dataFromApi;
        if (!data) {
          setErrorMsg(es ? 'No se pudo conectar con Piped / YouTube' : 'Could not reach Piped / YouTube');
          return;
        }
        if (data.channel) {
          setChannelInfo((prev) => ({
            ...(prev || data.channel!),
            ...data.channel!,
            cover: data.channel!.cover || prev?.cover || '',
            banner: data.channel!.banner || prev?.banner,
            description: data.channel!.description || prev?.description,
            subscribers: data.channel!.subscribers || prev?.subscribers,
            videoCount: data.channel!.videoCount || prev?.videoCount,
            handle: data.channel!.handle || prev?.handle,
          }));
        }
        if (Array.isArray(data.availableTabs) && data.availableTabs.length > 0) {
          setAvailableTabs(data.availableTabs);
        }
        if (tab === 'playlists') {
          setTabPlaylists(Array.isArray(data.playlists) ? data.playlists : []);
        } else if (tab !== 'about') {
          const items = Array.isArray(data.items) ? (data.items as ChannelTrack[]) : [];
          setTabItems((prev) => ({ ...prev, [tab]: items }));
        }
        setTabCont((prev) => ({ ...prev, [tab]: data.continuation || null }));
        setTabHasMore((prev) => ({ ...prev, [tab]: Boolean(data.hasMore && data.continuation) }));
      } catch {
        setErrorMsg(es ? 'Error cargando contenido del canal' : 'Failed to load channel content');
      } finally {
        setLoadingTab(false);
      }
    },
    [es]
  );

  // Trigger initial load for activeTab if not yet loaded
  useEffect(() => {
    if (!initialChannel?.id) return;
    const alreadyLoaded =
      activeTab === 'playlists'
        ? tabPlaylists.length > 0 || tabCont.playlists !== undefined
        : activeTab === 'about'
        ? Boolean(channelInfo?.description && channelInfo?.joinedText)
        : tabItems[activeTab] !== undefined;
    if (alreadyLoaded) return;
    void fetchTabInitial(initialChannel.id, activeTab, initialChannel.title, initialChannel.cover);
  }, [initialChannel?.id, activeTab]);

  // Background preload for playlists, shorts, streams, and about/bio via Piped so everything populates immediately
  useEffect(() => {
    if (!initialChannel?.id) return;
    let cancelled = false;
    const chId = initialChannel.id;
    const preloadExtra = async (tab: 'playlists' | 'shorts' | 'streams' | 'about') => {
      const apiRes = await safeApiFetchJson<YouTubeChannelContentResponse>(
        appendPipedParam(
          `/api/yt-channel?id=${encodeURIComponent(chId)}&tab=${tab}&name=${encodeURIComponent(initialChannel.title || '')}`
        ),
        { timeoutMs: 11000, headers: getPipedHeaders() }
      );
      const hasApi =
        apiRes &&
        (tab === 'about'
          ? Boolean(apiRes.channel?.description || apiRes.channel?.joinedText || apiRes.channel?.country)
          : tab === 'playlists'
          ? (apiRes.playlists?.length || 0) > 0
          : (apiRes.items?.length || 0) > 0);
      const res = hasApi
        ? apiRes
        : (await fetchPipedChannelDirect(chId, tab, initialChannel.title, initialChannel.cover)) || apiRes;
      if (cancelled || activeChannelIdRef.current !== chId || !res) return;
      if (Array.isArray(res.availableTabs) && res.availableTabs.length > 0) {
        setAvailableTabs((prev) => Array.from(new Set([...prev, ...res.availableTabs!])));
      }
      if (res.channel) {
        setChannelInfo((prev) => ({
          ...(prev || res.channel!),
          ...res.channel!,
          cover: res.channel!.cover || prev?.cover || '',
          banner: res.channel!.banner || prev?.banner,
          description: res.channel!.description || prev?.description,
          subscribers: res.channel!.subscribers || prev?.subscribers,
          videoCount: res.channel!.videoCount || prev?.videoCount,
          handle: res.channel!.handle || prev?.handle,
          joinedText: res.channel!.joinedText || prev?.joinedText,
          country: res.channel!.country || prev?.country,
        }));
      }
      if (tab === 'playlists' && Array.isArray(res.playlists) && res.playlists.length > 0) {
        setTabPlaylists((prev) => (prev.length > 0 ? prev : res.playlists));
        setTabCont((prev) => (prev.playlists !== undefined ? prev : { ...prev, playlists: res.continuation || null }));
        setTabHasMore((prev) =>
          prev.playlists !== undefined ? prev : { ...prev, playlists: Boolean(res.hasMore && res.continuation) }
        );
      } else if ((tab === 'shorts' || tab === 'streams') && Array.isArray(res.items) && res.items.length > 0) {
        setTabItems((prev) => (prev[tab]?.length ? prev : { ...prev, [tab]: res.items as ChannelTrack[] }));
        setTabCont((prev) => (prev[tab] !== undefined ? prev : { ...prev, [tab]: res.continuation || null }));
        setTabHasMore((prev) =>
          prev[tab] !== undefined ? prev : { ...prev, [tab]: Boolean(res.hasMore && res.continuation) }
        );
      }
    };
    void preloadExtra('playlists');
    void preloadExtra('shorts');
    void preloadExtra('streams');
    void preloadExtra('about');
    return () => {
      cancelled = true;
    };
  }, [initialChannel?.id]);

  // Auto-load extra musical continuation pages (songs/videos + playlists) in background via Piped
  useEffect(() => {
    const chId = initialChannel?.id;
    const initialToken = tabCont.videos;
    if (!chId || !initialToken) return;
    const runKey = `${chId}:videos`;
    if (autoPagedKeysRef.current.has(runKey)) return;
    autoPagedKeysRef.current.add(runKey);
    let cancelled = false;
    void (async () => {
      let token: string | null = initialToken;
      for (let page = 0; page < 3; page += 1) {
        if (!token || cancelled || activeChannelIdRef.current !== chId) break;
        const directRes: YouTubeChannelContentResponse | null = token.startsWith('piped::')
          ? await fetchPipedNextPageDirect(chId, 'videos', token, initialChannel.title, initialChannel.cover || '')
          : null;
        const data: YouTubeChannelContentResponse | null =
          directRes ||
          (await safeApiFetchJson<YouTubeChannelContentResponse>('/api/yt-channel/page', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', ...getPipedHeaders() },
            body: JSON.stringify({
              id: chId,
              tab: 'videos',
              continuation: token,
              name: initialChannel.title,
              cover: initialChannel.cover || '',
            }),
            timeoutMs: 12000,
          }));
        if (cancelled || activeChannelIdRef.current !== chId || !data) break;
        const incoming: ChannelTrack[] = Array.isArray(data.items) ? (data.items as ChannelTrack[]) : [];
        if (incoming.length > 0) {
          setTabItems((prev) => ({
            ...prev,
            videos: mergeUniqueTracks(prev.videos || [], incoming),
          }));
        }
        token = data.hasMore && data.continuation && incoming.length > 0 ? data.continuation : null;
        setTabCont((prev) => ({ ...prev, videos: token }));
        setTabHasMore((prev) => ({ ...prev, videos: Boolean(token) }));
        if (!token || incoming.length === 0) break;
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [initialChannel?.id, tabCont.videos]);

  useEffect(() => {
    const chId = initialChannel?.id;
    const initialToken = tabCont.playlists;
    if (!chId || !initialToken) return;
    const runKey = `${chId}:playlists`;
    if (autoPagedKeysRef.current.has(runKey)) return;
    autoPagedKeysRef.current.add(runKey);
    let cancelled = false;
    void (async () => {
      let token: string | null = initialToken;
      for (let page = 0; page < 2; page += 1) {
        if (!token || cancelled || activeChannelIdRef.current !== chId) break;
        const directRes: YouTubeChannelContentResponse | null = token.startsWith('piped::')
          ? await fetchPipedNextPageDirect(chId, 'playlists', token, initialChannel.title, initialChannel.cover || '')
          : null;
        const data: YouTubeChannelContentResponse | null =
          directRes ||
          (await safeApiFetchJson<YouTubeChannelContentResponse>('/api/yt-channel/page', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', ...getPipedHeaders() },
            body: JSON.stringify({
              id: chId,
              tab: 'playlists',
              continuation: token,
              name: initialChannel.title,
              cover: initialChannel.cover || '',
            }),
            timeoutMs: 12000,
          }));
        if (cancelled || activeChannelIdRef.current !== chId || !data) break;
        const incoming: YouTubeChannelPlaylist[] = Array.isArray(data.playlists) ? data.playlists : [];
        if (incoming.length > 0) {
          setTabPlaylists((prev) => mergeUniquePlaylists(prev, incoming));
        }
        token = data.hasMore && data.continuation && incoming.length > 0 ? data.continuation : null;
        setTabCont((prev) => ({ ...prev, playlists: token }));
        setTabHasMore((prev) => ({ ...prev, playlists: Boolean(token) }));
        if (!token || incoming.length === 0) break;
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [initialChannel?.id, tabCont.playlists]);

  const loadNextPage = useCallback(
    async (tab: YouTubeChannelTabId, overrideToken?: string | null): Promise<{ nextToken: string | null; added: number }> => {
      const ch = channelInfo || initialChannel;
      const token = overrideToken !== undefined ? overrideToken : tabCont[tab];
      if (!ch || !token || tab === 'about') return { nextToken: null, added: 0 };

      setLoadingMore(true);
      try {
        const directRes = token.startsWith('piped::')
          ? await fetchPipedNextPageDirect(ch.id, tab, token, ch.title, ch.cover || '')
          : null;
        const data =
          directRes ||
          (await safeApiFetchJson<YouTubeChannelContentResponse>('/api/yt-channel/page', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', ...getPipedHeaders() },
            body: JSON.stringify({
              id: ch.id,
              tab,
              continuation: token,
              name: ch.title,
              cover: ch.cover || '',
            }),
            timeoutMs: 14000,
          }));
        if (!data) {
          setTabHasMore((prev) => ({ ...prev, [tab]: false }));
          return { nextToken: null, added: 0 };
        }
        let added = 0;
        if (tab === 'playlists') {
          const incoming = Array.isArray(data.playlists) ? data.playlists : [];
          added = incoming.length;
          setTabPlaylists((prev) => mergeUniquePlaylists(prev, incoming));
        } else {
          const incoming = Array.isArray(data.items) ? (data.items as ChannelTrack[]) : [];
          added = incoming.length;
          setTabItems((prev) => ({
            ...prev,
            [tab]: mergeUniqueTracks(prev[tab] || [], incoming),
          }));
        }
        const nextTok = data.hasMore && data.continuation && added > 0 ? data.continuation : null;
        setTabCont((prev) => ({ ...prev, [tab]: nextTok }));
        setTabHasMore((prev) => ({ ...prev, [tab]: Boolean(nextTok) }));
        return { nextToken: nextTok, added };
      } catch {
        setTabHasMore((prev) => ({ ...prev, [tab]: false }));
        return { nextToken: null, added: 0 };
      } finally {
        setLoadingMore(false);
      }
    },
    [channelInfo, initialChannel, tabCont]
  );

  // Namida-style "Cargar todo": continuously fetches all continuation pages until finished or stopped
  const handleLoadAll = useCallback(async () => {
    if (loadingAll) {
      stopLoadAllRef.current = true;
      setLoadingAll(false);
      return;
    }
    if (activeTab === 'about') return;
    let token = tabCont[activeTab] || null;
    if (!token) {
      onToast(es ? 'Ya está todo el contenido cargado' : 'All content is already loaded');
      return;
    }
    stopLoadAllRef.current = false;
    setLoadingAll(true);
    setLoadedPagesCount(1);
    let pages = 0;
    let totalAdded = 0;
    while (token && !stopLoadAllRef.current && pages < MAX_AUTO_PAGES) {
      pages += 1;
      setLoadedPagesCount(pages + 1);
      const result = await loadNextPage(activeTab, token);
      totalAdded += result.added;
      token = result.nextToken;
      if (result.added === 0) break;
    }
    const stoppedManually = stopLoadAllRef.current;
    stopLoadAllRef.current = false;
    setLoadingAll(false);
    setLoadedPagesCount(0);
    if (!stoppedManually) {
      onToast(
        es
          ? `Carga completada (+${totalAdded} elementos)`
          : `Finished loading (+${totalAdded} items)`
      );
    } else {
      onToast(es ? 'Carga detenida' : 'Loading paused');
    }
  }, [activeTab, es, loadNextPage, loadingAll, onToast, tabCont]);

  // Infinite scroll sentinel
  useEffect(() => {
    const el = sentinelRef.current;
    const root = scrollContainerRef.current;
    if (!el || !root || activeTab === 'about' || openPlaylist || typeof IntersectionObserver === 'undefined') return;
    if (!tabHasMore[activeTab] || loadingMore || loadingTab || loadingAll) return;

    const obs = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          void loadNextPage(activeTab);
        }
      },
      { root, rootMargin: '280px' }
    );
    obs.observe(el);
    return () => obs.disconnect();
  }, [activeTab, loadNextPage, loadingAll, loadingMore, loadingTab, openPlaylist, tabHasMore]);

  const fetchPlaylistTracks = useCallback(
    async (playlist: YouTubeChannelPlaylist): Promise<{ title: string; tracks: Track[] }> => {
      const cached = playlistCacheRef.current.get(playlist.id);
      if (cached) return cached;
      const data = await safeApiFetchJson<{ title?: string; tracks?: Track[] }>(
        appendPipedParam(`/api/playlist?listId=${encodeURIComponent(playlist.id)}`),
        { timeoutMs: 18000, headers: getPipedHeaders() }
      );
      const apiTracks = Array.isArray(data?.tracks) ? data!.tracks! : [];
      const fallback = apiTracks.length > 0 ? null : await fetchPipedPlaylistDirect(playlist.id);
      const result = {
        title: fallback?.title || data?.title || playlist.title,
        tracks: apiTracks.length > 0 ? apiTracks : fallback?.tracks || [],
      };
      if (result.tracks.length > 0) {
        playlistCacheRef.current.set(playlist.id, result);
        setLoadedPlaylistIds((prev) => ({ ...prev, [playlist.id]: result.tracks.length }));
      }
      return result;
    },
    []
  );

  const handleOpenPlaylist = useCallback(
    async (playlist: YouTubeChannelPlaylist) => {
      const cached = playlistCacheRef.current.get(playlist.id);
      if (cached) {
        setOpenPlaylist({
          playlist: { ...playlist, title: cached.title },
          tracks: cached.tracks,
          loading: false,
        });
        return;
      }
      setOpenPlaylist({ playlist, tracks: [], loading: true });
      try {
        const result = await fetchPlaylistTracks(playlist);
        setOpenPlaylist({
          playlist: { ...playlist, title: result.title },
          tracks: result.tracks,
          loading: false,
        });
        if (!result.tracks.length) {
          onToast(es ? 'Esta playlist no devolvió pistas disponibles' : 'This playlist returned no playable tracks');
        }
      } catch {
        setOpenPlaylist({ playlist, tracks: [], loading: false });
        onToast(es ? 'No se pudo cargar la playlist' : 'Could not load playlist');
      }
    },
    [es, fetchPlaylistTracks, onToast]
  );

  const handlePlayPlaylistDirect = useCallback(
    async (playlist: YouTubeChannelPlaylist) => {
      if (playingPlaylistId === playlist.id) return;
      setPlayingPlaylistId(playlist.id);
      try {
        const result = await fetchPlaylistTracks(playlist);
        if (!result.tracks.length) {
          onToast(es ? 'Esta playlist no devolvió pistas disponibles' : 'This playlist returned no playable tracks');
          return;
        }
        onPlayQueue(result.tracks, 0);
        onToast(
          es
            ? `Reproduciendo ${result.title} (${result.tracks.length} pistas)`
            : `Playing ${result.title} (${result.tracks.length} tracks)`
        );
      } catch {
        onToast(es ? 'No se pudo cargar la playlist' : 'Could not load playlist');
      } finally {
        setPlayingPlaylistId((curr) => (curr === playlist.id ? null : curr));
      }
    },
    [es, fetchPlaylistTracks, onPlayQueue, onToast, playingPlaylistId]
  );

  const handleLoadPlaylistDirect = useCallback(
    async (playlist: YouTubeChannelPlaylist) => {
      if (loadingPlaylistId === playlist.id) return;
      if (playlistCacheRef.current.has(playlist.id)) {
        const count = playlistCacheRef.current.get(playlist.id)!.tracks.length;
        onToast(
          es
            ? `${playlist.title} ya cargada (${count} pistas)`
            : `${playlist.title} already loaded (${count} tracks)`
        );
        return;
      }
      setLoadingPlaylistId(playlist.id);
      try {
        const result = await fetchPlaylistTracks(playlist);
        if (!result.tracks.length) {
          onToast(es ? 'No se encontraron pistas en este álbum' : 'No tracks found in this album');
          return;
        }
        onToast(
          es
            ? `Cargadas ${result.tracks.length} pistas de ${result.title}`
            : `Loaded ${result.tracks.length} tracks from ${result.title}`
        );
      } catch {
        onToast(es ? 'Error al cargar el álbum' : 'Failed to load album');
      } finally {
        setLoadingPlaylistId((curr) => (curr === playlist.id ? null : curr));
      }
    },
    [es, fetchPlaylistTracks, loadingPlaylistId, onToast]
  );

  const handleLoadAllPlaylistsTracks = useCallback(async () => {
    if (loadingAll) {
      stopLoadAllRef.current = true;
      setLoadingAll(false);
      return;
    }
    const targetPlaylists = tabPlaylists;
    if (!targetPlaylists.length) {
      void handleLoadAll();
      return;
    }
    // First load any remaining playlist pages if present
    if (tabCont.playlists) {
      await handleLoadAll();
      return;
    }
    const pending = targetPlaylists.filter((p) => !playlistCacheRef.current.has(p.id));
    if (!pending.length) {
      const totalTracks = targetPlaylists.reduce(
        (acc, p) => acc + (playlistCacheRef.current.get(p.id)?.tracks.length || 0),
        0
      );
      onToast(
        es
          ? `Todos los álbumes cargados (${totalTracks} pistas listas)`
          : `All albums loaded (${totalTracks} tracks ready)`
      );
      return;
    }
    stopLoadAllRef.current = false;
    setLoadingAll(true);
    let done = 0;
    let totalTracks = 0;
    for (const pl of pending) {
      if (stopLoadAllRef.current) break;
      done += 1;
      setLoadedPagesCount(done);
      setLoadingPlaylistId(pl.id);
      try {
        const res = await fetchPlaylistTracks(pl);
        totalTracks += res.tracks.length;
      } catch {
        // Continue loading the rest
      }
    }
    const stoppedManually = stopLoadAllRef.current;
    stopLoadAllRef.current = false;
    setLoadingPlaylistId(null);
    setLoadingAll(false);
    setLoadedPagesCount(0);
    onToast(
      stoppedManually
        ? es
          ? 'Carga detenida'
          : 'Loading paused'
        : es
        ? `Álbumes cargados (+${totalTracks} pistas)`
        : `Albums loaded (+${totalTracks} tracks)`
    );
  }, [es, fetchPlaylistTracks, handleLoadAll, loadingAll, onToast, tabCont.playlists, tabPlaylists]);

  const handleShareChannel = useCallback(async () => {
    const ch = channelInfo || initialChannel;
    if (!ch) return;
    const url = buildYouTubeChannelUrl(ch);
    const text = `${ch.title}${ch.handle ? ` (${ch.handle})` : ''} — ${ch.subscribers || 'YouTube'}`;
    if (navigator.share) {
      try {
        await navigator.share({ title: ch.title, text, url });
        return;
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') return;
      }
    }
    try {
      await navigator.clipboard?.writeText(`${text}\n${url}`);
      onToast(es ? 'Enlace del canal copiado' : 'Channel link copied');
    } catch {
      onToast(es ? 'No se pudo copiar el enlace' : 'Could not copy link');
    }
  }, [channelInfo, es, initialChannel, onToast]);

  useEffect(() => {
    if (!initialChannel?.title) {
      setArtistProfile(null);
      return;
    }
    let cancelled = false;
    setArtistProfile(null);
    const params = new URLSearchParams();
    if (initialChannel.id) params.set('id', initialChannel.id);
    params.set('q', initialChannel.title);
    void (async () => {
      const apiRes = await safeApiFetchJson<YouTubeArtistFocusResponse>(
        appendPipedParam(`/api/yt-artist?${params.toString()}`),
        { timeoutMs: 12000, headers: getPipedHeaders() }
      );
      const hasApiData =
        apiRes?.artist &&
        ((apiRes.topSongs?.length || 0) > 0 ||
          (apiRes.albums?.length || 0) > 0 ||
          (apiRes.playlists?.length || 0) > 0);
      const pipedFallback = hasApiData
        ? null
        : await fetchPipedArtistDirect(initialChannel.id, initialChannel.title);
      const res: YouTubeArtistFocusResponse | null = hasApiData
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
      if (cancelled || !res?.artist) return;
      setArtistProfile(res);
    })();
    return () => {
      cancelled = true;
    };
  }, [initialChannel?.id, initialChannel?.title]);

  const handleOpenArtistProfileItem = useCallback(
    async (item: YouTubeArtistCollectionItem) => {
      if (loadingArtistItemId) return;
      setLoadingArtistItemId(item.id);
      try {
        if (item.kind === 'artist') {
          if (onSelectChannel && item.id) {
            onSelectChannel({
              id: item.id,
              title: item.title,
              cover: item.cover,
              subtitle: item.subtitle,
            });
            return;
          }
          const apiData = await safeApiFetchJson<YouTubeArtistFocusResponse>(
            appendPipedParam(
              `/api/yt-artist?id=${encodeURIComponent(item.id)}&q=${encodeURIComponent(item.title)}`
            ),
            { timeoutMs: 12000, headers: getPipedHeaders() }
          );
          const data =
            apiData?.topSongs?.length
              ? apiData
              : (await fetchPipedArtistDirect(item.id, item.title)) || apiData;
          const tracks = Array.isArray(data?.topSongs) ? data.topSongs : [];
          if (tracks.length > 0) {
            onPlayQueue(tracks, 0);
            onToast(
              es
                ? `Reproduciendo ${item.title} (${tracks.length})`
                : `Playing ${item.title} (${tracks.length})`
            );
          } else {
            onToast(es ? 'No se encontraron pistas para este artista' : 'No tracks found for this artist');
          }
          return;
        }
        const rawListId = item.id;
        const apiData = await safeApiFetchJson<{ title?: string; tracks?: Track[] }>(
          appendPipedParam(`/api/playlist?listId=${encodeURIComponent(rawListId)}`),
          { timeoutMs: 15000, headers: getPipedHeaders() }
        );
        const apiTracks = Array.isArray(apiData?.tracks) ? apiData.tracks : [];
        const fallback = apiTracks.length > 0 ? null : await fetchPipedPlaylistDirect(rawListId);
        const tracks = apiTracks.length > 0 ? apiTracks : fallback?.tracks || [];
        if (tracks.length > 0) {
          setOpenPlaylist({
            playlist: {
              id: rawListId,
              title: fallback?.title || apiData?.title || item.title,
              cover: item.cover,
              subtitle: item.subtitle,
            },
            tracks,
            loading: false,
          });
        } else {
          onToast(es ? 'No se encontraron pistas en este lanzamiento' : 'No tracks found in this release');
        }
      } catch {
        onToast(es ? 'No se pudo cargar el contenido' : 'Could not load content');
      } finally {
        setLoadingArtistItemId(null);
      }
    },
    [es, loadingArtistItemId, onPlayQueue, onSelectChannel, onToast]
  );

  const currentTracks = useMemo(() => {
    const tabRaw = (tabItems[activeTab] || []) as ChannelTrack[];
    const raw =
      tabRaw.length > 0
        ? tabRaw
        : activeTab === 'videos' && (artistProfile?.topSongs?.length || 0) > 0
        ? (artistProfile!.topSongs as ChannelTrack[])
        : tabRaw;
    const q = filterText.trim().toLowerCase();
    const filtered = q
      ? raw.filter((t) => String(t.title || '').toLowerCase().includes(q))
      : raw;
    if (sortOrder === 'az') {
      return [...filtered].sort((a, b) =>
        a.title.localeCompare(b.title, undefined, { sensitivity: 'base', numeric: true })
      );
    }
    if (sortOrder === 'longest') {
      return [...filtered].sort((a, b) => (b.duration || 0) - (a.duration || 0));
    }
    if (sortOrder === 'shortest') {
      return [...filtered].sort((a, b) => (a.duration || 0) - (b.duration || 0));
    }
    return filtered;
  }, [activeTab, artistProfile, filterText, sortOrder, tabItems]);

  const filteredPlaylists = useMemo(() => {
    const seen = new Set<string>();
    const combined: YouTubeChannelPlaylist[] = [];
    for (const p of tabPlaylists) {
      if (!p?.id || seen.has(p.id)) continue;
      seen.add(p.id);
      combined.push(p);
    }
    for (const item of [
      ...(artistProfile?.albums || []),
      ...(artistProfile?.singles || []),
      ...(artistProfile?.playlists || []),
    ]) {
      if (!item?.id || seen.has(item.id)) continue;
      seen.add(item.id);
      combined.push({
        id: item.id,
        title: item.title,
        subtitle: item.subtitle,
        cover: item.cover,
      });
    }
    const q = filterText.trim().toLowerCase();
    const base = q
      ? combined.filter((p) => String(p.title || '').toLowerCase().includes(q))
      : combined;
    if (sortOrder === 'az') {
      return [...base].sort((a, b) =>
        String(a.title || '').localeCompare(String(b.title || ''), undefined, {
          sensitivity: 'base',
          numeric: true,
        })
      );
    }
    return base;
  }, [artistProfile, filterText, sortOrder, tabPlaylists]);

  const indexableTracks = useMemo<Track[]>(() => {
    if (openPlaylist) return openPlaylist.tracks;
    if (activeTab === 'playlists') {
      const seen = new Set<string>();
      const out: Track[] = [];
      for (const pl of filteredPlaylists) {
        const cached = playlistCacheRef.current.get(pl.id);
        if (!cached) continue;
        for (const tr of cached.tracks) {
          const k = tr.id || tr.youtubeId;
          if (!k || seen.has(k)) continue;
          seen.add(k);
          out.push(tr);
        }
      }
      return out;
    }
    if (activeTab === 'about') {
      return (tabItems.videos?.length ? tabItems.videos : artistProfile?.topSongs || []) as Track[];
    }
    return currentTracks;
  }, [activeTab, artistProfile, currentTracks, filteredPlaylists, loadedPlaylistIds, openPlaylist, tabItems.videos]);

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

  const triggerAutoIndexLoad = useCallback(() => {
    if (openPlaylist || loadingAll) return;
    if (activeTab === 'playlists') {
      if (tabCont.playlists || tabPlaylists.some((p) => loadedPlaylistIds[p.id] === undefined)) {
        void handleLoadAllPlaylistsTracks();
      }
    } else if (activeTab !== 'about' && tabCont[activeTab]) {
      void handleLoadAll();
    }
  }, [activeTab, handleLoadAll, handleLoadAllPlaylistsTracks, loadedPlaylistIds, loadingAll, openPlaylist, tabCont, tabPlaylists]);

  if (!initialChannel) return null;
  const ch = channelInfo || initialChannel;
  const isSub = subscribedIds.has(ch.id);
  const channelUrl = buildYouTubeChannelUrl(ch);
  const hasMoreCurrent = Boolean(tabHasMore[activeTab] && tabCont[activeTab]);
  const loadedCountForActive =
    activeTab === 'playlists' ? filteredPlaylists.length : currentTracks.length;
  const videosMergedCount =
    (tabItems.videos || []).length > 0
      ? (tabItems.videos || []).length
      : artistProfile?.topSongs?.length || 0;
  const biographyText = (artistProfile?.artist?.description || ch.description || '').trim();
  const channelDescText =
    ch.description && ch.description.trim() !== biographyText ? ch.description.trim() : '';

  const tabMeta: Record<YouTubeChannelTabId, { label: string; icon: React.ReactNode }> = {
    videos: { label: es ? 'Vídeos' : 'Videos', icon: <Tv className="w-3.5 h-3.5" /> },
    shorts: { label: 'Shorts', icon: <Film className="w-3.5 h-3.5" /> },
    streams: { label: es ? 'Directos' : 'Live', icon: <Radio className="w-3.5 h-3.5" /> },
    playlists: { label: 'Playlists', icon: <ListMusic className="w-3.5 h-3.5" /> },
    about: { label: es ? 'Info' : 'About', icon: <Info className="w-3.5 h-3.5" /> },
  };

  return (
    <div
      className="fixed inset-0 z-[90] bg-[#070708] flex flex-col"
      role="dialog"
      aria-modal="true"
      aria-label={ch.title}
    >
      {/* Top sticky navigation bar */}
      <div className="sticky top-0 z-20 flex items-center justify-between gap-2 px-3 sm:px-4 h-14 bg-[#070708]/85 backdrop-blur-xl border-b border-white/[0.06] shrink-0">
        <button
          type="button"
          onClick={() => {
            if (openPlaylist) {
              setOpenPlaylist(null);
            } else {
              stopLoadAllRef.current = true;
              onClose();
            }
          }}
          className="h-9 px-3 rounded-full bg-white/[0.07] hover:bg-white/[0.14] border border-white/[0.10] text-white inline-flex items-center gap-1.5 text-xs font-semibold shrink-0 transition-colors"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>{openPlaylist ? (es ? 'Canal' : 'Channel') : (es ? 'Volver' : 'Back')}</span>
        </button>

        <p className="text-sm font-semibold text-white truncate flex-1 text-center px-1">
          {openPlaylist ? openPlaylist.playlist.title : ch.title}
        </p>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={() => void handleShareChannel()}
            className="w-9 h-9 rounded-full bg-white/[0.07] hover:bg-white/[0.14] border border-white/[0.10] text-zinc-200 flex items-center justify-center transition-colors"
            aria-label={es ? 'Compartir canal' : 'Share channel'}
          >
            <Share2 className="w-4 h-4" />
          </button>
          <a
            href={channelUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="w-9 h-9 rounded-full bg-white/[0.07] hover:bg-white/[0.14] border border-white/[0.10] text-zinc-200 flex items-center justify-center transition-colors"
            aria-label={es ? 'Abrir en YouTube' : 'Open on YouTube'}
            title="YouTube"
          >
            <ExternalLink className="w-4 h-4" />
          </a>
        </div>
      </div>

      {/* Scrollable Body */}
      <div
        ref={scrollContainerRef}
        className="flex-1 overflow-y-auto overscroll-contain pb-28"
        onTouchStart={(e) => {
          if (e.touches.length !== 1) return;
          swipeStartRef.current = {
            x: e.touches[0].clientX,
            y: e.touches[0].clientY,
            time: Date.now(),
          };
        }}
        onTouchEnd={(e) => {
          const st = swipeStartRef.current;
          swipeStartRef.current = null;
          if (!st || e.changedTouches.length !== 1 || openPlaylist || activeTab === 'about') return;
          const t = e.changedTouches[0];
          const dy = t.clientY - st.y;
          const dx = t.clientX - st.x;
          const el = scrollContainerRef.current;
          const nearBottom = el ? el.scrollHeight - el.scrollTop - el.clientHeight < 360 : false;
          if (
            nearBottom &&
            dy < -48 &&
            Math.abs(dy) > Math.abs(dx) &&
            Date.now() - st.time < 900 &&
            hasMoreCurrent &&
            !loadingMore &&
            !loadingAll
          ) {
            void loadNextPage(activeTab);
          }
        }}
      >
        {/* Top Profile Indexation Mode */}
        <div className="max-w-3xl mx-auto px-4 pt-3 pb-1">
          <ProfileIndexationBar
            active={indexActive}
            mode={indexMode}
            selectedCount={selectedIndexedTracks.length}
            totalCount={indexableTracks.length}
            indexingBusy={loadingTab || loadingMore || loadingAll || Boolean(openPlaylist?.loading)}
            accentColor={accentColor}
            es={es}
            onToggleActive={() => {
              const nextActive = !indexActive;
              setIndexActive(nextActive);
              if (nextActive && indexMode === 'auto') {
                setIndexedIds(new Set(indexableTracks.map((t) => t.id)));
                triggerAutoIndexLoad();
              }
            }}
            onModeChange={(nextMode) => {
              setIndexMode(nextMode);
              if (nextMode === 'auto') {
                setIndexedIds(new Set(indexableTracks.map((t) => t.id)));
                triggerAutoIndexLoad();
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
            onSavePlaylistSelected={() => {
              if (!selectedIndexedTracks.length) return;
              const label = openPlaylist ? openPlaylist.playlist.title : ch.title;
              onSaveAsPlaylist(
                `${label} · ${es ? 'Selección' : 'Selection'}`,
                `${selectedIndexedTracks.length} ${es ? 'pistas indexadas' : 'indexed tracks'}`,
                selectedIndexedTracks
              );
            }}
          />
        </div>

        {/* Nested Playlist View */}
        {openPlaylist ? (
          <div className="max-w-3xl mx-auto px-4 pt-4 space-y-4">
            <div className="flex items-start gap-3.5">
              <CoverArt
                src={openPlaylist.playlist.cover}
                alt={openPlaylist.playlist.title}
                className="w-24 h-24 shrink-0"
                rounded="rounded-2xl"
              />
              <div className="min-w-0 flex-1 space-y-1.5">
                <h2 className="text-lg font-bold text-white leading-tight line-clamp-2">
                  {openPlaylist.playlist.title}
                </h2>
                <p className="text-xs text-zinc-400">
                  {ch.title} · {openPlaylist.tracks.length} {es ? 'pistas' : 'tracks'}
                </p>
                {openPlaylist.tracks.length > 0 && (
                  <div className="flex flex-wrap gap-2 pt-1.5">
                    <button
                      type="button"
                      onClick={() => onPlayQueue(openPlaylist.tracks, 0)}
                      className="h-9 px-4 rounded-full bg-white text-black text-xs font-semibold inline-flex items-center gap-1.5"
                    >
                      <Play className="w-3.5 h-3.5 fill-current" />
                      <span>{es ? 'Reproducir' : 'Play'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        const sh = [...openPlaylist.tracks].sort(() => Math.random() - 0.5);
                        onPlayQueue(sh, 0);
                      }}
                      className="h-9 px-3.5 rounded-full bg-white/[0.08] hover:bg-white/[0.15] border border-white/[0.10] text-white text-xs font-semibold inline-flex items-center gap-1.5"
                    >
                      <Shuffle className="w-3.5 h-3.5" />
                      <span>{es ? 'Aleatorio' : 'Shuffle'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        onSaveAsPlaylist(
                          openPlaylist.playlist.title,
                          `${ch.title} · YouTube`,
                          openPlaylist.tracks
                        )
                      }
                      className="h-9 px-3.5 rounded-full bg-white/[0.08] hover:bg-white/[0.15] border border-white/[0.10] text-white text-xs font-semibold inline-flex items-center gap-1.5"
                    >
                      <Plus className="w-3.5 h-3.5" style={{ color: accentColor }} />
                      <span>{es ? 'Guardar' : 'Save'}</span>
                    </button>
                  </div>
                )}
              </div>
            </div>

            {openPlaylist.loading ? (
              <div className="py-16 flex flex-col items-center gap-3 text-zinc-400">
                <Loader2 className="w-6 h-6 animate-spin" style={{ color: accentColor }} />
                <p className="text-xs">{es ? 'Cargando toda la playlist…' : 'Loading full playlist…'}</p>
              </div>
            ) : openPlaylist.tracks.length === 0 ? (
              <div className="py-14 text-center text-sm text-zinc-500">
                {es ? 'No se encontraron pistas en esta playlist' : 'No tracks found in this playlist'}
              </div>
            ) : (
              <div className="divide-y divide-white/[0.05] rounded-2xl bg-[#0e0e10] border border-white/[0.06] overflow-hidden">
                {openPlaylist.tracks.map((track, idx) => {
                  const active = track.id === currentTrackId;
                  const checked = indexedIds.has(track.id);
                  return (
                    <div
                      key={`${track.id}_${idx}`}
                      {...createTapAndLongPressHandlers(
                        () => (indexActive ? toggleIndexedTrack(track.id) : onPlayQueue(openPlaylist.tracks, idx)),
                        () => onOpenContext(track)
                      )}
                      role="button"
                      tabIndex={0}
                      className={`flex items-center gap-3 px-3.5 py-2.5 cursor-pointer hover:bg-white/[0.04] transition-colors select-none touch-pan-y ${
                        indexActive && checked ? 'bg-white/[0.08]' : active ? 'bg-white/[0.06]' : ''
                      }`}
                    >
                      {indexActive && (
                        <span className="w-5 flex items-center justify-center shrink-0">
                          {checked ? (
                            <CheckSquare className="w-4 h-4" style={{ color: accentColor }} />
                          ) : (
                            <Square className="w-4 h-4 text-zinc-500" />
                          )}
                        </span>
                      )}
                      <CoverArt track={track} alt={track.title} className="w-12 h-12 shrink-0" rounded="rounded-lg" />
                      <div className="min-w-0 flex-1">
                        <p
                          className="text-sm font-semibold truncate"
                          style={active ? { color: accentColor } : undefined}
                        >
                          {track.title}
                        </p>
                        <p className="text-xs text-zinc-400 truncate mt-0.5">{track.artist}</p>
                      </div>
                      <span className="text-xs font-mono-tabular text-zinc-500 shrink-0 hidden sm:inline">
                        {track.duration > 0 ? formatTime(track.duration) : 'LIVE'}
                      </span>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onOpenContext(track);
                        }}
                        className="w-9 h-9 rounded-full flex items-center justify-center text-zinc-400 hover:text-white hover:bg-white/10 shrink-0"
                        aria-label={es ? 'Opciones' : 'Options'}
                      >
                        <MoreVertical className="w-4 h-4" />
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        ) : (
          <div className="max-w-3xl mx-auto pb-8">
            {/* Banner + Avatar Channel Header */}
            <div className="relative">
              {ch.banner ? (
                <div className="h-32 sm:h-44 w-full overflow-hidden relative bg-zinc-900">
                  <img
                    src={ch.banner}
                    alt=""
                    className="w-full h-full object-cover opacity-80"
                    referrerPolicy="no-referrer"
                  />
                  <div className="absolute inset-0 bg-gradient-to-t from-[#070708] via-[#070708]/35 to-transparent" />
                </div>
              ) : (
                <div className="h-10 sm:h-12 w-full bg-gradient-to-b from-white/[0.04] to-transparent" />
              )}

              <div className={`px-4 flex items-end gap-3 ${ch.banner ? '-mt-10 relative z-10' : 'pt-1'}`}>
                <div className="w-20 h-20 sm:w-24 sm:h-24 rounded-full overflow-hidden border-2 border-[#070708] bg-zinc-900 shadow-2xl shrink-0">
                  <CoverArt src={ch.cover} alt={ch.title} className="w-full h-full" rounded="rounded-full" />
                </div>
                <div className="min-w-0 flex-1 pb-1">
                  <div className="flex items-center gap-1.5">
                    <h1 className="text-lg sm:text-xl font-bold text-white truncate">{ch.title}</h1>
                    {ch.verified && <BadgeCheck className="w-4 h-4 text-sky-400 shrink-0" />}
                  </div>
                  <p className="text-xs text-zinc-400 truncate mt-0.5">
                    {[ch.handle, ch.subscribers, ch.videoCount].filter(Boolean).join(' · ') || 'Canal de YouTube'}
                  </p>
                </div>

                {/* Quick Play & Load All icon controls right in the channel profile header */}
                <div className="flex items-center gap-1.5 shrink-0 pb-1">
                  <button
                    type="button"
                    onClick={() => {
                      if (activeTab === 'playlists') {
                        const cachedTracks: Track[] = [];
                        const seen = new Set<string>();
                        for (const pl of filteredPlaylists) {
                          const c = playlistCacheRef.current.get(pl.id);
                          if (!c) continue;
                          for (const tr of c.tracks) {
                            const k = tr.youtubeId || tr.id;
                            if (!k || seen.has(k)) continue;
                            seen.add(k);
                            cachedTracks.push(tr);
                          }
                        }
                        if (cachedTracks.length > 0) {
                          onPlayQueue(cachedTracks, 0);
                          onToast(
                            es
                              ? `Reproduciendo ${cachedTracks.length} pistas cargadas`
                              : `Playing ${cachedTracks.length} loaded tracks`
                          );
                        } else if (filteredPlaylists[0]) {
                          void handlePlayPlaylistDirect(filteredPlaylists[0]);
                        }
                        return;
                      }
                      if (currentTracks.length > 0) {
                        onPlayQueue(currentTracks, 0);
                      } else if ((tabItems.videos || []).length > 0) {
                        onPlayQueue(tabItems.videos, 0);
                      } else if (activeTab !== 'videos') {
                        setActiveTab('videos');
                      } else {
                        onToast(es ? 'Cargando pistas del canal…' : 'Loading channel tracks…');
                      }
                    }}
                    className="w-10 h-10 rounded-full flex items-center justify-center shadow-lg transition-transform active:scale-95 hover:brightness-110"
                    style={{ backgroundColor: accentColor, color: '#070708' }}
                    aria-label={es ? 'Reproducir todo' : 'Play all'}
                    title={es ? 'Reproducir todo' : 'Play all'}
                  >
                    <Play className="w-4 h-4 fill-current ml-0.5" />
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      if (activeTab === 'playlists') {
                        void handleLoadAllPlaylistsTracks();
                      } else if (activeTab === 'about') {
                        setActiveTab('videos');
                        if (tabCont.videos) {
                          void handleLoadAll();
                        }
                      } else {
                        void handleLoadAll();
                      }
                    }}
                    className={`w-10 h-10 rounded-full flex items-center justify-center border transition-colors active:scale-95 ${
                      loadingAll
                        ? 'bg-white text-black border-white'
                        : 'bg-white/[0.08] hover:bg-white/[0.16] border-white/[0.14] text-white'
                    }`}
                    aria-label={
                      loadingAll
                        ? es
                          ? 'Detener carga'
                          : 'Stop loading'
                        : es
                        ? 'Cargar todos'
                        : 'Load all'
                    }
                    title={
                      loadingAll
                        ? es
                          ? 'Detener carga'
                          : 'Stop loading'
                        : es
                        ? 'Cargar todos'
                        : 'Load all'
                    }
                  >
                    {loadingAll ? (
                      <Square className="w-3.5 h-3.5 fill-current" />
                    ) : !hasMoreCurrent &&
                      activeTab !== 'about' &&
                      (activeTab !== 'playlists' ||
                        (tabPlaylists.length > 0 &&
                          tabPlaylists.every((p) => loadedPlaylistIds[p.id] !== undefined))) &&
                      loadedCountForActive > 0 ? (
                      <Check className="w-4 h-4 text-emerald-400" />
                    ) : (
                      <Download className="w-4 h-4" />
                    )}
                  </button>
                </div>
              </div>
            </div>

            {/* Action Capsules */}
            <div
              className="px-4 pt-3.5 flex items-center gap-2 overflow-x-auto no-scrollbar"
              style={{ touchAction: 'pan-x pan-y', WebkitOverflowScrolling: 'touch' }}
            >
              <button
                type="button"
                onClick={() => {
                  onToggleSubscribe({
                    kind: 'channel',
                    id: ch.id,
                    title: ch.title,
                    subtitle: [ch.handle, ch.subscribers].filter(Boolean).join(' · ') || 'Canal de YouTube',
                    cover: ch.cover,
                  });
                  onToast(
                    isSub
                      ? es
                        ? 'Suscripción eliminada'
                        : 'Unsubscribed'
                      : es
                      ? `Suscrito a ${ch.title}`
                      : `Subscribed to ${ch.title}`
                  );
                }}
                className={`h-9 px-4 rounded-full text-xs font-semibold inline-flex items-center gap-1.5 shrink-0 border transition-colors ${
                  isSub
                    ? 'bg-white/[0.10] border-white/[0.18] text-white'
                    : 'bg-white text-black border-white hover:bg-zinc-100'
                }`}
              >
                {isSub ? <BellRing className="w-3.5 h-3.5" /> : <Bell className="w-3.5 h-3.5" />}
                <span>{isSub ? (es ? 'Suscrito' : 'Subscribed') : (es ? 'Suscribirse' : 'Subscribe')}</span>
              </button>

              {activeTab !== 'playlists' && activeTab !== 'about' && currentTracks.length > 0 && (
                <>
                  <button
                    type="button"
                    onClick={() => onPlayQueue(currentTracks, 0)}
                    className="h-9 px-3.5 rounded-full bg-white/[0.08] hover:bg-white/[0.15] border border-white/[0.10] text-white text-xs font-semibold inline-flex items-center gap-1.5 shrink-0 transition-colors"
                  >
                    <Play className="w-3.5 h-3.5 fill-current" style={{ color: accentColor }} />
                    <span>{es ? 'Reproducir' : 'Play all'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const sh = [...currentTracks].sort(() => Math.random() - 0.5);
                      onPlayQueue(sh, 0);
                    }}
                    className="h-9 px-3.5 rounded-full bg-white/[0.08] hover:bg-white/[0.15] border border-white/[0.10] text-white text-xs font-semibold inline-flex items-center gap-1.5 shrink-0 transition-colors"
                  >
                    <Shuffle className="w-3.5 h-3.5" />
                    <span>{es ? 'Aleatorio' : 'Shuffle'}</span>
                  </button>
                </>
              )}

              {activeTab !== 'about' &&
                (hasMoreCurrent ||
                  loadingAll ||
                  (activeTab === 'playlists' &&
                    tabPlaylists.some((p) => loadedPlaylistIds[p.id] === undefined))) && (
                <button
                  type="button"
                  onClick={() =>
                    void (activeTab === 'playlists' ? handleLoadAllPlaylistsTracks() : handleLoadAll())
                  }
                  className={`h-9 px-3.5 rounded-full text-xs font-semibold inline-flex items-center gap-1.5 shrink-0 border transition-colors ${
                    loadingAll
                      ? 'bg-white text-black border-white'
                      : 'bg-white/[0.08] hover:bg-white/[0.15] border-white/[0.10] text-white'
                  }`}
                >
                  {loadingAll ? (
                    <>
                      <Square className="w-3 h-3 fill-current" />
                      <span>
                        {activeTab === 'playlists' && !tabCont.playlists
                          ? es
                            ? `Detener (${loadedPagesCount}/${tabPlaylists.length})`
                            : `Stop (${loadedPagesCount}/${tabPlaylists.length})`
                          : es
                          ? `Detener (${loadedCountForActive} · pág. ${loadedPagesCount})`
                          : `Stop (${loadedCountForActive} · p.${loadedPagesCount})`}
                      </span>
                    </>
                  ) : (
                    <>
                      <Download className="w-3.5 h-3.5" style={{ color: accentColor }} />
                      <span>{es ? 'Cargar todo el musical' : 'Load all music'}</span>
                    </>
                  )}
                </button>
              )}

              {activeTab !== 'playlists' && activeTab !== 'about' && currentTracks.length > 0 && (
                <button
                  type="button"
                  onClick={() =>
                    onSaveAsPlaylist(
                      `${ch.title}${activeTab !== 'videos' ? ` (${tabMeta[activeTab].label})` : ''}`,
                      `${currentTracks.length} ${es ? 'elementos de YouTube' : 'YouTube items'}`,
                      currentTracks
                    )
                  }
                  className="h-9 px-3.5 rounded-full bg-white/[0.08] hover:bg-white/[0.15] border border-white/[0.10] text-white text-xs font-semibold inline-flex items-center gap-1.5 shrink-0 transition-colors"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>{es ? 'Guardar playlist' : 'Save playlist'}</span>
                </button>
              )}
            </div>

            {/* Channel Details Summary Strip */}
            <div
              className="px-4 pt-3 flex items-center gap-2 overflow-x-auto no-scrollbar"
              style={{ touchAction: 'pan-x pan-y', WebkitOverflowScrolling: 'touch' }}
            >
              <button
                type="button"
                onClick={() => setActiveTab('videos')}
                className="shrink-0 rounded-xl bg-white/[0.06] hover:bg-white/[0.11] border border-white/[0.08] px-3 py-1.5 flex items-center gap-2 text-left transition-colors"
              >
                <Music2 className="w-3.5 h-3.5 shrink-0" style={{ color: accentColor }} />
                <div className="leading-tight">
                  <p className="text-xs font-bold text-white font-mono-tabular">
                    {videosMergedCount}
                  </p>
                  <p className="text-[10px] text-zinc-400">{es ? 'Canciones' : 'Songs'}</p>
                </div>
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('playlists')}
                className="shrink-0 rounded-xl bg-white/[0.06] hover:bg-white/[0.11] border border-white/[0.08] px-3 py-1.5 flex items-center gap-2 text-left transition-colors"
              >
                <ListMusic className="w-3.5 h-3.5 shrink-0" style={{ color: accentColor }} />
                <div className="leading-tight">
                  <p className="text-xs font-bold text-white font-mono-tabular">
                    {filteredPlaylists.length}
                  </p>
                  <p className="text-[10px] text-zinc-400">Playlists</p>
                </div>
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('playlists')}
                className="shrink-0 rounded-xl bg-white/[0.06] hover:bg-white/[0.11] border border-white/[0.08] px-3 py-1.5 flex items-center gap-2 text-left transition-colors"
              >
                <Disc3 className="w-3.5 h-3.5 shrink-0 text-zinc-300" />
                <div className="leading-tight">
                  <p className="text-xs font-bold text-white font-mono-tabular">
                    {(artistProfile?.albums?.length || 0) + (artistProfile?.singles?.length || 0)}
                  </p>
                  <p className="text-[10px] text-zinc-400">{es ? 'Álbumes' : 'Albums'}</p>
                </div>
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('about')}
                className="shrink-0 rounded-xl bg-white/[0.06] hover:bg-white/[0.11] border border-white/[0.08] px-3 py-1.5 flex items-center gap-2 text-left transition-colors"
              >
                <Users className="w-3.5 h-3.5 shrink-0 text-zinc-300" />
                <div className="leading-tight">
                  <p className="text-xs font-bold text-white font-mono-tabular">
                    {artistProfile?.relatedArtists?.length || 0}
                  </p>
                  <p className="text-[10px] text-zinc-400">{es ? 'Recomendados' : 'Similar'}</p>
                </div>
              </button>
            </div>

            {/* Artist Recommendations (Positioned Higher Up Above Description & Tabs) */}
            {(artistProfile?.relatedArtists?.length || 0) > 0 && (
              <section className="px-4 pt-3.5 space-y-2">
                <div className="flex items-center justify-between">
                  <h2 className="text-[11px] font-semibold uppercase tracking-wider text-zinc-400 inline-flex items-center gap-1.5">
                    <Users className="w-3.5 h-3.5" style={{ color: accentColor }} />
                    <span>{es ? 'Recomendaciones de artista' : 'Artist recommendations'}</span>
                  </h2>
                  <span className="text-[10px] font-mono-tabular text-zinc-500">
                    {artistProfile!.relatedArtists.length}
                  </span>
                </div>
                <div
                  data-horizontal-scroll="true"
                  className="flex items-start gap-2.5 overflow-x-auto no-scrollbar pb-0.5"
                  style={{ touchAction: 'pan-x pan-y', WebkitOverflowScrolling: 'touch' }}
                >
                  {artistProfile!.relatedArtists.map((rel) => (
                    <button
                      key={`ch_top_rel_${rel.id}`}
                      type="button"
                      onClick={() => void handleOpenArtistProfileItem(rel)}
                      className="w-[76px] shrink-0 flex flex-col items-center gap-1 text-center group"
                    >
                      <div className="relative h-[62px] w-[62px]">
                        <CoverArt
                          src={rel.cover}
                          alt={rel.title}
                          className="h-full w-full border border-white/10 group-hover:border-white/30"
                          rounded="rounded-full"
                        />
                        {loadingArtistItemId === rel.id && (
                          <div className="absolute inset-0 rounded-full bg-black/60 flex items-center justify-center">
                            <Loader2 className="w-4 h-4 animate-spin text-white" />
                          </div>
                        )}
                      </div>
                      <span className="text-[11px] font-medium text-zinc-200 group-hover:text-white truncate w-full">
                        {rel.title}
                      </span>
                    </button>
                  ))}
                </div>
              </section>
            )}

            {/* Channel Description & Biography */}
            {(biographyText || channelDescText) && (
              <section className="px-4 pt-3">
                <div className="rounded-2xl bg-[#0e0e10] border border-white/[0.06] px-3.5 py-2.5 space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[10px] uppercase tracking-wider text-zinc-400 font-semibold">
                      {es ? 'Descripción · Biografía · Acerca de' : 'Description · Biography · About'}
                    </span>
                    {(biographyText.length > 150 || channelDescText.length > 0) && (
                      <button
                        type="button"
                        onClick={() => setBioExpanded((v) => !v)}
                        className="text-[11px] font-semibold"
                        style={{ color: accentColor }}
                      >
                        {bioExpanded ? (es ? 'Ver menos' : 'Show less') : es ? 'Leer más' : 'Read more'}
                      </button>
                    )}
                  </div>
                  <p
                    className={`text-xs text-zinc-300 whitespace-pre-wrap leading-relaxed ${
                      bioExpanded ? '' : 'line-clamp-3'
                    }`}
                  >
                    {biographyText || channelDescText}
                  </p>
                  {bioExpanded && channelDescText && channelDescText !== biographyText && (
                    <p className="text-[11px] text-zinc-400 whitespace-pre-wrap leading-relaxed pt-1.5 border-t border-white/[0.05]">
                      {channelDescText}
                    </p>
                  )}
                </div>
              </section>
            )}

            {/* Channel Tab Capsules */}
            <div
              className="px-4 pt-3.5 flex items-center gap-2 overflow-x-auto no-scrollbar"
              style={{ touchAction: 'pan-x pan-y', WebkitOverflowScrolling: 'touch' }}
            >
              {availableTabs.map((tabId) => {
                const active = activeTab === tabId;
                const count =
                  tabId === 'playlists'
                    ? filteredPlaylists.length
                    : tabId === 'about'
                    ? 0
                    : tabId === 'videos'
                    ? videosMergedCount
                    : (tabItems[tabId] || []).length;
                return (
                  <button
                    key={tabId}
                    type="button"
                    onClick={() => {
                      if (loadingAll) {
                        stopLoadAllRef.current = true;
                        setLoadingAll(false);
                      }
                      setActiveTab(tabId);
                      setFilterText('');
                    }}
                    className={`h-9 px-4 rounded-full text-xs font-semibold whitespace-nowrap shrink-0 inline-flex items-center gap-1.5 border transition-colors ${
                      active
                        ? 'bg-white text-black border-white'
                        : 'bg-white/[0.07] text-zinc-200 border-white/[0.10] hover:bg-white/[0.13]'
                    }`}
                  >
                    {tabMeta[tabId].icon}
                    <span>{tabMeta[tabId].label}</span>
                    {count > 0 && (
                      <span
                        className={`ml-0.5 text-[10px] font-mono-tabular ${
                          active ? 'text-black/60' : 'text-zinc-400'
                        }`}
                      >
                        {count}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>

            {/* Filter & Sort Capsule Bar (for videos/shorts/streams/playlists) */}
            {activeTab !== 'about' && loadedCountForActive > 0 && (
              <div className="px-4 pt-3 flex items-center gap-2">
                <div className="relative flex-1 min-w-0 flex items-center rounded-full bg-white/[0.06] border border-white/[0.09]">
                  <Search className="w-3.5 h-3.5 text-zinc-400 ml-3 shrink-0 pointer-events-none" />
                  <input
                    type="text"
                    value={filterText}
                    onChange={(e) => setFilterText(e.target.value)}
                    placeholder={
                      es
                        ? `Filtrar en ${loadedCountForActive} cargados…`
                        : `Filter ${loadedCountForActive} loaded…`
                    }
                    className="w-full h-9 pl-2 pr-8 rounded-full bg-transparent border-0 focus:outline-none text-xs text-white placeholder:text-zinc-500"
                  />
                  {filterText && (
                    <button
                      type="button"
                      onClick={() => setFilterText('')}
                      className="absolute right-1.5 w-6 h-6 rounded-full flex items-center justify-center text-zinc-400 hover:text-white"
                      aria-label={es ? 'Limpiar' : 'Clear'}
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>

                <button
                  type="button"
                  onClick={() => {
                    const order: SortOrder[] =
                      activeTab === 'playlists' ? ['default', 'az'] : ['default', 'az', 'longest', 'shortest'];
                    setSortOrder(order[(order.indexOf(sortOrder) + 1) % order.length]);
                  }}
                  className="h-9 px-3.5 rounded-full bg-white/[0.06] hover:bg-white/[0.12] border border-white/[0.09] text-xs font-semibold text-zinc-200 whitespace-nowrap shrink-0"
                >
                  {sortOrder === 'default'
                    ? es
                      ? 'Recientes'
                      : 'Recent'
                    : sortOrder === 'az'
                    ? 'A–Z'
                    : sortOrder === 'longest'
                    ? es
                      ? 'Más largos'
                      : 'Longest'
                    : es
                    ? 'Más cortos'
                    : 'Shortest'}
                </button>
              </div>
            )}

            {/* Tab Content */}
            <div className="px-4 pt-3.5 space-y-3">
              {loadingTab && loadedCountForActive === 0 ? (
                <div className="py-16 flex flex-col items-center gap-3 text-zinc-400">
                  <Loader2 className="w-6 h-6 animate-spin" style={{ color: accentColor }} />
                  <p className="text-xs">{es ? 'Cargando contenido del canal…' : 'Loading channel content…'}</p>
                </div>
              ) : errorMsg && loadedCountForActive === 0 ? (
                <div className="py-14 text-center space-y-3">
                  <p className="text-sm text-zinc-400">{errorMsg}</p>
                  <button
                    type="button"
                    onClick={() => void fetchTabInitial(ch.id, activeTab, ch.title, ch.cover)}
                    className="h-9 px-4 rounded-full bg-white text-black text-xs font-semibold"
                  >
                    {es ? 'Reintentar' : 'Retry'}
                  </button>
                </div>
              ) : activeTab === 'about' ? (
                <div className="space-y-4">
                  {/* Biography & Profile Details */}
                  <div className="rounded-2xl bg-[#0e0e10] border border-white/[0.06] p-4 space-y-4">
                    {biographyText || channelDescText ? (
                      <div className="space-y-2.5">
                        <p className="text-[11px] uppercase tracking-wider text-zinc-500 font-semibold">
                          {es ? 'Descripción y biografía' : 'Description & biography'}
                        </p>
                        {biographyText && (
                          <p className="text-sm text-zinc-200 whitespace-pre-wrap leading-relaxed">
                            {biographyText}
                          </p>
                        )}
                        {channelDescText && (
                          <div className="pt-2 border-t border-white/[0.05] space-y-1">
                            <p className="text-[10px] uppercase tracking-wider text-zinc-500 font-semibold">
                              {es ? 'Descripción del canal' : 'Channel description'}
                            </p>
                            <p className="text-xs text-zinc-300 whitespace-pre-wrap leading-relaxed">
                              {channelDescText}
                            </p>
                          </div>
                        )}
                      </div>
                    ) : (
                      <p className="text-sm text-zinc-500">
                        {es ? 'Este canal no tiene biografía ni descripción pública.' : 'No public biography or description available.'}
                      </p>
                    )}

                    <div className="pt-2 border-t border-white/[0.06] grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
                      {ch.handle && (
                        <div className="rounded-xl bg-white/[0.04] px-3 py-2.5">
                          <span className="text-zinc-500 block">Handle</span>
                          <span className="text-white font-medium">{ch.handle}</span>
                        </div>
                      )}
                      {ch.subscribers && (
                        <div className="rounded-xl bg-white/[0.04] px-3 py-2.5">
                          <span className="text-zinc-500 block">{es ? 'Suscriptores' : 'Subscribers'}</span>
                          <span className="text-white font-medium">{ch.subscribers}</span>
                        </div>
                      )}
                      {ch.videoCount && (
                        <div className="rounded-xl bg-white/[0.04] px-3 py-2.5">
                          <span className="text-zinc-500 block">{es ? 'Vídeos' : 'Videos'}</span>
                          <span className="text-white font-medium">{ch.videoCount}</span>
                        </div>
                      )}
                      {ch.joinedText && (
                        <div className="rounded-xl bg-white/[0.04] px-3 py-2.5">
                          <span className="text-zinc-500 block">{es ? 'Se unió' : 'Joined'}</span>
                          <span className="text-white font-medium">{ch.joinedText}</span>
                        </div>
                      )}
                      {ch.country && (
                        <div className="rounded-xl bg-white/[0.04] px-3 py-2.5">
                          <span className="text-zinc-500 block">{es ? 'País' : 'Country'}</span>
                          <span className="text-white font-medium">{ch.country}</span>
                        </div>
                      )}
                      <button
                        type="button"
                        onClick={() => {
                          void navigator.clipboard?.writeText(ch.id);
                          setCopiedId(true);
                          onToast(es ? 'ID del canal copiado' : 'Channel ID copied');
                          window.setTimeout(() => setCopiedId(false), 1800);
                        }}
                        className="rounded-xl bg-white/[0.04] hover:bg-white/[0.08] px-3 py-2.5 text-left flex items-center justify-between gap-2 transition-colors"
                      >
                        <div className="min-w-0">
                          <span className="text-zinc-500 block">ID</span>
                          <span className="text-white font-mono text-[11px] truncate block">{ch.id}</span>
                        </div>
                        {copiedId ? (
                          <Check className="w-4 h-4 text-emerald-400 shrink-0" />
                        ) : (
                          <Copy className="w-3.5 h-3.5 text-zinc-400 shrink-0" />
                        )}
                      </button>
                    </div>
                  </div>

                  {/* Recommendations inside About tab */}
                  {(artistProfile?.relatedArtists?.length || 0) > 0 && (
                    <section className="rounded-2xl bg-[#0e0e10] border border-white/[0.06] p-4 space-y-3">
                      <h2 className="text-xs font-semibold uppercase tracking-wider text-zinc-400 inline-flex items-center gap-1.5">
                        <Users className="w-3.5 h-3.5" style={{ color: accentColor }} />
                        <span>{es ? 'Recomendaciones de artista' : 'Artist recommendations'}</span>
                      </h2>
                      <div
                        data-horizontal-scroll="true"
                        className="flex items-start gap-3 overflow-x-auto no-scrollbar pb-1"
                        style={{ touchAction: 'pan-x pan-y', WebkitOverflowScrolling: 'touch' }}
                      >
                        {artistProfile!.relatedArtists.map((rel) => (
                          <button
                            key={`ch_about_rel_${rel.id}`}
                            type="button"
                            onClick={() => void handleOpenArtistProfileItem(rel)}
                            className="w-[82px] shrink-0 flex flex-col items-center gap-1.5 text-center group"
                          >
                            <CoverArt
                              src={rel.cover}
                              alt={rel.title}
                              className="w-[68px] h-[68px] border border-white/10 group-hover:border-white/30"
                              rounded="rounded-full"
                            />
                            <span className="text-[11px] font-medium text-zinc-200 group-hover:text-white truncate w-full">
                              {rel.title}
                            </span>
                          </button>
                        ))}
                      </div>
                    </section>
                  )}

                  {/* Albums & Singles */}
                  {((artistProfile?.albums?.length || 0) > 0 || (artistProfile?.singles?.length || 0) > 0) && (
                    <section className="rounded-2xl bg-[#0e0e10] border border-white/[0.06] p-4 space-y-3">
                      <h2 className="text-xs font-semibold uppercase tracking-wider text-zinc-400 inline-flex items-center gap-1.5">
                        <Disc3 className="w-3.5 h-3.5" style={{ color: accentColor }} />
                        <span>{es ? 'Álbumes y singles' : 'Albums & singles'}</span>
                      </h2>
                      <div
                        data-horizontal-scroll="true"
                        className="flex items-start gap-3 overflow-x-auto no-scrollbar pb-1"
                        style={{ touchAction: 'pan-x pan-y', WebkitOverflowScrolling: 'touch' }}
                      >
                        {[...(artistProfile?.albums || []), ...(artistProfile?.singles || [])].map((item) => (
                          <button
                            key={`ch_alb_${item.kind}_${item.id}`}
                            type="button"
                            onClick={() => void handleOpenArtistProfileItem(item)}
                            className="w-[122px] shrink-0 text-left space-y-1.5 group"
                          >
                            <div className="relative aspect-square rounded-xl overflow-hidden bg-zinc-900 border border-white/[0.08] group-hover:border-white/25">
                              <CoverArt src={item.cover} alt={item.title} className="w-full h-full" rounded="rounded-none" />
                              {loadingArtistItemId === item.id && (
                                <div className="absolute inset-0 bg-black/60 flex items-center justify-center">
                                  <Loader2 className="w-4 h-4 animate-spin text-white" />
                                </div>
                              )}
                            </div>
                            <p className="text-xs font-semibold text-white truncate">{item.title}</p>
                            <p className="text-[10px] text-zinc-400 truncate">
                              {item.subtitle || (item.kind === 'single' ? 'Single / EP' : es ? 'Álbum' : 'Album')}
                            </p>
                          </button>
                        ))}
                      </div>
                    </section>
                  )}
                </div>
              ) : activeTab === 'playlists' ? (
                filteredPlaylists.length === 0 ? (
                  <div className="py-14 text-center text-sm text-zinc-500">
                    {es ? 'No se encontraron playlists en este canal' : 'No playlists found on this channel'}
                  </div>
                ) : (
                  <>
                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                      {filteredPlaylists.map((pl) => {
                        const isPlayingThis = playingPlaylistId === pl.id;
                        const isLoadingThis = loadingPlaylistId === pl.id;
                        const loadedCount = loadedPlaylistIds[pl.id];
                        return (
                          <div
                            key={pl.id}
                            role="button"
                            tabIndex={0}
                            onClick={() => void handleOpenPlaylist(pl)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter' || e.key === ' ') {
                                e.preventDefault();
                                void handleOpenPlaylist(pl);
                              }
                            }}
                            className="group text-left rounded-2xl overflow-hidden bg-[#0e0e10] border border-white/[0.07] hover:border-white/[0.18] transition-colors flex flex-col cursor-pointer select-none"
                          >
                            <div className="relative aspect-video w-full bg-zinc-900 overflow-hidden">
                              <CoverArt src={pl.cover} alt={pl.title} className="w-full h-full" rounded="rounded-none" />
                              {(loadedCount !== undefined || pl.videoCount) && (
                                <span className="absolute bottom-1.5 right-1.5 px-2 py-0.5 rounded-full bg-black/80 text-[10px] font-semibold text-white">
                                  {loadedCount !== undefined
                                    ? `${loadedCount} ${es ? 'pistas' : 'tracks'}`
                                    : pl.videoCount}
                                </span>
                              )}
                            </div>
                            <div className="p-2.5 flex-1 flex flex-col justify-between gap-2">
                              <div className="space-y-0.5">
                                <p className="text-xs font-semibold text-white line-clamp-2 leading-snug">{pl.title}</p>
                                {pl.subtitle && (
                                  <p className="text-[11px] text-zinc-400 truncate">{pl.subtitle}</p>
                                )}
                              </div>
                              {/* Quick Play & Load All icons outside the album */}
                              <div className="flex items-center justify-between gap-1.5 pt-1 border-t border-white/[0.06]">
                                <div className="flex items-center gap-1.5">
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      void handlePlayPlaylistDirect(pl);
                                    }}
                                    disabled={isPlayingThis}
                                    className="w-8 h-8 rounded-full flex items-center justify-center transition-transform active:scale-95 hover:brightness-110 disabled:opacity-70"
                                    style={{ backgroundColor: accentColor, color: '#070708' }}
                                    aria-label={es ? `Reproducir ${pl.title}` : `Play ${pl.title}`}
                                    title={es ? 'Reproducir' : 'Play'}
                                  >
                                    {isPlayingThis ? (
                                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                    ) : (
                                      <Play className="w-3.5 h-3.5 fill-current ml-0.5" />
                                    )}
                                  </button>
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      void handleLoadPlaylistDirect(pl);
                                    }}
                                    disabled={isLoadingThis}
                                    className="w-8 h-8 rounded-full bg-white/[0.08] hover:bg-white/[0.16] border border-white/[0.10] text-white flex items-center justify-center transition-colors active:scale-95 disabled:opacity-70"
                                    aria-label={es ? `Cargar todas las pistas de ${pl.title}` : `Load all tracks from ${pl.title}`}
                                    title={
                                      loadedCount !== undefined
                                        ? es
                                          ? `Cargado (${loadedCount})`
                                          : `Loaded (${loadedCount})`
                                        : es
                                        ? 'Cargar todos'
                                        : 'Load all'
                                    }
                                  >
                                    {isLoadingThis ? (
                                      <Loader2 className="w-3.5 h-3.5 animate-spin" style={{ color: accentColor }} />
                                    ) : loadedCount !== undefined ? (
                                      <Check className="w-3.5 h-3.5 text-emerald-400" />
                                    ) : (
                                      <Download className="w-3.5 h-3.5" />
                                    )}
                                  </button>
                                </div>
                                {loadedCount !== undefined && (
                                  <span className="text-[10px] font-mono-tabular text-emerald-400/90 truncate">
                                    {es ? 'Listo' : 'Ready'}
                                  </span>
                                )}
                              </div>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </>
                )
              ) : currentTracks.length === 0 ? (
                <div className="py-14 text-center text-sm text-zinc-500">
                  {filterText
                    ? es
                      ? 'Sin coincidencias en lo cargado'
                      : 'No matches in loaded items'
                    : es
                    ? 'No hay contenido en esta pestaña'
                    : 'No content in this tab'}
                </div>
              ) : (
                <div className="divide-y divide-white/[0.05] rounded-2xl bg-[#0e0e10] border border-white/[0.06] overflow-hidden">
                  {currentTracks.map((track, idx) => {
                    const active = track.id === currentTrackId;
                    const checked = indexedIds.has(track.id);
                    return (
                      <div
                        key={`${track.id}_${idx}`}
                        {...createTapAndLongPressHandlers(
                          () => (indexActive ? toggleIndexedTrack(track.id) : onPlayQueue(currentTracks, idx)),
                          () => onOpenContext(track)
                        )}
                        role="button"
                        tabIndex={0}
                        className={`flex items-center gap-3 px-3.5 py-2.5 cursor-pointer hover:bg-white/[0.04] transition-colors select-none touch-pan-y ${
                          indexActive && checked ? 'bg-white/[0.08]' : active ? 'bg-white/[0.06]' : ''
                        }`}
                      >
                        {indexActive && (
                          <span className="w-5 flex items-center justify-center shrink-0">
                            {checked ? (
                              <CheckSquare className="w-4 h-4" style={{ color: accentColor }} />
                            ) : (
                              <Square className="w-4 h-4 text-zinc-500" />
                            )}
                          </span>
                        )}
                        <div className="relative w-16 h-11 rounded-lg overflow-hidden bg-zinc-900 shrink-0">
                          <CoverArt track={track} alt={track.title} className="w-full h-full" rounded="rounded-none" />
                          <span className="absolute bottom-0.5 right-0.5 px-1 py-0.2 rounded bg-black/80 text-[9px] font-mono-tabular font-semibold text-white">
                            {track.isLive
                              ? 'LIVE'
                              : track.duration > 0
                              ? formatTime(track.duration)
                              : track.isShort
                              ? 'SHORT'
                              : ''}
                          </span>
                        </div>
                        <div className="min-w-0 flex-1">
                          <p
                            className="text-[13px] font-semibold leading-snug line-clamp-2"
                            style={active ? { color: accentColor } : undefined}
                          >
                            {track.title}
                          </p>
                          <p className="text-[11px] text-zinc-400 truncate mt-0.5">
                            {track.subtitle || [track.viewsText, track.publishedText].filter(Boolean).join(' · ') || ch.title}
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onStartRadio(track);
                          }}
                          className="w-8 h-8 rounded-full flex items-center justify-center text-zinc-400 hover:text-white hover:bg-white/10 shrink-0 hidden sm:flex"
                          aria-label={es ? 'Iniciar radio' : 'Start radio'}
                        >
                          <Radio className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onOpenContext(track);
                          }}
                          className="w-9 h-9 rounded-full flex items-center justify-center text-zinc-400 hover:text-white hover:bg-white/10 shrink-0"
                          aria-label={es ? 'Opciones' : 'Options'}
                        >
                          <MoreVertical className="w-4 h-4" />
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}

              {/* Bottom pagination / infinite sentinel */}
              {activeTab !== 'about' && (hasMoreCurrent || loadingMore) && (
                <div ref={sentinelRef} className="pt-2 pb-4 flex flex-col items-center gap-2">
                  {loadingMore || loadingAll ? (
                    <div className="inline-flex items-center gap-2 px-4 py-2 rounded-full bg-white/[0.06] text-xs text-zinc-300">
                      <Loader2 className="w-3.5 h-3.5 animate-spin" style={{ color: accentColor }} />
                      <span>
                        {loadingAll
                          ? es
                            ? `Cargando todo… ${loadedCountForActive} (pág. ${loadedPagesCount})`
                            : `Loading all… ${loadedCountForActive} (p.${loadedPagesCount})`
                          : es
                          ? 'Cargando más…'
                          : 'Loading more…'}
                      </span>
                    </div>
                  ) : (
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => void loadNextPage(activeTab)}
                        className="h-9 px-4 rounded-full bg-white/[0.08] hover:bg-white/[0.15] border border-white/[0.10] text-xs font-semibold text-white transition-colors"
                      >
                        {es ? 'Cargar más' : 'Load more'}
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleLoadAll()}
                        className="h-9 px-4 rounded-full bg-white text-black text-xs font-semibold inline-flex items-center gap-1.5"
                      >
                        <Download className="w-3.5 h-3.5" />
                        <span>{es ? 'Cargar todo' : 'Load all'}</span>
                      </button>
                    </div>
                  )}
                </div>
              )}

              {activeTab !== 'about' && !hasMoreCurrent && !loadingTab && loadedCountForActive > 0 && (
                <p className="text-center text-[11px] text-zinc-500 pt-1 pb-2">
                  {es
                    ? `Todo cargado · ${loadedCountForActive} elementos`
                    : `All loaded · ${loadedCountForActive} items`}
                </p>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
