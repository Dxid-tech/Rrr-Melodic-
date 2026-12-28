import type {
  Track,
  YouTubeArtistCollectionItem,
  YouTubeArtistFocusResponse,
  YouTubeChannelContentResponse,
  YouTubeChannelPlaylist,
  YouTubeChannelSummary,
  YouTubeChannelTabId,
} from '../types';

export const DEFAULT_PIPED_INSTANCES = [
  'https://pipedapi.kavin.rocks',
  'https://pipedapi.adminforge.de',
  'https://api.piped.private.coffee',
  'https://pipedapi.in.projectsegfau.lt',
  'https://pipedapi.privacy.com.de',
  'https://pipedapi.garudalinux.org',
];

const PIPED_STORAGE_KEY = 'melodic_piped_instances';

function normalizeInstanceUrl(raw: string): string | null {
  const trimmed = String(raw || '').trim().replace(/\/+$/, '');
  if (!/^https:\/\/[^\s/]+/i.test(trimmed)) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:') return null;
    return parsed.origin + (parsed.pathname === '/' ? '' : parsed.pathname.replace(/\/+$/, ''));
  } catch {
    return null;
  }
}

export function getPipedInstances(): string[] {
  const saved: string[] = [];
  try {
    const raw = localStorage.getItem(PIPED_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        for (const item of parsed) {
          const norm = normalizeInstanceUrl(String(item || ''));
          if (norm) saved.push(norm);
        }
      }
    }
  } catch {
    // Ignore storage errors
  }
  const seen = new Set<string>();
  const merged: string[] = [];
  for (const url of [...saved, ...DEFAULT_PIPED_INSTANCES]) {
    if (seen.has(url)) continue;
    seen.add(url);
    merged.push(url);
  }
  return merged;
}

export function getPipedHeaders(): Record<string, string> {
  const list = getPipedInstances().slice(0, 6);
  return list.length ? { 'X-Piped-Instances': list.join(',') } : {};
}

export function appendPipedParam(url: string): string {
  const list = getPipedInstances().slice(0, 6);
  if (!list.length) return url;
  const sep = url.includes('?') ? '&' : '?';
  return `${url}${sep}piped=${encodeURIComponent(list.join(','))}`;
}

function extractVideoIdFromPipedUrl(raw?: string): string | null {
  const s = String(raw || '').trim();
  if (!s) return null;
  const mWatch = s.match(/[?&]v=([\w-]{11})/);
  if (mWatch) return mWatch[1];
  const mShort = s.match(/\/shorts\/([\w-]{11})/);
  if (mShort) return mShort[1];
  const mLive = s.match(/\/live\/([\w-]{11})/);
  if (mLive) return mLive[1];
  if (/^[\w-]{11}$/.test(s)) return s;
  return null;
}

function extractPlaylistIdFromPipedUrl(raw?: string): string | null {
  const s = String(raw || '').trim();
  if (!s) return null;
  const m = s.match(/[?&]list=([\w-]+)/);
  if (m) return m[1];
  if (/^(PL|OLAK|UU|RD|FL|LL|VL)[\w-]+/.test(s)) return s;
  return null;
}

function extractChannelIdFromPipedUrl(raw?: string): string | null {
  const s = String(raw || '').trim();
  if (!s) return null;
  const m = s.match(/\/channel\/(UC[\w-]{20,26})/);
  if (m) return m[1];
  if (/^UC[\w-]{20,26}$/.test(s)) return s;
  return null;
}

