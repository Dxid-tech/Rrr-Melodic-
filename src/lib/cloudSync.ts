import {
  getDoc,
  getDocs,
  deleteDoc,
  setDoc,
  updateDoc,
  writeBatch,
  doc,
  collection,
  query,
  where,
  orderBy,
  startAfter,
  limit,
  documentId,
  serverTimestamp,
  type QueryDocumentSnapshot,
  type QuerySnapshot,
  type Query,
  type DocumentData,
} from 'firebase/firestore';
import type {
  EqPresetId,
  HomeSourceFilter,
  Language,
  PlatformId,
  PlayerBackground,
  PlayerLayout,
  Playlist,
  RemoteCollection,
  RestoreMode,
  Track,
} from '../types';
import {
  getFirebaseAuthSafe,
  getFirestoreDbSafe,
  handleFirestoreError,
  OperationType,
} from './firebase';

const VALID_LANGS: readonly Language[] = ['system', 'es', 'en'];
const VALID_PLATFORMS: readonly PlatformId[] = [
  'youtube',
  'soundcloud',
  'spotify',
  'deezer',
  'yandex',
  'vk',
  'radio',
  'all',
];
const VALID_HOME_FILTERS: readonly HomeSourceFilter[] = ['all', 'local', 'network'];
const VALID_LAYOUTS: readonly PlayerLayout[] = ['standard', 'vinyl', 'big'];
const VALID_BGS: readonly PlayerBackground[] = ['none', 'tint', 'unified', 'cover', 'color'];
const VALID_RESTORE: readonly RestoreMode[] = ['nothing', 'track'];
const VALID_INSERT: readonly ('start' | 'end')[] = ['start', 'end'];
const VALID_EQ_PRESETS: readonly EqPresetId[] = [
  'flat',
  'bass',
  'pop',
  'rock',
  'electronic',
  'vocal',
  'jazz',
  'custom',
];
const VALID_SUB_KINDS = new Set<RemoteCollection['kind']>(['playlist', 'artist', 'album', 'channel']);
const VALID_TRACK_PLATFORMS = new Set<Track['platform']>([
  'youtube',
  'soundcloud',
  'spotify',
  'deezer',
  'vk',
  'yandex',
  'radio',
  'local',
]);

const HEX_COLOR_RE = /^#[0-9a-fA-F]{6}$/;
const SAFE_ID_RE = /^[a-zA-Z0-9_-]+$/;
const PAGE_SIZE = 250;
const BATCH_CHUNK_SIZE = 350;

function simpleHash(input: string): string {
  let h = 2166136261;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(36);
}

function sanitizeDocId(raw: string, fallbackPrefix = 'item'): string {
  const original = String(raw || '').trim();
  const cleaned = original
    .replace(/[^a-zA-Z0-9_-]/g, '_')
    .replace(/_+/g, '_')
    .replace(/^_+|_+$/g, '');
  if (cleaned && cleaned === original && cleaned.length <= 120 && SAFE_ID_RE.test(cleaned)) {
    return cleaned;
  }
  const suffix = `_${simpleHash(original || fallbackPrefix)}`;
  if (cleaned) {
    const trimmed = cleaned.slice(0, Math.max(1, 120 - suffix.length));
    const candidate = `${trimmed}${suffix}`;
    if (SAFE_ID_RE.test(candidate)) return candidate;
  }
  return `${fallbackPrefix}${suffix}`;
}

function sanitizeString(value: unknown, maxLen: number, fallback = ''): string {
  const str = typeof value === 'string' ? value.trim() : fallback;
  return str.slice(0, maxLen);
}

function sanitizeHttpsUrl(value: unknown, maxLen: number): string {
  if (typeof value !== 'string') return '';
  const trimmed = value.trim();
  if (!trimmed.startsWith('https://')) return '';
  return trimmed.slice(0, maxLen);
}

function sanitizeStringArray(value: unknown, maxItems: number, maxItemLen = 160): string[] {
  if (!Array.isArray(value)) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of value) {
    if (typeof item !== 'string') continue;
    const trimmed = item.trim().slice(0, maxItemLen);
    if (!trimmed || seen.has(trimmed)) continue;
    seen.add(trimmed);
    out.push(trimmed);
    if (out.length >= maxItems) break;
  }
  return out;
}

function pickEnum<T extends string>(val: unknown, allowed: readonly T[], fallback: T): T {
  return typeof val === 'string' && (allowed as readonly string[]).includes(val)
    ? (val as T)
    : fallback;
}

function isCloudSyncableTrack(track: Track): boolean {
  if (!track || !track.id) return false;
  if (track.youtubeId && track.youtubeId.trim().length > 0) return true;
  const src = typeof track.src === 'string' ? track.src.trim() : '';
  if (src.startsWith('https://')) return true;
  if (track.platform !== 'local') return true;
  return false;
}

