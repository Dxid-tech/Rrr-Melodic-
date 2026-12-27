import {
  createUserWithEmailAndPassword,
  getRedirectResult,
  GoogleAuthProvider,
  onAuthStateChanged,
  reload,
  sendEmailVerification,
  sendPasswordResetEmail,
  signInWithCredential,
  signInWithEmailAndPassword,
  signInWithPopup,
  signInWithRedirect,
  signOut,
  updateProfile,
  type User,
} from 'firebase/auth';
import firebaseConfig from '../../firebase-applet-config.json';
import { isAndroidApkRuntime, signInWithAndroidExternalBrowser } from './androidBridge';
import { getFirebaseAuthSafe } from './firebase';

export const GOOGLE_GMAIL_SCOPE = 'https://www.googleapis.com/auth/gmail.readonly';
export const GOOGLE_DRIVE_SCOPE = 'https://www.googleapis.com/auth/drive.readonly';
export const GOOGLE_YOUTUBE_SCOPE = 'https://www.googleapis.com/auth/youtube.readonly';

export const SCOPES = [
  GOOGLE_YOUTUBE_SCOPE,
  'https://www.googleapis.com/auth/drive',
  'https://www.googleapis.com/auth/drive.activity',
  'https://www.googleapis.com/auth/drive.activity.readonly',
  'https://www.googleapis.com/auth/drive.appdata',
  'https://www.googleapis.com/auth/drive.apps.readonly',
  'https://www.googleapis.com/auth/drive.file',
  'https://www.googleapis.com/auth/drive.install',
  'https://www.googleapis.com/auth/drive.meet.readonly',
  'https://www.googleapis.com/auth/drive.metadata',
  'https://www.googleapis.com/auth/drive.metadata.readonly',
  'https://www.googleapis.com/auth/drive.photos.readonly',
  GOOGLE_DRIVE_SCOPE,
  'https://www.googleapis.com/auth/drive.scripts',
  'https://mail.google.com/',
  'https://www.googleapis.com/auth/gmail.addons.current.action.compose',
  'https://www.googleapis.com/auth/gmail.addons.current.message.action',
  'https://www.googleapis.com/auth/gmail.addons.current.message.metadata',
  'https://www.googleapis.com/auth/gmail.addons.current.message.readonly',
  'https://www.googleapis.com/auth/gmail.compose',
  'https://www.googleapis.com/auth/gmail.insert',
  'https://www.googleapis.com/auth/gmail.labels',
  'https://www.googleapis.com/auth/gmail.metadata',
  'https://www.googleapis.com/auth/gmail.modify',
  GOOGLE_GMAIL_SCOPE,
  'https://www.googleapis.com/auth/gmail.send',
  'https://www.googleapis.com/auth/gmail.settings.basic',
  'https://www.googleapis.com/auth/gmail.settings.sharing',
];

export type GoogleAuthScopeMode = 'basic' | 'youtube' | 'gmail' | 'drive';

export interface GoogleAuthOptions {
  loginHint?: string;
}

export interface SavedGoogleAccount {
  email: string;
  name?: string;
  photoUrl?: string;
  lastUsedAt: number;
}

const SAVED_ACCOUNTS_KEY = 'melodic_saved_google_accounts';
export const SAVED_GOOGLE_ACCOUNTS_EVENT = 'melodic-saved-google-accounts-changed';

/** Read saved Google account display metadata only (never stores tokens or secrets). */
export function loadSavedGoogleAccounts(): SavedGoogleAccount[] {
  try {
    const raw = localStorage.getItem(SAVED_ACCOUNTS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    const seen = new Set<string>();
    const out: SavedGoogleAccount[] = [];
    for (const item of parsed) {
      if (!item || typeof item !== 'object') continue;
      const r = item as Record<string, unknown>;
      const email = typeof r.email === 'string' ? r.email.trim() : '';
      const key = email.toLowerCase();
      if (!email || seen.has(key)) continue;
      seen.add(key);
      out.push({
        email,
        name: typeof r.name === 'string' && r.name.trim() ? r.name.trim() : undefined,
        photoUrl:
          typeof r.photoUrl === 'string' && r.photoUrl.startsWith('https://')
            ? r.photoUrl
            : undefined,
        lastUsedAt: typeof r.lastUsedAt === 'number' && Number.isFinite(r.lastUsedAt) ? r.lastUsedAt : 0,
      });
    }
    return out.sort((a, b) => b.lastUsedAt - a.lastUsedAt).slice(0, 10);
  } catch {
    return [];
  }
}

export function rememberGoogleAccount(input: {
  email?: string | null;
  name?: string | null;
  photoUrl?: string | null;
}): void {
  const email = String(input.email || '').trim();
  if (!email) return;
  try {
    const existing = loadSavedGoogleAccounts();
    const key = email.toLowerCase();
    const prev = existing.find((a) => a.email.toLowerCase() === key);
    const updated: SavedGoogleAccount = {
      email,
      name: (input.name && input.name.trim()) || prev?.name,
      photoUrl:
        (input.photoUrl && input.photoUrl.startsWith('https://') && input.photoUrl) || prev?.photoUrl,
      lastUsedAt: Date.now(),
    };
    const next = [updated, ...existing.filter((a) => a.email.toLowerCase() !== key)].slice(0, 10);
    localStorage.setItem(SAVED_ACCOUNTS_KEY, JSON.stringify(next));
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent(SAVED_GOOGLE_ACCOUNTS_EVENT, { detail: next }));
    }
  } catch {
    // Ignore restricted storage errors
  }
}