function formatViewsCount(views?: number): string {
  const n = Number(views || 0);
  if (!Number.isFinite(n) || n <= 0) return '';
  if (n >= 1_000_000_000) return `${(n / 1_000_000_000).toFixed(1).replace(/\.0$/, '')}B`;
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1).replace(/\.0$/, '')}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1).replace(/\.0$/, '')}K`;
  return String(Math.round(n));
}

function formatSubscriberCount(count?: number): string {
  const n = Number(count);
  if (!Number.isFinite(n) || n < 0) return '';
  return `${formatViewsCount(n)} suscriptores`;
}

function sanitizeImage(url?: string): string {
  const s = String(url || '').trim();
  if (!s) return '';
  if (s.startsWith('//')) return `https:${s}`;
  if (/^https?:\/\//i.test(s)) return s;
  return '';
}

function mapPipedStreamToTrack(
  item: Record<string, any>,
  fallbackArtist: string,
  fallbackCover: string,
  tabHint?: YouTubeChannelTabId
): (Track & { subtitle?: string; isShort?: boolean; isLive?: boolean; publishedText?: string; viewsText?: string }) | null {
  const videoId = extractVideoIdFromPipedUrl(item.url || item.id);
  if (!videoId) return null;
  const durationRaw = Number(item.duration || 0);
  const isLive = durationRaw === -1 || Boolean(item.livestream) || tabHint === 'streams';
  const isShort = Boolean(item.isShort) || tabHint === 'shorts';
  const viewsText = formatViewsCount(item.views);
  const publishedText = String(item.uploadedDate || '').trim();
  const artist = String(item.uploaderName || item.uploader || fallbackArtist || 'YouTube').trim();
  const cover =
    sanitizeImage(item.thumbnail) ||
    `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg` ||
    fallbackCover;
  return {
    id: `yt_${videoId}`,
    title: String(item.title || videoId).trim(),
    artist,
    album: fallbackArtist || artist,
    platform: 'youtube',
    cover,
    duration: isLive ? 0 : Math.max(0, Math.round(durationRaw)),
    youtubeId: videoId,
    src: `https://www.youtube.com/watch?v=${videoId}`,
    subtitle: [viewsText ? `${viewsText} vistas` : '', publishedText].filter(Boolean).join(' · ') || undefined,
    isShort,
    isLive,
    publishedText: publishedText || undefined,
    viewsText: viewsText ? `${viewsText} vistas` : undefined,
  };
}

function mapPipedPlaylistItem(
  item: Record<string, any>,
  fallbackArtist: string
): YouTubeChannelPlaylist | null {
  const listId = extractPlaylistIdFromPipedUrl(item.url || item.id);
  if (!listId) return null;
  const countNum = Number(item.videos);
  return {
    id: listId,
    title: String(item.name || item.title || 'Playlist').trim(),
    subtitle: String(item.uploaderName || fallbackArtist || '').trim() || undefined,
    cover: sanitizeImage(item.thumbnail),
    videoCount: Number.isFinite(countNum) && countNum >= 0 ? `${countNum}` : undefined,
  };
}

async function fetchPipedJsonFromAny<T = any>(
  path: string,
  timeoutMs = 7000
): Promise<{ instance: string; data: T } | null> {
  const instances = getPipedInstances().slice(0, 6);
  for (const instance of instances) {
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), timeoutMs);
    try {
      const resp = await fetch(`${instance}${path}`, {
        method: 'GET',
        headers: { Accept: 'application/json' },
        signal: controller.signal,
      });
      if (!resp.ok) continue;
      const text = await resp.text();
      if (!text || text.trim().startsWith('<')) continue;
      const data = JSON.parse(text) as T;
      if (data && typeof data === 'object' && !(data as any).error) {
        return { instance, data };
      }
    } catch {
      // Try next instance
    } finally {
      window.clearTimeout(timer);
    }
  }
  return null;
}

function encodePipedToken(instance: string, kind: 'channel' | 'tab' | 'playlist', payload: string): string {
  return `piped::${instance}::${kind}::${payload}`;
}

export function decodePipedToken(token?: string | null): {
  instance: string;
  kind: 'channel' | 'tab' | 'playlist';
  payload: string;
} | null {
  const s = String(token || '');
  if (!s.startsWith('piped::')) return null;
  const first = s.indexOf('::', 7);
  if (first < 0) return null;
  const instance = s.slice(7, first);
  const second = s.indexOf('::', first + 2);
  if (second < 0) return null;
  const kind = s.slice(first + 2, second);
  const payload = s.slice(second + 2);
  if ((kind !== 'channel' && kind !== 'tab' && kind !== 'playlist') || !instance || !payload) {
    return null;
  }
  return { instance, kind, payload };
}

function resolveAvailableTabs(pipedTabs: Array<{ name?: string; data?: string }>): YouTubeChannelTabId[] {
  const tabs: YouTubeChannelTabId[] = ['videos'];
  const names = pipedTabs.map((t) => String(t?.name || '').toLowerCase());
  if (names.some((n) => n.includes('short'))) tabs.push('shorts');
  if (names.some((n) => n.includes('live') || n.includes('stream'))) tabs.push('streams');
  tabs.push('playlists');
  tabs.push('about');
  return tabs;
}