function sanitizeTrackDoc(track: Track): Record<string, string | number> {
  const platform: Track['platform'] = VALID_TRACK_PLATFORMS.has(track.platform)
    ? track.platform
    : 'youtube';
  const safeCover = sanitizeHttpsUrl(track.cover, 600);
  const rawSrc = typeof track.src === 'string' ? track.src.trim() : '';
  const safeSrc = rawSrc.startsWith('https://') ? rawSrc.slice(0, 600) : '';
  const duration = Number.isFinite(track.duration)
    ? Math.min(864000, Math.max(0, Math.round(track.duration)))
    : 0;
  const out: Record<string, string | number> = {
    trackId: sanitizeString(track.id, 160, 'track') || 'track',
    title: sanitizeString(track.title, 200, 'Sin título') || 'Sin título',
    artist: sanitizeString(track.artist, 160, 'Artista') || 'Artista',
    platform,
    duration,
    src: safeSrc,
  };
  const album = sanitizeString(track.album, 160);
  if (album) out.album = album;
  if (safeCover) out.cover = safeCover;
  const youtubeId = sanitizeString(track.youtubeId, 40);
  if (youtubeId) out.youtubeId = youtubeId;
  const genre = sanitizeString(track.genre, 60);
  if (genre) out.genre = genre;
  const year = sanitizeString(track.year, 12);
  if (year) out.year = year;
  if (typeof track.addedAt === 'number' && Number.isFinite(track.addedAt) && track.addedAt >= 0) {
    out.addedAt = Math.round(track.addedAt);
  }
  return out;
}

function hydrateTrackFromDoc(raw: unknown, fallbackId = ''): Track | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const id =
    typeof r.trackId === 'string' && r.trackId.trim()
      ? r.trackId.trim()
      : typeof r.id === 'string' && r.id.trim()
      ? r.id.trim()
      : fallbackId;
  if (!id) return null;
  const rawPlat = typeof r.platform === 'string' ? r.platform : 'youtube';
  const platform: Track['platform'] = VALID_TRACK_PLATFORMS.has(rawPlat as Track['platform'])
    ? (rawPlat as Track['platform'])
    : 'youtube';
  return {
    id,
    title: typeof r.title === 'string' && r.title.trim() ? r.title.trim() : 'Track',
    artist: typeof r.artist === 'string' && r.artist.trim() ? r.artist.trim() : 'Artist',
    album: typeof r.album === 'string' ? r.album : undefined,
    platform,
    cover: typeof r.cover === 'string' && r.cover.startsWith('https://') ? r.cover : undefined,
    duration: typeof r.duration === 'number' && Number.isFinite(r.duration) ? r.duration : 0,
    youtubeId: typeof r.youtubeId === 'string' ? r.youtubeId : undefined,
    src: typeof r.src === 'string' && r.src.startsWith('https://') ? r.src : '',
    genre: typeof r.genre === 'string' ? r.genre : undefined,
    year: typeof r.year === 'string' ? r.year : undefined,
    addedAt: typeof r.addedAt === 'number' ? r.addedAt : undefined,
  };
}

// Per-UID in-memory caches to avoid redundant Firestore reads/writes and respect quotas
const knownExistingDocs = new Set<string>();
const lastSavedHashes = new Map<string, string>();
// Track previously synced IDs inside playlists so removals propagate cleanly
const knownPlaylistTrackDocIds = new Map<string, Set<string>>();

export function resetCloudSyncCache(): void {
  knownExistingDocs.clear();
  lastSavedHashes.clear();
  knownPlaylistTrackDocIds.clear();
}

export interface CloudProfileInput {
  name: string;
  handle: string;
  tags: string;
  email?: string;
  photoUrl?: string;
  lang: Language;
  accentColor: string;
  tasteGenres: string[];
  likedTrackIds: string[];
  hiddenTrackIds: string[];
  hiddenAlbumKeys: string[];
  totalPlays: number;
}

export interface CloudSettingsInput {
  platform: PlatformId;
  homeSourceFilter: HomeSourceFilter;
  playerLayout: PlayerLayout;
  playerBg: PlayerBackground;
  visualizerEnabled: boolean;
  showPlatformTag: boolean;
  restoreMode: RestoreMode;
  insertPos: 'start' | 'end';
  continueQueue: boolean;
  infinityQueue: boolean;
  uiScale: number;
  disableTabletLayout: boolean;
  reduceEffects: boolean;
  eqEnabled: boolean;
  eqPreset: EqPresetId;
}

export interface CloudSyncCounts {
  libraryTracks: number;
  likedTracks: number;
  playlists: number;
  playlistTracks: number;
  subscriptions: number;
}