export function removeSavedGoogleAccount(email: string): void {
  const key = String(email || '').trim().toLowerCase();
  if (!key) return;
  try {
    const next = loadSavedGoogleAccounts().filter((a) => a.email.toLowerCase() !== key);
    localStorage.setItem(SAVED_ACCOUNTS_KEY, JSON.stringify(next));
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent(SAVED_GOOGLE_ACCOUNTS_EVENT, { detail: next }));
    }
  } catch {
    // Ignore restricted storage errors
  }
}

function buildProviderForMode(mode: GoogleAuthScopeMode, loginHint?: string): GoogleAuthProvider {
  const p = new GoogleAuthProvider();
  if (mode === 'youtube') p.addScope(GOOGLE_YOUTUBE_SCOPE);
  else if (mode === 'gmail') p.addScope(GOOGLE_GMAIL_SCOPE);
  else if (mode === 'drive') p.addScope(GOOGLE_DRIVE_SCOPE);
  const hint = String(loginHint || '').trim();
  p.setCustomParameters(
    hint ? { prompt: 'select_account', login_hint: hint } : { prompt: 'select_account' }
  );
  return p;
}

let isSigningIn = false;
let cachedDriveAccessToken: string | null = null;
let cachedGmailAccessToken: string | null = null;
let cachedYtAccessToken: string | null = null;
let pendingRedirectScope: GoogleAuthScopeMode = 'basic';

const REDIRECT_SCOPE_KEY = 'melodic_google_redirect_scope';
const SCOPED_TOKEN_CACHE_KEY = 'melodic_google_scoped_tokens';
const SCOPED_TOKEN_TTL_MS = 50 * 60 * 1000;

interface CachedTokenEntry {
  token: string;
  expiresAt: number;
}