export async function fetchPipedChannelDirect(
  channelId: string,
  tab: YouTubeChannelTabId,
  seedName?: string,
  seedCover?: string
): Promise<YouTubeChannelContentResponse | null> {
  if (!channelId) return null;
  const isUc = /^UC[\w-]{20,26}$/.test(channelId);
  let baseRes = isUc ? await fetchPipedJsonFromAny<any>(`/channel/${encodeURIComponent(channelId)}`) : null;
  if (!baseRes && !isUc) {
    const cleanName = channelId.replace(/^@/, '');
    baseRes = await fetchPipedJsonFromAny<any>(`/c/${encodeURIComponent(cleanName)}`);
    if (!baseRes) {
      baseRes = await fetchPipedJsonFromAny<any>(`/user/${encodeURIComponent(cleanName)}`);
    }
  }
  if (!baseRes) return null;
  const { instance, data } = baseRes;
  const resolvedId = String(data.id || channelId);
  const chTitle = String(data.name || seedName || 'YouTube').trim();
  const chCover = sanitizeImage(data.avatarUrl) || seedCover || '';
  const chBanner = sanitizeImage(data.bannerUrl) || undefined;
  const chDesc = String(data.description || '').trim() || undefined;
  const chSubs = formatSubscriberCount(data.subscriberCount) || undefined;
  const pipedTabs: Array<{ name?: string; data?: string }> = Array.isArray(data.tabs) ? data.tabs : [];

  const summary: YouTubeChannelSummary = {
    id: resolvedId,
    title: chTitle,
    cover: chCover,
    banner: chBanner,
    description: chDesc,
    subscribers: chSubs,
    verified: Boolean(data.verified),
    url: `https://www.youtube.com/channel/${resolvedId}`,
  };
  const availableTabs = resolveAvailableTabs(pipedTabs);

  if (tab === 'about') {
    return {
      channel: summary,
      tab,
      items: [],
      playlists: [],
      continuation: null,
      hasMore: false,
      availableTabs,
    };
  }

  if (tab === 'videos') {
    const streams = Array.isArray(data.relatedStreams) ? data.relatedStreams : [];
    const items = streams
      .map((s: any) => mapPipedStreamToTrack(s, chTitle, chCover, 'videos'))
      .filter(Boolean) as Track[];
    const nextpage = typeof data.nextpage === 'string' && data.nextpage ? data.nextpage : null;
    return {
      channel: summary,
      tab,
      items,
      playlists: [],
      continuation: nextpage ? encodePipedToken(instance, 'channel', nextpage) : null,
      hasMore: Boolean(nextpage && items.length > 0),
      availableTabs,
    };
  }

  // Tab fetch (shorts, streams/livestreams, playlists)
  const targetMatcher =
    tab === 'shorts'
      ? (n: string) => n.includes('short')
      : tab === 'streams'
      ? (n: string) => n.includes('live') || n.includes('stream')
      : (n: string) => n.includes('playlist');
  const matchingTab = pipedTabs.find((t) => targetMatcher(String(t?.name || '').toLowerCase()) && t?.data);
  if (!matchingTab?.data) {
    return {
      channel: summary,
      tab,
      items: [],
      playlists: [],
      continuation: null,
      hasMore: false,
      availableTabs,
    };
  }

  try {
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 7500);
    const resp = await fetch(`${instance}/channels/tabs?data=${encodeURIComponent(matchingTab.data)}`, {
      signal: controller.signal,
    });
    window.clearTimeout(timer);
    if (!resp.ok) throw new Error('Tab HTTP error');
    const tabData = await resp.json();
    const rawContent: any[] = Array.isArray(tabData?.content) ? tabData.content : [];
    const nextpage = typeof tabData?.nextpage === 'string' && tabData.nextpage ? tabData.nextpage : null;

    if (tab === 'playlists') {
      const playlists = rawContent
        .map((p) => mapPipedPlaylistItem(p, chTitle))
        .filter(Boolean) as YouTubeChannelPlaylist[];
      return {
        channel: summary,
        tab,
        items: [],
        playlists,
        continuation: nextpage ? encodePipedToken(instance, 'tab', nextpage) : null,
        hasMore: Boolean(nextpage && playlists.length > 0),
        availableTabs,
      };
    }

    const items = rawContent
      .map((s) => mapPipedStreamToTrack(s, chTitle, chCover, tab))
      .filter(Boolean) as Track[];
    return {
      channel: summary,
      tab,
      items,
      playlists: [],
      continuation: nextpage ? encodePipedToken(instance, 'tab', nextpage) : null,
      hasMore: Boolean(nextpage && items.length > 0),
      availableTabs,
    };
  } catch {
    return {
      channel: summary,
      tab,
      items: [],
      playlists: [],
      continuation: null,
      hasMore: false,
      availableTabs,
    };
  }
}