export interface CloudUserData {
  profile: Partial<CloudProfileInput> | null;
  settings: Partial<CloudSettingsInput> | null;
  playlists: Playlist[];
  likedTracks: Track[];
  libraryTracks: Track[];
  subscriptions: RemoteCollection[];
}

function getVerifiedCurrentUid(expectedUid: string): string | null {
  const auth = getFirebaseAuthSafe();
  const user = auth?.currentUser;
  if (!user || user.uid !== expectedUid || !SAFE_ID_RE.test(expectedUid)) return null;
  if (!user.emailVerified) return null;
  return user.uid;
}

/**
 * Paginates an owner-scoped collection completely (no silent 50-doc truncation)
 * while respecting Firestore rules (`where('ownerId', '==', uid)`) and bounded page sizes.
 */
async function fetchAllOwnedDocs(
  db: NonNullable<ReturnType<typeof getFirestoreDbSafe>>,
  pathSegments: [string, ...string[]],
  uid: string,
  errorPath: string
): Promise<QueryDocumentSnapshot<DocumentData>[]> {
  const allDocs: QueryDocumentSnapshot<DocumentData>[] = [];
  let cursor: QueryDocumentSnapshot<DocumentData> | null = null;
  try {
    while (true) {
      const colRef = collection(db, ...pathSegments);
      const q: Query<DocumentData> = cursor
        ? query(
            colRef,
            where('ownerId', '==', uid),
            orderBy(documentId()),
            startAfter(cursor),
            limit(PAGE_SIZE)
          )
        : query(
            colRef,
            where('ownerId', '==', uid),
            orderBy(documentId()),
            limit(PAGE_SIZE)
          );
      const snap: QuerySnapshot<DocumentData> = await getDocs(q);
      if (snap.empty) break;
      snap.forEach((d: QueryDocumentSnapshot<DocumentData>) => allDocs.push(d));
      if (snap.docs.length < PAGE_SIZE) break;
      cursor = snap.docs[snap.docs.length - 1];
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, errorPath);
  }
  return allDocs;
}

interface PendingBatchOp {
  type: 'set' | 'update' | 'delete';
  path: string;
  ref: ReturnType<typeof doc>;
  data?: Record<string, unknown>;
  hash?: string;
}

async function commitBatchedOps(
  db: NonNullable<ReturnType<typeof getFirestoreDbSafe>>,
  ops: PendingBatchOp[],
  errorPath: string
): Promise<void> {
  for (let i = 0; i < ops.length; i += BATCH_CHUNK_SIZE) {
    const chunk = ops.slice(i, i + BATCH_CHUNK_SIZE);
    const batch = writeBatch(db);
    for (const op of chunk) {
      if (op.type === 'delete') {
        batch.delete(op.ref);
      } else if (op.type === 'update' && op.data) {
        batch.update(op.ref, op.data);
      } else if (op.type === 'set' && op.data) {
        batch.set(op.ref, op.data);
      }
    }
    try {
      await batch.commit();
      for (const op of chunk) {
        if (op.type === 'delete') {
          knownExistingDocs.delete(op.path);
          lastSavedHashes.delete(op.path);
        } else {
          knownExistingDocs.add(op.path);
          if (op.hash) lastSavedHashes.set(op.path, op.hash);
        }
      }
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, errorPath);
    }
  }
}