function readCachedTokenEntry(mode: GoogleAuthScopeMode): string | null {
  try {
    const raw = localStorage.getItem(SCOPED_TOKEN_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Record<string, CachedTokenEntry | undefined>;
    const entry = parsed?.[mode];
    if (!entry || typeof entry.token !== 'string' || !entry.token) return null;
    if (typeof entry.expiresAt !== 'number' || entry.expiresAt <= Date.now()) {
      delete parsed[mode];
      localStorage.setItem(SCOPED_TOKEN_CACHE_KEY, JSON.stringify(parsed));
      return null;
    }
    return entry.token;
  } catch {
    return null;
  }
}

function writeCachedTokenEntry(mode: GoogleAuthScopeMode, token: string): void {
  try {
    const raw = localStorage.getItem(SCOPED_TOKEN_CACHE_KEY);
    const parsed = raw ? (JSON.parse(raw) as Record<string, CachedTokenEntry>) : {};
    parsed[mode] = { token, expiresAt: Date.now() + SCOPED_TOKEN_TTL_MS };
    localStorage.setItem(SCOPED_TOKEN_CACHE_KEY, JSON.stringify(parsed));
  } catch {
    // Ignore storage errors
  }
}

function clearCachedTokenEntries(): void {
  try {
    localStorage.removeItem(SCOPED_TOKEN_CACHE_KEY);
  } catch {
    // Ignore storage errors
  }
}

function savePendingRedirectScope(mode: GoogleAuthScopeMode): void {
  pendingRedirectScope = mode;
  try {
    sessionStorage.setItem(REDIRECT_SCOPE_KEY, mode);
  } catch {
    // Ignore restricted storage
  }
}

function consumePendingRedirectScope(): GoogleAuthScopeMode {
  let mode: GoogleAuthScopeMode = pendingRedirectScope;
  pendingRedirectScope = 'basic';
  try {
    const raw = sessionStorage.getItem(REDIRECT_SCOPE_KEY);
    if (raw === 'youtube' || raw === 'gmail' || raw === 'drive' || raw === 'basic') {
      mode = raw;
    }
    sessionStorage.removeItem(REDIRECT_SCOPE_KEY);
  } catch {
    // Ignore restricted storage
  }
  return mode;
}

function storeScopedToken(mode: GoogleAuthScopeMode, token: string): void {
  if (!token) return;
  if (mode === 'youtube') cachedYtAccessToken = token;
  else if (mode === 'gmail') cachedGmailAccessToken = token;
  else if (mode === 'drive') cachedDriveAccessToken = token;
  if (mode !== 'basic') writeCachedTokenEntry(mode, token);
}

function getGisScopesForMode(mode: GoogleAuthScopeMode): string[] {
  const base = ['openid', 'email', 'profile'];
  if (mode === 'youtube') return [GOOGLE_YOUTUBE_SCOPE, ...base];
  if (mode === 'gmail') return [GOOGLE_GMAIL_SCOPE, ...base];
  if (mode === 'drive') return [GOOGLE_DRIVE_SCOPE, ...base];
  return base;
}

export function getGoogleAccessToken(): string | null {
  if (!cachedDriveAccessToken) {
    cachedDriveAccessToken = readCachedTokenEntry('drive');
  }
  return cachedDriveAccessToken;
}

export function getGoogleGmailToken(): string | null {
  if (!cachedGmailAccessToken) {
    cachedGmailAccessToken = readCachedTokenEntry('gmail');
  }
  return cachedGmailAccessToken;
}

export function getGoogleYouTubeToken(): string | null {
  if (!cachedYtAccessToken) {
    cachedYtAccessToken = readCachedTokenEntry('youtube');
  }
  return cachedYtAccessToken;
}

export function clearGoogleAccessToken(): void {
  cachedDriveAccessToken = null;
  cachedGmailAccessToken = null;
  cachedYtAccessToken = null;
  clearCachedTokenEntries();
}

export function initGoogleAuth(
  onAuthSuccess?: (user: User, token: string) => void,
  onAuthCleared?: () => void
) {
  const auth = getFirebaseAuthSafe();
  if (!auth) {
    onAuthCleared?.();
    return () => {};
  }
  getRedirectResult(auth)
    .then((result) => {
      if (result?.user) {
        const mode = consumePendingRedirectScope();
        const credential = GoogleAuthProvider.credentialFromResult(result);
        const token = credential?.accessToken || '';
        if (token) storeScopedToken(mode, token);
        rememberGoogleAccount({
          email: result.user.email,
          name: result.user.displayName,
          photoUrl: result.user.photoURL,
        });
        onAuthSuccess?.(result.user, mode === 'basic' ? '' : token);
      }
    })
    .catch(() => {
      // Ignore redirect init errors
    });

  try {
    return onAuthStateChanged(auth, (user) => {
      if (user) {
        rememberGoogleAccount({
          email: user.email,
          name: user.displayName,
          photoUrl: user.photoURL,
        });
        // Restore any valid cached YouTube OAuth access token so session stays connected across reloads
        onAuthSuccess?.(user, getGoogleYouTubeToken() || '');
      } else if (!isSigningIn) {
        clearGoogleAccessToken();
        onAuthCleared?.();
      }
    });
  } catch {
    onAuthCleared?.();
    return () => {};
  }
}

interface GisTokenResponse {
  access_token?: string;
  error?: string;
  error_description?: string;
  scope?: string;
}

interface GisNamespace {
  accounts?: {
    oauth2?: {
      initTokenClient: (cfg: {
        client_id: string;
        scope: string;
        prompt?: string;
        hint?: string;
        callback: (resp: GisTokenResponse) => void;
        error_callback?: (err: { type?: string; message?: string }) => void;
      }) => { requestAccessToken: (override?: { prompt?: string; hint?: string }) => void };
    };
  };
}

let gisLoadPromise: Promise<void> | null = null;

function loadGoogleIdentityScript(): Promise<void> {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return Promise.reject(new Error('Google Identity unavailable outside browser'));
  }
  const win = window as unknown as { google?: GisNamespace };
  if (win.google?.accounts?.oauth2) return Promise.resolve();
  if (gisLoadPromise) return gisLoadPromise;
  gisLoadPromise = new Promise<void>((resolve, reject) => {
    const existing = document.querySelector('script[src="https://accounts.google.com/gsi/client"]');
    if (existing) {
      existing.addEventListener('load', () => resolve(), { once: true });
      existing.addEventListener('error', () => reject(new Error('Failed to load Google Identity')), { once: true });
      return;
    }
    const script = document.createElement('script');
    script.src = 'https://accounts.google.com/gsi/client';
    script.async = true;
    script.defer = true;
    script.onload = () => resolve();
    script.onerror = () => {
      gisLoadPromise = null;
      reject(new Error('Failed to load Google Identity'));
    };
    document.head.appendChild(script);
  });
  return gisLoadPromise;
}