export async function fetchPipedNextPageDirect(
  channelId: string,
  tab: YouTubeChannelTabId,
  token: string,
  fallbackName?: string,
  fallbackCover?: string
): Promise<YouTubeChannelContentResponse | null> {
  const decoded = decodePipedToken(token);
  if (!decoded) return null;
  const { instance, kind, payload } = decoded;
  try {
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 8000);
    const url =
      kind === 'tab'
        ? `${instance}/nextpage/channels/tabs?nextpage=${encodeURIComponent(payload)}`
        : `${instance}/nextpage/channel/${encodeURIComponent(channelId)}?nextpage=${encodeURIComponent(payload)}`;
    const resp = await fetch(url, { signal: controller.signal });
    window.clearTimeout(timer);
    if (!resp.ok) return null;
    const data = await resp.json();
    const rawItems: any[] = Array.isArray(data?.content)
      ? data.content
      : Array.isArray(data?.relatedStreams)
      ? data.relatedStreams
      : [];
    const nextpage = typeof data?.nextpage === 'string' && data.nextpage ? data.nextpage : null;
    if (tab === 'playlists') {
      const playlists = rawItems
        .map((p) => mapPipedPlaylistItem(p, fallbackName || 'YouTube'))
        .filter(Boolean) as YouTubeChannelPlaylist[];
      return {
        channel: null,
        tab,
        items: [],
        playlists,
        continuation: nextpage ? encodePipedToken(instance, kind, nextpage) : null,
        hasMore: Boolean(nextpage && playlists.length > 0),
      };
    }
    const items = rawItems
      .map((s) => mapPipedStreamToTrack(s, fallbackName || 'YouTube', fallbackCover || '', tab))
      .filter(Boolean) as Track[];
    return {
      channel: null,
      tab,
      items,
      playlists: [],
      continuation: nextpage ? encodePipedToken(instance, kind, nextpage) : null,
      hasMore: Boolean(nextpage && items.length > 0),
    };
  } catch {
    return null;
  }
}

export async function fetchPipedPlaylistDirect(
  listId: string
): Promise<{ title: string; tracks: Track[] } | null> {
  if (!listId) return null;
  const res = await fetchPipedJsonFromAny<any>(`/playlists/${encodeURIComponent(listId)}`, 8500);
  if (!res) return null;
  const { data } = res;
  const title = String(data.name || 'Playlist').trim();
  const uploader = String(data.uploader || 'YouTube').trim();
  const rawStreams: any[] = Array.isArray(data.relatedStreams) ? data.relatedStreams : [];
  const tracks = rawStreams
    .map((s) => mapPipedStreamToTrack(s, uploader, sanitizeImage(data.thumbnailUrl)))
    .filter(Boolean) as Track[];
  if (!tracks.length) return null;
  return { title, tracks };
}