export async function loadCloudUserData(uid: string): Promise<CloudUserData | null> {
  const db = getFirestoreDbSafe();
  const auth = getFirebaseAuthSafe();
  if (!db || !auth?.currentUser || auth.currentUser.uid !== uid || !SAFE_ID_RE.test(uid)) {
    return null;
  }

  const profilePath = `users/${uid}/profile/info`;
  const settingsPath = `users/${uid}/settings/preferences`;
  const playlistsPath = `users/${uid}/playlists`;
  const likedPath = `users/${uid}/likedTracks`;
  const libraryPath = `users/${uid}/libraryTracks`;
  const subsPath = `users/${uid}/subscriptions`;

  let profile: Partial<CloudProfileInput> | null = null;
  let settings: Partial<CloudSettingsInput> | null = null;
  const playlists: Playlist[] = [];
  const likedTracks: Track[] = [];
  const libraryTracks: Track[] = [];
  const subscriptions: RemoteCollection[] = [];

  try {
    const snap = await getDoc(doc(db, 'users', uid, 'profile', 'info'));
    if (snap.exists()) {
      knownExistingDocs.add(profilePath);
      const d = snap.data() as Record<string, unknown>;
      profile = {
        name: typeof d.name === 'string' ? d.name : undefined,
        handle: typeof d.handle === 'string' ? d.handle : undefined,
        tags: typeof d.tags === 'string' ? d.tags : undefined,
        email: typeof d.email === 'string' ? d.email : undefined,
        photoUrl: typeof d.photoUrl === 'string' ? d.photoUrl : undefined,
        lang: pickEnum<Language>(d.lang, VALID_LANGS, 'es'),
        accentColor:
          typeof d.accentColor === 'string' && HEX_COLOR_RE.test(d.accentColor)
            ? d.accentColor
            : undefined,
        tasteGenres: sanitizeStringArray(d.tasteGenres, 20, 60),
        likedTrackIds: sanitizeStringArray(d.likedTrackIds, 500, 160),
        hiddenTrackIds: sanitizeStringArray(d.hiddenTrackIds, 500, 160),
        hiddenAlbumKeys: sanitizeStringArray(d.hiddenAlbumKeys, 300, 200),
        totalPlays:
          typeof d.totalPlays === 'number' && Number.isFinite(d.totalPlays)
            ? Math.max(0, Math.round(d.totalPlays))
            : undefined,
      };
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, profilePath);
  }

  try {
    const snap = await getDoc(doc(db, 'users', uid, 'settings', 'preferences'));
    if (snap.exists()) {
      knownExistingDocs.add(settingsPath);
      const d = snap.data() as Record<string, unknown>;
      settings = {
        platform: pickEnum<PlatformId>(d.platform, VALID_PLATFORMS, 'youtube'),
        homeSourceFilter: pickEnum<HomeSourceFilter>(d.homeSourceFilter, VALID_HOME_FILTERS, 'all'),
        playerLayout: pickEnum<PlayerLayout>(d.playerLayout, VALID_LAYOUTS, 'standard'),
        playerBg: pickEnum<PlayerBackground>(d.playerBg, VALID_BGS, 'tint'),
        visualizerEnabled: typeof d.visualizerEnabled === 'boolean' ? d.visualizerEnabled : true,
        showPlatformTag: typeof d.showPlatformTag === 'boolean' ? d.showPlatformTag : true,
        restoreMode: pickEnum<RestoreMode>(d.restoreMode, VALID_RESTORE, 'track'),
        insertPos: pickEnum<'start' | 'end'>(d.insertPos, VALID_INSERT, 'end'),
        continueQueue: typeof d.continueQueue === 'boolean' ? d.continueQueue : true,
        infinityQueue: typeof d.infinityQueue === 'boolean' ? d.infinityQueue : true,
        uiScale:
          typeof d.uiScale === 'number' && Number.isFinite(d.uiScale)
            ? Math.min(140, Math.max(80, Math.round(d.uiScale)))
            : 100,
        disableTabletLayout: Boolean(d.disableTabletLayout),
        reduceEffects: Boolean(d.reduceEffects),
        eqEnabled: Boolean(d.eqEnabled),
        eqPreset: pickEnum<EqPresetId>(d.eqPreset, VALID_EQ_PRESETS, 'flat'),
      };
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, settingsPath);
  }

  // Load ALL liked tracks (unlimited subcollection, paginated)
  const likedDocs = await fetchAllOwnedDocs(db, ['users', uid, 'likedTracks'], uid, likedPath);
  for (const docSnap of likedDocs) {
    const docPath = `${likedPath}/${docSnap.id}`;
    knownExistingDocs.add(docPath);
    const track = hydrateTrackFromDoc(docSnap.data(), docSnap.id);
    if (track) {
      likedTracks.push(track);
      lastSavedHashes.set(docPath, simpleHash(JSON.stringify(sanitizeTrackDoc(track))));
    }
  }

  // Load ALL synced library tracks (unlimited subcollection, paginated)
  const libDocs = await fetchAllOwnedDocs(db, ['users', uid, 'libraryTracks'], uid, libraryPath);
  for (const docSnap of libDocs) {
    const docPath = `${libraryPath}/${docSnap.id}`;
    knownExistingDocs.add(docPath);
    const track = hydrateTrackFromDoc(docSnap.data(), docSnap.id);
    if (track) {
      libraryTracks.push(track);
      lastSavedHashes.set(docPath, simpleHash(JSON.stringify(sanitizeTrackDoc(track))));
    }
  }

  // Load ALL playlists and their unlimited tracks subcollections
  const playlistDocs = await fetchAllOwnedDocs(db, ['users', uid, 'playlists'], uid, playlistsPath);
  for (const docSnap of playlistDocs) {
    const docPath = `${playlistsPath}/${docSnap.id}`;
    knownExistingDocs.add(docPath);
    const d = docSnap.data() as Record<string, unknown>;
    const subTracksPath = `${docPath}/tracks`;
    const subDocs = await fetchAllOwnedDocs(
      db,
      ['users', uid, 'playlists', docSnap.id, 'tracks'],
      uid,
      subTracksPath
    );

    let tracks: Track[] = [];
    const docIdSet = new Set<string>();
    if (subDocs.length > 0) {
      const ordered = subDocs
        .map((sd) => {
          const sdPath = `${subTracksPath}/${sd.id}`;
          knownExistingDocs.add(sdPath);
          docIdSet.add(sd.id);
          const data = sd.data() as Record<string, unknown>;
          const pos =
            typeof data.position === 'number' && Number.isFinite(data.position)
              ? data.position
              : Number.MAX_SAFE_INTEGER;
          const track = hydrateTrackFromDoc(data, sd.id);
          if (track) {
            lastSavedHashes.set(
              sdPath,
              simpleHash(JSON.stringify({ ...sanitizeTrackDoc(track), position: pos }))
            );
          }
          return { pos, track };
        })
        .filter((item): item is { pos: number; track: Track } => Boolean(item.track))
        .sort((a, b) => a.pos - b.pos);
      tracks = ordered.map((item) => item.track);
    } else if (Array.isArray(d.tracks)) {
      // Backward compatibility for legacy playlists storing inline tracks array
      tracks = d.tracks
        .map((raw) => hydrateTrackFromDoc(raw))
        .filter((t): t is Track => Boolean(t));
    }
    knownPlaylistTrackDocIds.set(docPath, docIdSet);

    playlists.push({
      id: docSnap.id,
      name: typeof d.name === 'string' && d.name.trim() ? d.name.trim() : 'Playlist',
      desc: typeof d.desc === 'string' ? d.desc : '',
      tracks,
      created:
        typeof d.created === 'number' && Number.isFinite(d.created)
          ? Math.max(0, Math.round(d.created))
          : Date.now(),
    });
  }

  // Load ALL subscriptions (unlimited, preserving all 4 kinds: playlist/artist/album/channel)
  const subDocs = await fetchAllOwnedDocs(db, ['users', uid, 'subscriptions'], uid, subsPath);
  for (const docSnap of subDocs) {
    const docPath = `${subsPath}/${docSnap.id}`;
    knownExistingDocs.add(docPath);
    const d = docSnap.data() as Record<string, unknown>;
    const rawKind =
      typeof d.kind === 'string' && VALID_SUB_KINDS.has(d.kind as RemoteCollection['kind'])
        ? (d.kind as RemoteCollection['kind'])
        : 'playlist';
    subscriptions.push({
      id: docSnap.id,
      kind: rawKind,
      title: typeof d.title === 'string' && d.title.trim() ? d.title.trim() : 'Collection',
      subtitle: typeof d.subtitle === 'string' ? d.subtitle : '',
      cover: typeof d.cover === 'string' && d.cover.startsWith('https://') ? d.cover : '',
    });
  }

  return { profile, settings, playlists, likedTracks, libraryTracks, subscriptions };
}