async function requestGoogleTokenViaGis(
  mode: GoogleAuthScopeMode,
  options?: GoogleAuthOptions
): Promise<{
  user: { email: string | null; displayName: string | null; photoURL: string | null };
  accessToken: string;
  hasYouTubeScope: boolean;
}> {
  const clientId = String((firebaseConfig as { oAuthClientId?: string }).oAuthClientId || '').trim();
  if (!clientId) {
    throw new Error('Google OAuth client ID is not configured');
  }
  await loadGoogleIdentityScript();
  const win = window as unknown as { google?: GisNamespace };
  const oauth2 = win.google?.accounts?.oauth2;
  if (!oauth2) {
    throw new Error('Google Identity OAuth2 client unavailable');
  }

  const scopeList = getGisScopesForMode(mode);
  const hint = String(options?.loginHint || '').trim() || undefined;

  const tokenResp = await new Promise<GisTokenResponse>((resolve, reject) => {
    const client = oauth2.initTokenClient({
      client_id: clientId,
      scope: scopeList.join(' '),
      prompt: 'select_account',
      hint,
      callback: (resp) => {
        if (resp?.access_token) {
          resolve(resp);
        } else {
          const err = new Error(resp?.error_description || resp?.error || 'Google sign-in failed') as Error & {
            code?: string;
          };
          if (resp?.error === 'access_denied') err.code = 'auth/popup-closed-by-user';
          reject(err);
        }
      },
      error_callback: (err) => {
        const out = new Error(err?.message || err?.type || 'Google sign-in popup error') as Error & { code?: string };
        if (err?.type === 'popup_closed') out.code = 'auth/popup-closed-by-user';
        else if (err?.type === 'popup_failed_to_open') out.code = 'auth/popup-blocked';
        reject(out);
      },
    });
    client.requestAccessToken(hint ? { prompt: 'select_account', hint } : { prompt: 'select_account' });
  });

  const accessToken = String(tokenResp.access_token || '').trim();
  if (!accessToken) {
    throw new Error('No access token returned from Google sign-in');
  }

  let email: string | null = null;
  let displayName: string | null = null;
  let photoURL: string | null = null;
  try {
    const infoRes = await fetch('https://www.googleapis.com/oauth2/v3/userinfo', {
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    if (infoRes.ok) {
      const info = (await infoRes.json()) as {
        email?: string;
        name?: string;
        picture?: string;
      };
      email = info.email || null;
      displayName = info.name || null;
      photoURL = info.picture || null;
    }
  } catch {
    // Ignore optional profile fetch error
  }

  const grantedYt =
    mode === 'youtube' && (!tokenResp.scope || tokenResp.scope.includes('youtube'));
  storeScopedToken(mode, accessToken);
  rememberGoogleAccount({ email, name: displayName, photoUrl: photoURL });

  return {
    user: { email, displayName, photoURL },
    accessToken,
    hasYouTubeScope: Boolean(grantedYt),
  };
}

async function runAndroidApkGoogleSignIn(mode: GoogleAuthScopeMode): Promise<{
  user: User;
  accessToken: string;
  hasYouTubeScope: boolean;
}> {
  const lang =
    typeof navigator !== 'undefined' && navigator.language?.toLowerCase().startsWith('es')
      ? 'es'
      : 'en';
  const ext = await signInWithAndroidExternalBrowser({
    includeYouTubeScope: mode === 'youtube',
    scope: mode,
    lang,
  });
  if (ext?.cancelled) {
    const cancelErr = new Error('Google sign-in cancelled') as Error & { code?: string };
    cancelErr.code = 'auth/popup-closed-by-user';
    throw cancelErr;
  }
  if (!ext?.ok || !ext.accessToken) {
    throw new Error(ext?.error || 'No se pudo completar el inicio de sesión con Google en Android.');
  }
  const auth = getFirebaseAuthSafe();
  if (!auth) {
    throw new Error('Firebase Auth no está disponible en este entorno.');
  }
  const cred = GoogleAuthProvider.credential(ext.idToken || null, ext.accessToken);
  const userCred = await signInWithCredential(auth, cred);
  storeScopedToken(mode, ext.accessToken);
  rememberGoogleAccount({
    email: userCred.user.email,
    name: userCred.user.displayName,
    photoUrl: userCred.user.photoURL,
  });
  return {
    user: userCred.user,
    accessToken: mode === 'basic' ? '' : ext.accessToken,
    hasYouTubeScope: mode === 'youtube' && Boolean(ext.hasYouTubeScope ?? true),
  };
}

export interface GoogleSignInResult {
  user: Pick<User, 'email' | 'displayName' | 'photoURL'>;
  accessToken: string;
  hasYouTubeScope?: boolean;
}

async function signInWithGoogleMode(
  mode: GoogleAuthScopeMode,
  options?: GoogleAuthOptions
): Promise<{
  user: Pick<User, 'email' | 'displayName' | 'photoURL'>;
  accessToken: string;
  hasYouTubeScope: boolean;
} | null> {
  isSigningIn = true;
  const activeProvider = buildProviderForMode(mode, options?.loginHint);
  try {
    if (isAndroidApkRuntime()) {
      return await runAndroidApkGoogleSignIn(mode);
    }
    const auth = getFirebaseAuthSafe();
    if (!auth) {
      return await requestGoogleTokenViaGis(mode, options);
    }
    const result = await signInWithPopup(auth, activeProvider);
    const credential = GoogleAuthProvider.credentialFromResult(result);
    const token = credential?.accessToken || '';
    if (mode !== 'basic' && !token) {
      throw new Error('No access token returned from Google sign-in');
    }
    if (token) storeScopedToken(mode, token);
    rememberGoogleAccount({
      email: result.user.email,
      name: result.user.displayName,
      photoUrl: result.user.photoURL,
    });
    return {
      user: result.user,
      accessToken: mode === 'basic' ? '' : token,
      hasYouTubeScope: mode === 'youtube' && Boolean(token),
    };
  } catch (err: unknown) {
    const code = (err as { code?: string })?.code || '';
    const inIframe = typeof window !== 'undefined' && window.self !== window.top;

    // Fall back to Google Identity Services token popup when Firebase popup storage is restricted
    if (
      !isAndroidApkRuntime() &&
      (code === 'auth/operation-not-supported-in-this-environment' ||
        code === 'auth/web-storage-unsupported' ||
        (inIframe && code === 'auth/unauthorized-domain'))
    ) {
      try {
        return await requestGoogleTokenViaGis(mode, options);
      } catch (gisErr: unknown) {
        const gisCode = (gisErr as { code?: string })?.code || '';
        if (gisCode === 'auth/popup-closed-by-user' || gisCode === 'auth/popup-blocked') {
          throw gisErr;
        }
      }
    }

    const auth = getFirebaseAuthSafe();
    if (
      auth &&
      !isAndroidApkRuntime() &&
      !inIframe &&
      (code === 'auth/popup-blocked' || code === 'auth/operation-not-supported-in-this-environment')
    ) {
      savePendingRedirectScope(mode);
      await signInWithRedirect(auth, activeProvider);
      return null;
    }

    throw err;
  } finally {
    isSigningIn = false;
  }
}

/** Basic Google Sign-In for Firebase Auth & Firestore sync — requests NO sensitive scopes. */
export async function signInWithGoogle(options?: GoogleAuthOptions): Promise<GoogleSignInResult | null> {
  return signInWithGoogleMode('basic', options);
}

/** Incremental authorization requesting ONLY YouTube Music read access. */
export async function authorizeGoogleYouTube(options?: GoogleAuthOptions): Promise<{
  user: Pick<User, 'email' | 'displayName' | 'photoURL'>;
  accessToken: string;
  hasYouTubeScope: boolean;
} | null> {
  return signInWithGoogleMode('youtube', options);
}

/** Alias kept for compatibility with existing YouTube Music settings panel imports. */
export async function signInWithGoogleYouTube(options?: GoogleAuthOptions) {
  return authorizeGoogleYouTube(options);
}

/** Incremental authorization requesting ONLY Gmail read access. */
export async function authorizeGoogleGmail(options?: GoogleAuthOptions): Promise<GoogleSignInResult | null> {
  return signInWithGoogleMode('gmail', options);
}

/** Incremental authorization requesting ONLY Google Drive read access. */
export async function authorizeGoogleDrive(options?: GoogleAuthOptions): Promise<GoogleSignInResult | null> {
  return signInWithGoogleMode('drive', options);
}

export function formatFirebaseAuthError(err: unknown, es: boolean): string {
  const code = String((err as { code?: string })?.code || '');
  switch (code) {
    case 'auth/operation-not-allowed':
      return es
        ? 'Activa "Correo electrónico/Contraseña" en Firebase Console → Authentication → Sign-in method, o inicia sesión con Google.'
        : 'Enable "Email/Password" in Firebase Console → Authentication → Sign-in method, or sign in with Google.';
    case 'auth/invalid-credential':
    case 'auth/wrong-password':
    case 'auth/user-not-found':
      return es
        ? 'Correo o contraseña incorrectos.'
        : 'Incorrect email or password.';
    case 'auth/email-already-in-use':
      return es
        ? 'Este correo ya está registrado. Inicia sesión o usa Google.'
        : 'This email is already registered. Sign in or use Google.';
    case 'auth/weak-password':
      return es
        ? 'La contraseña debe tener al menos 6 caracteres.'
        : 'Password must be at least 6 characters.';
    case 'auth/invalid-email':
      return es ? 'Introduce un correo válido.' : 'Enter a valid email address.';
    case 'auth/too-many-requests':
      return es
        ? 'Demasiados intentos. Espera unos minutos e inténtalo de nuevo.'
        : 'Too many attempts. Wait a few minutes and try again.';
    case 'auth/network-request-failed':
      return es
        ? 'Error de red al conectar con Firebase.'
        : 'Network error connecting to Firebase.';
    default:
      return err instanceof Error && err.message
        ? err.message
        : es
        ? 'No se pudo completar el acceso con Firebase.'
        : 'Could not complete Firebase sign-in.';
  }
}

export async function signInWithEmail(email: string, password: string): Promise<User> {
  const auth = getFirebaseAuthSafe();
  if (!auth) throw new Error('Firebase Auth unavailable');
  isSigningIn = true;
  try {
    const cred = await signInWithEmailAndPassword(auth, email.trim(), password);
    rememberGoogleAccount({
      email: cred.user.email,
      name: cred.user.displayName,
      photoUrl: cred.user.photoURL,
    });
    return cred.user;
  } finally {
    isSigningIn = false;
  }
}

export async function registerWithEmail(
  email: string,
  password: string,
  displayName?: string
): Promise<User> {
  const auth = getFirebaseAuthSafe();
  if (!auth) throw new Error('Firebase Auth unavailable');
  isSigningIn = true;
  try {
    const cred = await createUserWithEmailAndPassword(auth, email.trim(), password);
    const cleanName = String(displayName || '').trim();
    if (cleanName) {
      await updateProfile(cred.user, { displayName: cleanName.slice(0, 120) }).catch(() => {});
    }
    await sendEmailVerification(cred.user).catch(() => {});
    rememberGoogleAccount({
      email: cred.user.email,
      name: cleanName || cred.user.displayName,
      photoUrl: cred.user.photoURL,
    });
    return cred.user;
  } finally {
    isSigningIn = false;
  }
}

export async function sendPasswordReset(email: string): Promise<void> {
  const auth = getFirebaseAuthSafe();
  if (!auth) throw new Error('Firebase Auth unavailable');
  await sendPasswordResetEmail(auth, email.trim());
}

export async function sendVerificationEmailToCurrentUser(): Promise<boolean> {
  const auth = getFirebaseAuthSafe();
  const user = auth?.currentUser;
  if (!user || user.emailVerified) return false;
  await sendEmailVerification(user);
  return true;
}

export async function reloadCurrentUser(): Promise<User | null> {
  const auth = getFirebaseAuthSafe();
  const user = auth?.currentUser;
  if (!user) return null;
  await reload(user);
  return auth.currentUser;
}

export async function signOutGoogle(): Promise<void> {
  clearGoogleAccessToken();
  const auth = getFirebaseAuthSafe();
  if (auth) await signOut(auth);
}

export function getCurrentFirebaseUser(): User | null {
  return getFirebaseAuthSafe()?.currentUser ?? null;
}