export async function fetchPipedArtistDirect(
  artistId?: string,
  query?: string
): Promise<YouTubeArtistFocusResponse | null> {
  const q = String(query || '').trim();
  let resolvedId = artistId && /^UC[\w-]{20,26}$/.test(artistId) ? artistId : '';
  const relatedArtists: YouTubeArtistCollectionItem[] = [];
  const seenRelated = new Set<string>();

  if (q) {
    const chSearch = await fetchPipedJsonFromAny<any>(
      `/search?q=${encodeURIComponent(q)}&filter=music_artists`,
      7000
    );
    const items: any[] = Array.isArray(chSearch?.data?.items) ? chSearch.data.items : [];
    for (const i of items) {
      if (i?.type !== 'channel') continue;
      const cid = extractChannelIdFromPipedUrl(i.url);
      if (!cid) continue;
      if (!resolvedId) {
        resolvedId = cid;
        continue;
      }
      if (cid === resolvedId || seenRelated.has(cid)) continue;
      seenRelated.add(cid);
      const subs = Number(i?.subscribers);
      relatedArtists.push({
        id: cid,
        kind: 'artist',
        title: String(i?.name || 'Artista').trim(),
        subtitle:
          Number.isFinite(subs) && subs > 0
            ? `${formatViewsCount(subs)} suscriptores`
            : String(i?.description || 'Artista').trim(),
        cover: sanitizeImage(i?.thumbnail),
      });
    }
  }

  let channelData: any = null;
  let instanceUsed = '';
  if (resolvedId) {
    const chRes = await fetchPipedJsonFromAny<any>(`/channel/${encodeURIComponent(resolvedId)}`, 7500);
    if (chRes) {
      channelData = chRes.data;
      instanceUsed = chRes.instance;
    }
  }

  const artistName = String(channelData?.name || q || 'Artista').trim();
  const artistCover = sanitizeImage(channelData?.avatarUrl);
  const artistBanner = sanitizeImage(channelData?.bannerUrl) || artistCover;
  const artistDescription = String(channelData?.description || '').trim() || undefined;
  const artistSubs = formatSubscriberCount(channelData?.subscriberCount) || undefined;

  const topSongs: Track[] = [];
  const albums: YouTubeArtistCollectionItem[] = [];
  const singles: YouTubeArtistCollectionItem[] = [];
  const playlists: YouTubeArtistCollectionItem[] = [];
  const videos: Track[] = [];

  if (Array.isArray(channelData?.relatedStreams)) {
    for (const s of channelData.relatedStreams) {
      const tr = mapPipedStreamToTrack(s, artistName, artistCover);
      if (tr) {
        if (tr.isShort) continue;
        topSongs.push(tr);
        videos.push(tr);
      }
    }
  }

  // Load tabs from Piped channel (albums, playlists)
  const pipedTabs: Array<{ name?: string; data?: string }> = Array.isArray(channelData?.tabs)
    ? channelData.tabs
    : [];
  const fetchTabItems = async (matcher: (name: string) => boolean): Promise<any[]> => {
    const tab = pipedTabs.find((t) => matcher(String(t?.name || '').toLowerCase()) && t?.data);
    if (!tab?.data || !instanceUsed) return [];
    try {
      const controller = new AbortController();
      const timer = window.setTimeout(() => controller.abort(), 6500);
      const resp = await fetch(`${instanceUsed}/channels/tabs?data=${encodeURIComponent(tab.data)}`, {
        signal: controller.signal,
      });
      window.clearTimeout(timer);
      if (!resp.ok) return [];
      const data = await resp.json();
      return Array.isArray(data?.content) ? data.content : [];
    } catch {
      return [];
    }
  };

  const searchName = artistName || q;
  const [albumTabItems, playlistTabItems, songSearch, albumSearch, playlistSearch, chRelatedSearch] = await Promise.all([
    fetchTabItems((n) => n.includes('album') || n.includes('release')),
    fetchTabItems((n) => n.includes('playlist')),
    searchName
      ? fetchPipedJsonFromAny<any>(`/search?q=${encodeURIComponent(searchName)}&filter=music_songs`, 6500)
      : Promise.resolve(null),
    searchName
      ? fetchPipedJsonFromAny<any>(`/search?q=${encodeURIComponent(searchName)}&filter=music_albums`, 6500)
      : Promise.resolve(null),
    searchName
      ? fetchPipedJsonFromAny<any>(`/search?q=${encodeURIComponent(searchName)}&filter=playlists`, 6500)
      : Promise.resolve(null),
    searchName && relatedArtists.length < 4
      ? fetchPipedJsonFromAny<any>(`/search?q=${encodeURIComponent(`${searchName} music`)}&filter=channels`, 5500)
      : Promise.resolve(null),
  ]);

  if (songSearch?.data?.items) {
    for (const s of songSearch.data.items) {
      const tr = mapPipedStreamToTrack(s, artistName, artistCover);
      if (tr && !topSongs.some((x) => x.youtubeId === tr.youtubeId)) {
        topSongs.push(tr);
      }
      const upCid = extractChannelIdFromPipedUrl(s?.uploaderUrl);
      const upName = String(s?.uploaderName || '').trim();
      if (
        upCid &&
        upCid !== resolvedId &&
        !seenRelated.has(upCid) &&
        upName &&
        upName.toLowerCase() !== artistName.toLowerCase()
      ) {
        seenRelated.add(upCid);
        relatedArtists.push({
          id: upCid,
          kind: 'artist',
          title: upName,
          subtitle: 'Artista relacionado',
          cover: sanitizeImage(s?.uploaderAvatar || s?.thumbnail),
        });
      }
    }
  }

  if (Array.isArray(chRelatedSearch?.data?.items)) {
    for (const i of chRelatedSearch.data.items) {
      const cid = extractChannelIdFromPipedUrl(i?.url);
      if (!cid || cid === resolvedId || seenRelated.has(cid)) continue;
      seenRelated.add(cid);
      const subs = Number(i?.subscribers);
      relatedArtists.push({
        id: cid,
        kind: 'artist',
        title: String(i?.name || 'Canal').trim(),
        subtitle: Number.isFinite(subs) && subs > 0 ? `${formatViewsCount(subs)} suscriptores` : 'Recomendado',
        cover: sanitizeImage(i?.thumbnail),
      });
      if (relatedArtists.length >= 16) break;
    }
  }

  const seenAlb = new Set<string>();
  const addAlbumOrSingle = (raw: any, forceKind?: 'album' | 'single') => {
    const id = extractPlaylistIdFromPipedUrl(raw?.url || raw?.id);
    if (!id || seenAlb.has(id)) return;
    seenAlb.add(id);
    const countNum = Number(raw?.videos);
    const kind: 'album' | 'single' =
      forceKind || (Number.isFinite(countNum) && countNum > 0 && countNum <= 4 ? 'single' : 'album');
    const item: YouTubeArtistCollectionItem = {
      id,
      kind,
      title: String(raw?.name || raw?.title || 'Álbum').trim(),
      subtitle: [raw?.uploaderName, Number.isFinite(countNum) && countNum > 0 ? `${countNum} pistas` : '']
        .filter(Boolean)
        .join(' · ') || (kind === 'single' ? 'Single / EP' : 'Álbum'),
      cover: sanitizeImage(raw?.thumbnail),
    };
    if (kind === 'single') singles.push(item);
    else albums.push(item);
  };

  for (const a of albumTabItems) addAlbumOrSingle(a);
  if (Array.isArray(albumSearch?.data?.items)) {
    const lowerArtist = artistName.toLowerCase();
    for (const a of albumSearch.data.items) {
      const up = String(a?.uploaderName || '').toLowerCase();
      if (!up || up.includes(lowerArtist) || lowerArtist.includes(up)) {
        addAlbumOrSingle(a);
      }
    }
  }

  const seenPl = new Set<string>();
  for (const p of [...playlistTabItems, ...(Array.isArray(playlistSearch?.data?.items) ? playlistSearch.data.items : [])]) {
    const id = extractPlaylistIdFromPipedUrl(p?.url || p?.id);
    if (!id || seenPl.has(id) || seenAlb.has(id)) continue;
    seenPl.add(id);
    const countNum = Number(p?.videos);
    playlists.push({
      id,
      kind: 'playlist',
      title: String(p?.name || p?.title || 'Playlist').trim(),
      subtitle: [p?.uploaderName, Number.isFinite(countNum) && countNum > 0 ? `${countNum} pistas` : '']
        .filter(Boolean)
        .join(' · ') || 'Playlist',
      cover: sanitizeImage(p?.thumbnail),
    });
    if (playlists.length >= 30) break;
  }

  if (!channelData && !topSongs.length && !albums.length && !playlists.length) {
    return null;
  }

  return {
    artist: {
      id: resolvedId || `piped_${encodeURIComponent(artistName.toLowerCase())}`,
      name: artistName,
      subtitle: artistSubs || 'Piped / YouTube Music',
      subscribers: artistSubs,
      description: artistDescription,
      cover: artistCover || topSongs[0]?.cover || '',
      banner: artistBanner || artistCover || '',
      verified: Boolean(channelData?.verified),
    },
    topSongs: topSongs.slice(0, 50),
    albums: albums.slice(0, 30),
    singles: singles.slice(0, 30),
    playlists: playlists.slice(0, 30),
    videos: videos.slice(0, 30),
    relatedArtists: relatedArtists.slice(0, 16),
  };
}