export async function saveCloudProfile(
  uid: string,
  input: CloudProfileInput,
  force = false
): Promise<boolean> {
  const db = getFirestoreDbSafe();
  const auth = getFirebaseAuthSafe();
  const verifiedUid = getVerifiedCurrentUid(uid);
  if (!db || !verifiedUid) return false;

  const path = `users/${verifiedUid}/profile/info`;
  const authEmail = auth?.currentUser?.email?.trim() || '';
  const safeAccent = HEX_COLOR_RE.test(input.accentColor) ? input.accentColor : '#f59e0b';
  const safePhotoUrl = sanitizeHttpsUrl(input.photoUrl, 512);

  // Keep bounded summary list on profile doc; full unlimited likes live in users/{uid}/likedTracks
  const fields: Record<string, unknown> = {
    name: sanitizeString(input.name, 120, 'Melodic Listener') || 'Melodic Listener',
    handle: sanitizeString(input.handle, 80, ''),
    tags: sanitizeString(input.tags, 240, ''),
    lang: pickEnum<Language>(input.lang, VALID_LANGS, 'es'),
    accentColor: safeAccent,
    tasteGenres: sanitizeStringArray(input.tasteGenres, 20, 60),
    likedTrackIds: sanitizeStringArray(input.likedTrackIds, 500, 160),
    hiddenTrackIds: sanitizeStringArray(input.hiddenTrackIds, 500, 160),
    hiddenAlbumKeys: sanitizeStringArray(input.hiddenAlbumKeys, 300, 200),
    totalPlays: Math.min(100000000, Math.max(0, Math.round(Number(input.totalPlays) || 0))),
  };

  if (authEmail && authEmail.length <= 254) {
    fields.email = authEmail;
  }
  if (safePhotoUrl) {
    fields.photoUrl = safePhotoUrl;
  }

  const hash = simpleHash(JSON.stringify(fields));
  if (!force && lastSavedHashes.get(path) === hash) return false;

  const ref = doc(db, 'users', verifiedUid, 'profile', 'info');
  let exists = knownExistingDocs.has(path);
  if (!exists) {
    try {
      const snap = await getDoc(ref);
      exists = snap.exists();
      if (exists) knownExistingDocs.add(path);
    } catch (err) {
      handleFirestoreError(err, OperationType.GET, path);
    }
  }

  try {
    if (exists) {
      await updateDoc(ref, {
        ...fields,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(ref, {
        ownerId: verifiedUid,
        ...fields,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      knownExistingDocs.add(path);
    }
    lastSavedHashes.set(path, hash);
    return true;
  } catch (err) {
    handleFirestoreError(err, exists ? OperationType.UPDATE : OperationType.CREATE, path);
  }
}

export async function saveCloudSettings(
  uid: string,
  input: CloudSettingsInput,
  force = false
): Promise<boolean> {
  const db = getFirestoreDbSafe();
  const verifiedUid = getVerifiedCurrentUid(uid);
  if (!db || !verifiedUid) return false;

  const path = `users/${verifiedUid}/settings/preferences`;
  const fields: Record<string, unknown> = {
    platform: pickEnum<PlatformId>(input.platform, VALID_PLATFORMS, 'youtube'),
    homeSourceFilter: pickEnum<HomeSourceFilter>(input.homeSourceFilter, VALID_HOME_FILTERS, 'all'),
    playerLayout: pickEnum<PlayerLayout>(input.playerLayout, VALID_LAYOUTS, 'standard'),
    playerBg: pickEnum<PlayerBackground>(input.playerBg, VALID_BGS, 'tint'),
    visualizerEnabled: Boolean(input.visualizerEnabled),
    showPlatformTag: Boolean(input.showPlatformTag),
    restoreMode: pickEnum<RestoreMode>(input.restoreMode, VALID_RESTORE, 'track'),
    insertPos: pickEnum<'start' | 'end'>(input.insertPos, VALID_INSERT, 'end'),
    continueQueue: Boolean(input.continueQueue),
    infinityQueue: Boolean(input.infinityQueue),
    uiScale: Math.min(140, Math.max(80, Math.round(Number(input.uiScale) || 100))),
    disableTabletLayout: Boolean(input.disableTabletLayout),
    reduceEffects: Boolean(input.reduceEffects),
    eqEnabled: Boolean(input.eqEnabled),
    eqPreset: pickEnum<EqPresetId>(input.eqPreset, VALID_EQ_PRESETS, 'flat'),
  };

  const hash = simpleHash(JSON.stringify(fields));
  if (!force && lastSavedHashes.get(path) === hash) return false;

  const ref = doc(db, 'users', verifiedUid, 'settings', 'preferences');
  let exists = knownExistingDocs.has(path);
  if (!exists) {
    try {
      const snap = await getDoc(ref);
      exists = snap.exists();
      if (exists) knownExistingDocs.add(path);
    } catch (err) {
      handleFirestoreError(err, OperationType.GET, path);
    }
  }

  try {
    if (exists) {
      await updateDoc(ref, {
        ...fields,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(ref, {
        ownerId: verifiedUid,
        ...fields,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      knownExistingDocs.add(path);
    }
    lastSavedHashes.set(path, hash);
    return true;
  } catch (err) {
    handleFirestoreError(err, exists ? OperationType.UPDATE : OperationType.CREATE, path);
  }
}

export async function syncCloudLikedTracks(
  uid: string,
  likedTracks: Track[],
  force = false
): Promise<number> {
  const db = getFirestoreDbSafe();
  const verifiedUid = getVerifiedCurrentUid(uid);
  if (!db || !verifiedUid) return 0;

  const basePath = `users/${verifiedUid}/likedTracks`;
  const ops: PendingBatchOp[] = [];
  const seenIds = new Set<string>();

  for (const track of likedTracks) {
    if (!track?.id || !isCloudSyncableTrack(track)) continue;
    const docId = sanitizeDocId(track.id, 'lk');
    if (seenIds.has(docId)) continue;
    seenIds.add(docId);

    const path = `${basePath}/${docId}`;
    const fields = sanitizeTrackDoc(track);
    const hash = simpleHash(JSON.stringify(fields));
    const exists = knownExistingDocs.has(path);
    if (exists && lastSavedHashes.get(path) === hash) continue;

    const ref = doc(db, 'users', verifiedUid, 'likedTracks', docId);
    ops.push(
      exists
        ? {
            type: 'update',
            path,
            ref,
            data: { ...fields, updatedAt: serverTimestamp() },
            hash,
          }
        : {
            type: 'set',
            path,
            ref,
            data: {
              ownerId: verifiedUid,
              ...fields,
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            },
            hash,
          }
    );
  }

  if (ops.length > 0) {
    await commitBatchedOps(db, ops, basePath);
  }
  return ops.length;
}

export async function removeCloudLikedTrack(uid: string, trackId: string): Promise<void> {
  const db = getFirestoreDbSafe();
  const auth = getFirebaseAuthSafe();
  if (!db || !auth?.currentUser || auth.currentUser.uid !== uid || !SAFE_ID_RE.test(uid)) return;
  const docId = sanitizeDocId(trackId, 'lk');
  const path = `users/${uid}/likedTracks/${docId}`;
  try {
    await deleteDoc(doc(db, 'users', uid, 'likedTracks', docId));
    knownExistingDocs.delete(path);
    lastSavedHashes.delete(path);
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

export async function syncCloudLibraryTracks(
  uid: string,
  libraryTracks: Track[],
  force = false
): Promise<number> {
  const db = getFirestoreDbSafe();
  const verifiedUid = getVerifiedCurrentUid(uid);
  if (!db || !verifiedUid) return 0;

  const basePath = `users/${verifiedUid}/libraryTracks`;
  const ops: PendingBatchOp[] = [];
  const seenIds = new Set<string>();

  for (const track of libraryTracks) {
    if (!track?.id || !isCloudSyncableTrack(track)) continue;
    const docId = sanitizeDocId(track.id, 'tr');
    if (seenIds.has(docId)) continue;
    seenIds.add(docId);

    const path = `${basePath}/${docId}`;
    const fields = sanitizeTrackDoc(track);
    const hash = simpleHash(JSON.stringify(fields));
    const exists = knownExistingDocs.has(path);
    if (exists && lastSavedHashes.get(path) === hash) continue;

    const ref = doc(db, 'users', verifiedUid, 'libraryTracks', docId);
    ops.push(
      exists
        ? {
            type: 'update',
            path,
            ref,
            data: { ...fields, updatedAt: serverTimestamp() },
            hash,
          }
        : {
            type: 'set',
            path,
            ref,
            data: {
              ownerId: verifiedUid,
              ...fields,
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            },
            hash,
          }
    );
  }

  if (ops.length > 0) {
    await commitBatchedOps(db, ops, basePath);
  }
  return ops.length;
}

export async function syncCloudPlaylists(
  uid: string,
  playlists: Playlist[],
  force = false
): Promise<{ playlists: number; tracks: number }> {
  const db = getFirestoreDbSafe();
  const verifiedUid = getVerifiedCurrentUid(uid);
  if (!db || !verifiedUid) return { playlists: 0, tracks: 0 };

  let syncedPlaylists = 0;
  let syncedTracks = 0;

  // Unlimited playlists — no artificial 25-playlist cap
  for (const pl of playlists) {
    const docId = sanitizeDocId(pl.id, 'pl');
    const path = `users/${verifiedUid}/playlists/${docId}`;
    const tracks = Array.isArray(pl.tracks) ? pl.tracks.filter(isCloudSyncableTrack) : [];

    // Keep parent playlist doc lightweight; unlimited tracks live in playlists/{docId}/tracks
    const metaFields = {
      name: sanitizeString(pl.name, 160, 'Playlist') || 'Playlist',
      desc: sanitizeString(pl.desc, 500, ''),
      trackCount: Math.min(1000000, tracks.length),
      created: Number.isFinite(pl.created) ? Math.max(0, Math.round(pl.created)) : Date.now(),
      tracks: [] as Record<string, string | number>[],
    };

    const metaHash = simpleHash(JSON.stringify(metaFields));
    if (force || lastSavedHashes.get(path) !== metaHash) {
      const ref = doc(db, 'users', verifiedUid, 'playlists', docId);
      let exists = knownExistingDocs.has(path);
      if (!exists) {
        try {
          const snap = await getDoc(ref);
          exists = snap.exists();
          if (exists) knownExistingDocs.add(path);
        } catch (err) {
          handleFirestoreError(err, OperationType.GET, path);
        }
      }

      try {
        if (exists) {
          await updateDoc(ref, {
            ...metaFields,
            updatedAt: serverTimestamp(),
          });
        } else {
          await setDoc(ref, {
            ownerId: verifiedUid,
            ...metaFields,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
          knownExistingDocs.add(path);
        }
        lastSavedHashes.set(path, metaHash);
        syncedPlaylists++;
      } catch (err) {
        handleFirestoreError(err, exists ? OperationType.UPDATE : OperationType.CREATE, path);
      }
    }

    // Sync unlimited ordered tracks into subcollection playlists/{docId}/tracks
    const tracksBasePath = `${path}/tracks`;
    const prevDocIds = knownPlaylistTrackDocIds.get(path) || new Set<string>();
    const currentDocIds = new Set<string>();
    const ops: PendingBatchOp[] = [];

    for (let position = 0; position < tracks.length; position++) {
      const track = tracks[position];
      const trackDocId = sanitizeDocId(track.id, 'pt');
      if (currentDocIds.has(trackDocId)) continue;
      currentDocIds.add(trackDocId);

      const trackPath = `${tracksBasePath}/${trackDocId}`;
      const fields = {
        ...sanitizeTrackDoc(track),
        position: Math.min(1000000, position),
      };
      const hash = simpleHash(JSON.stringify(fields));
      const exists = knownExistingDocs.has(trackPath);
      if (exists && lastSavedHashes.get(trackPath) === hash) continue;

      const tRef = doc(db, 'users', verifiedUid, 'playlists', docId, 'tracks', trackDocId);
      ops.push(
        exists
          ? {
              type: 'update',
              path: trackPath,
              ref: tRef,
              data: { ...fields, updatedAt: serverTimestamp() },
              hash,
            }
          : {
              type: 'set',
              path: trackPath,
              ref: tRef,
              data: {
                ownerId: verifiedUid,
                ...fields,
                createdAt: serverTimestamp(),
                updatedAt: serverTimestamp(),
              },
              hash,
            }
      );
    }

    // Remove tracks that were deleted from the playlist
    for (const staleId of prevDocIds) {
      if (!currentDocIds.has(staleId)) {
        const stalePath = `${tracksBasePath}/${staleId}`;
        ops.push({
          type: 'delete',
          path: stalePath,
          ref: doc(db, 'users', verifiedUid, 'playlists', docId, 'tracks', staleId),
        });
      }
    }

    if (ops.length > 0) {
      await commitBatchedOps(db, ops, tracksBasePath);
      syncedTracks += ops.filter((o) => o.type !== 'delete').length;
    }
    knownPlaylistTrackDocIds.set(path, currentDocIds);
  }

  return { playlists: syncedPlaylists, tracks: syncedTracks };
}

export async function deleteCloudPlaylist(uid: string, playlistId: string): Promise<void> {
  const db = getFirestoreDbSafe();
  const auth = getFirebaseAuthSafe();
  if (!db || !auth?.currentUser || auth.currentUser.uid !== uid || !SAFE_ID_RE.test(uid)) return;
  const docId = sanitizeDocId(playlistId, 'pl');
  const path = `users/${uid}/playlists/${docId}`;
  const tracksPath = `${path}/tracks`;

  // Delete subcollection track docs in batches before removing parent playlist doc
  const subDocs = await fetchAllOwnedDocs(
    db,
    ['users', uid, 'playlists', docId, 'tracks'],
    uid,
    tracksPath
  );
  if (subDocs.length > 0) {
    const deleteOps: PendingBatchOp[] = subDocs.map((sd) => ({
      type: 'delete',
      path: `${tracksPath}/${sd.id}`,
      ref: sd.ref,
    }));
    await commitBatchedOps(db, deleteOps, tracksPath);
  }

  try {
    await deleteDoc(doc(db, 'users', uid, 'playlists', docId));
    knownExistingDocs.delete(path);
    lastSavedHashes.delete(path);
    knownPlaylistTrackDocIds.delete(path);
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

export async function syncCloudSubscriptions(
  uid: string,
  subscriptions: RemoteCollection[],
  force = false
): Promise<number> {
  const db = getFirestoreDbSafe();
  const verifiedUid = getVerifiedCurrentUid(uid);
  if (!db || !verifiedUid) return 0;

  const basePath = `users/${verifiedUid}/subscriptions`;
  const ops: PendingBatchOp[] = [];
  const seenIds = new Set<string>();

  // Unlimited subscriptions, preserving all 4 kinds: playlist/artist/album/channel
  for (const sub of subscriptions) {
    if (!sub?.id) continue;
    const docId = sanitizeDocId(sub.id, 'sub');
    if (seenIds.has(docId)) continue;
    seenIds.add(docId);

    const path = `${basePath}/${docId}`;
    const kind: RemoteCollection['kind'] = VALID_SUB_KINDS.has(sub.kind) ? sub.kind : 'playlist';
    const fields = {
      title: sanitizeString(sub.title, 200, 'Collection') || 'Collection',
      subtitle: sanitizeString(sub.subtitle, 200, ''),
      kind,
      platform: 'youtube',
      cover: sanitizeHttpsUrl(sub.cover, 600),
      url: '',
    };

    const hash = simpleHash(JSON.stringify(fields));
    const exists = knownExistingDocs.has(path);
    if (exists && lastSavedHashes.get(path) === hash) continue;

    const ref = doc(db, 'users', verifiedUid, 'subscriptions', docId);
    ops.push(
      exists
        ? {
            type: 'update',
            path,
            ref,
            data: { ...fields, updatedAt: serverTimestamp() },
            hash,
          }
        : {
            type: 'set',
            path,
            ref,
            data: {
              ownerId: verifiedUid,
              ...fields,
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            },
            hash,
          }
    );
  }

  if (ops.length > 0) {
    await commitBatchedOps(db, ops, basePath);
  }
  return ops.length;
}
