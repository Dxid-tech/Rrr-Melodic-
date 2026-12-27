import React, { useCallback, useEffect, useState } from 'react';
import {
  getRedirectResult,
  GoogleAuthProvider,
  signInWithPopup,
  signInWithRedirect,
  type UserCredential,
} from 'firebase/auth';
import firebaseConfig from '../../firebase-applet-config.json';
import { getFirebaseAuthSafe } from '../lib/firebase';
import { GOOGLE_DRIVE_SCOPE, GOOGLE_GMAIL_SCOPE, GOOGLE_YOUTUBE_SCOPE } from '../lib/googleAuth';

interface GisTokenResp {
  access_token?: string;
  scope?: string;
  error?: string;
  error_description?: string;
}

interface GisGlobal {
  accounts?: {
    oauth2?: {
      initTokenClient: (config: {
        client_id: string;
        scope: string;
        prompt?: string;
        callback: (resp: GisTokenResp) => void;
        error_callback?: (err: { type?: string; message?: string }) => void;
      }) => { requestAccessToken: (opts?: { prompt?: string }) => void };
    };
  };
}

function getGisScopes(mode: 'basic' | 'youtube' | 'gmail' | 'drive'): string {
  const base = ['openid', 'email', 'profile'];
  if (mode === 'youtube') base.push(GOOGLE_YOUTUBE_SCOPE);
  else if (mode === 'gmail') base.push(GOOGLE_GMAIL_SCOPE);
  else if (mode === 'drive') base.push(GOOGLE_DRIVE_SCOPE);
  return base.join(' ');
}

function loadGisScript(): Promise<void> {
  if (typeof window === 'undefined') return Promise.reject(new Error('No window'));
  if ((window as unknown as { google?: GisGlobal }).google?.accounts?.oauth2) {
    return Promise.resolve();
  }
  return new Promise((resolve, reject) => {
    const existing = document.querySelector('script[src="https://accounts.google.com/gsi/client"]');
    if (existing) {
      existing.addEventListener('load', () => resolve(), { once: true });
      existing.addEventListener('error', () => reject(new Error('GIS load error')), { once: true });
      return;
    }
    const script = document.createElement('script');
    script.src = 'https://accounts.google.com/gsi/client';
    script.async = true;
    script.defer = true;
    script.onload = () => resolve();
    script.onerror = () => reject(new Error('No se pudo cargar Google Identity Services'));
    document.head.appendChild(script);
  });
}

function buildProvider(scopeMode: 'basic' | 'youtube' | 'gmail' | 'drive'): GoogleAuthProvider {
  const p = new GoogleAuthProvider();
  if (scopeMode === 'youtube') p.addScope(GOOGLE_YOUTUBE_SCOPE);
  else if (scopeMode === 'gmail') p.addScope(GOOGLE_GMAIL_SCOPE);
  else if (scopeMode === 'drive') p.addScope(GOOGLE_DRIVE_SCOPE);
  p.setCustomParameters({ prompt: 'select_account' });
  return p;
}

export const AndroidAuthBridge: React.FC = () => {
  const params = new URLSearchParams(window.location.search);
  const nonce = params.get('nonce') || '';
  const wantYt = params.get('yt') === '1';
  const rawScope = params.get('scope') || '';
  const scopeMode: 'basic' | 'youtube' | 'gmail' | 'drive' = wantYt
    ? 'youtube'
    : rawScope === 'gmail'
    ? 'gmail'
    : rawScope === 'drive'
    ? 'drive'
    : 'basic';
  const es = (params.get('lang') || 'es').toLowerCase().startsWith('es');

  const [busy, setBusy] = useState(true);
  const [done, setDone] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const completeWithPayload = useCallback(
    async (payload: {
      accessToken: string;
      idToken?: string;
      email?: string;
      name?: string;
      photoUrl?: string;
      hasYouTubeScope: boolean;
    }) => {
      const bridgeRes = await fetch('/google-auth-complete', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          nonce,
          ok: true,
          accessToken: payload.accessToken,
          idToken: payload.idToken || '',
          email: payload.email || '',
          name: payload.name || '',
          photoUrl: payload.photoUrl || '',
          hasYouTubeScope: payload.hasYouTubeScope,
        }),
      });
      if (!bridgeRes.ok) {
        throw new Error(
          es
            ? 'No se pudo entregar la sesión a la app Melodic. Vuelve a intentarlo.'
            : 'Could not hand off sign-in to the Melodic app. Please try again.'
        );
      }
      setDone(true);
      setBusy(false);
      window.setTimeout(() => {
        window.location.href = 'app.melodic.player://oauth-done';
      }, 150);
    },
    [es, nonce]
  );

  const finishWithResult = useCallback(
    async (result: UserCredential, hasYouTubeScope: boolean) => {
      const credential = GoogleAuthProvider.credentialFromResult(result);
      const accessToken = credential?.accessToken || '';
      const idToken = credential?.idToken || '';
      if (!accessToken) {
        throw new Error(es ? 'Google no devolvió el token de acceso.' : 'Missing Google access token.');
      }
      await completeWithPayload({
        accessToken,
        idToken,
        email: result.user.email || '',
        name: result.user.displayName || '',
        photoUrl: result.user.photoURL || '',
        hasYouTubeScope,
      });
    },
    [completeWithPayload, es]
  );

  useEffect(() => {
    let active = true;
    const auth = getFirebaseAuthSafe();
    if (!auth) {
      setBusy(false);
      return () => {
        active = false;
      };
    }
    getRedirectResult(auth)
      .then(async (result) => {
        if (!active) return;
        if (result?.user) {
          await finishWithResult(result, wantYt);
        } else {
          setBusy(false);
        }
      })
      .catch((err: unknown) => {
        if (!active) return;
        setBusy(false);
        const code = (err as { code?: string })?.code || '';
        const msg = err instanceof Error ? err.message : '';
        if (
          code === 'auth/no-auth-event' ||
          code === 'auth/popup-closed-by-user' ||
          /missing initial state|sessionstorage/i.test(msg)
        ) {
          return;
        }
        setError(msg || null);
      });
    return () => {
      active = false;
    };
  }, [finishWithResult, wantYt]);

  const handleSignIn = async () => {
    setError(null);
    setBusy(true);
    try {
      // On authorized http://localhost:5000, prefer direct Google Identity Services OAuth
      // to avoid Android Chrome stalling on firebaseapp.com/__/auth/handler popups.
      const clientId = String((firebaseConfig as { oAuthClientId?: string }).oAuthClientId || '').trim();
      const canUseGis = window.location.hostname === 'localhost' && window.location.port === '5000' && Boolean(clientId);
      if (canUseGis) {
        try {
          await loadGisScript();
          const oauth2 = (window as unknown as { google?: GisGlobal }).google?.accounts?.oauth2;
          if (oauth2) {
            const tokenResp = await new Promise<GisTokenResp>((resolve, reject) => {
              const client = oauth2.initTokenClient({
                client_id: clientId,
                scope: getGisScopes(scopeMode),
                prompt: 'select_account',
                callback: (resp) => {
                  if (resp?.access_token) resolve(resp);
                  else {
                    const e = new Error(resp?.error_description || resp?.error || 'Google sign-in failed') as Error & { code?: string };
                    if (resp?.error === 'access_denied') e.code = 'auth/popup-closed-by-user';
                    reject(e);
                  }
                },
                error_callback: (err) => {
                  const e = new Error(err?.message || err?.type || 'Google popup error') as Error & { code?: string };
                  if (err?.type === 'popup_closed') e.code = 'auth/popup-closed-by-user';
                  reject(e);
                },
              });
              client.requestAccessToken({ prompt: 'select_account' });
            });
            const accessToken = String(tokenResp.access_token || '');
            let email = '';
            let name = '';
            let photoUrl = '';
            try {
              const infoRes = await fetch('https://www.googleapis.com/oauth2/v3/userinfo', {
                headers: { Authorization: `Bearer ${accessToken}` },
              });
              if (infoRes.ok) {
                const info = (await infoRes.json()) as { email?: string; name?: string; picture?: string };
                email = info.email || '';
                name = info.name || '';
                photoUrl = info.picture || '';
              }
            } catch {
              // Optional profile lookup failure does not block handing off the valid token
            }
            const grantedScope = String(tokenResp.scope || '');
            const hasYt = scopeMode === 'youtube' && (!grantedScope || grantedScope.includes('youtube'));
            await completeWithPayload({
              accessToken,
              email,
              name,
              photoUrl,
              hasYouTubeScope: hasYt,
            });
            return;
          }
        } catch (gisErr: unknown) {
          const gisCode = (gisErr as { code?: string })?.code || '';
          if (gisCode === 'auth/popup-closed-by-user') {
            throw gisErr;
          }
          // Fall through to Firebase Auth below on non-cancel GIS failures
        }
      }

      const auth = getFirebaseAuthSafe();
      if (!auth) {
        throw new Error(
          es
            ? 'Firebase Authentication no está disponible en este entorno.'
            : 'Firebase Authentication is not available in this environment.'
        );
      }
      const primaryProvider = buildProvider(scopeMode);
      try {
        const result = await signInWithPopup(auth, primaryProvider);
        await finishWithResult(result, scopeMode === 'youtube');
      } catch (err: unknown) {
        const code = (err as { code?: string })?.code || '';
        if (scopeMode !== 'basic' && (code === 'auth/invalid-credential' || code === 'auth/invalid-oauth-provider')) {
          const basicProvider = buildProvider('basic');
          try {
            const basicRes = await signInWithPopup(auth, basicProvider);
            await finishWithResult(basicRes, false);
            return;
          } catch (basicErr: unknown) {
            const basicCode = (basicErr as { code?: string })?.code || '';
            if (basicCode === 'auth/popup-blocked' || basicCode === 'auth/operation-not-supported-in-this-environment') {
              await signInWithRedirect(auth, basicProvider);
              return;
            }
            throw basicErr;
          }
        }
        if (code === 'auth/popup-blocked' || code === 'auth/operation-not-supported-in-this-environment') {
          await signInWithRedirect(auth, primaryProvider);
          return;
        }
        throw err;
      }
    } catch (err: unknown) {
      setBusy(false);
      const code = (err as { code?: string })?.code || '';
      if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
        setError(es ? 'Inicio de sesión cancelado.' : 'Sign-in cancelled.');
      } else if (code === 'auth/unauthorized-domain') {
        setError(
          es
            ? 'El dominio localhost no está autorizado en Firebase Auth.'
            : 'The localhost domain is not authorized in Firebase Auth.'
        );
      } else if (code === 'auth/network-request-failed') {
        setError(
          es
            ? 'Sin conexión estable con Google. Revisa tu internet e inténtalo de nuevo.'
            : 'Network error connecting to Google. Check your connection and try again.'
        );
      } else if (code === 'auth/internal-error' || code === 'auth/web-storage-unsupported') {
        setError(
          es
            ? 'El navegador bloqueó el acceso de sesión. Abre este enlace en Chrome con cookies permitidas e inténtalo de nuevo.'
            : 'The browser blocked sign-in storage. Open this link in Chrome with cookies enabled and try again.'
        );
      } else {
        setError(
          err instanceof Error
            ? err.message
            : es
            ? 'No se pudo completar el inicio de sesión con Google.'
            : 'Could not complete Google sign-in.'
        );
      }
    }
  };

  const handleCancel = async () => {
    try {
      await fetch('/google-auth-cancel', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ nonce }),
      });
    } catch {
      // Ignore cancel notification failure
    }
    window.location.href = 'app.melodic.player://oauth-done';
  };

  return (
    <div className="min-h-screen bg-[#070708] text-zinc-100 flex items-center justify-center p-5">
      <div className="w-full max-w-sm rounded-3xl bg-zinc-900/90 border border-white/10 p-6 space-y-5 shadow-2xl text-center">
        <div className="space-y-1.5">
          <p className="text-xs font-semibold uppercase tracking-widest text-amber-400">Melodic</p>
          <h1 className="font-display text-xl font-bold text-white">
            {done
              ? es
                ? 'Sesión conectada'
                : 'Account connected'
              : scopeMode === 'youtube'
              ? es
                ? 'Conectar YouTube Music'
                : 'Connect YouTube Music'
              : scopeMode === 'gmail'
              ? es
                ? 'Conectar Gmail'
                : 'Connect Gmail'
              : scopeMode === 'drive'
              ? es
                ? 'Conectar Google Drive'
                : 'Connect Google Drive'
              : es
              ? 'Conectar cuenta Google'
              : 'Connect Google account'}
          </h1>
          <p className="text-xs text-zinc-400 leading-relaxed">
            {done
              ? es
                ? 'Vuelve a la app para continuar con la sincronización.'
                : 'Return to the app to continue syncing.'
              : es
              ? 'Inicia sesión en el navegador seguro del sistema y volverás automáticamente a Melodic.'
              : 'Sign in with your system browser and return automatically to Melodic.'}
          </p>
        </div>

        {done ? (
          <a
            href="app.melodic.player://oauth-done"
            className="w-full h-11 px-4 rounded-xl bg-amber-400 text-zinc-950 font-semibold text-sm flex items-center justify-center"
          >
            {es ? 'Volver a Melodic' : 'Return to Melodic'}
          </a>
        ) : (
          <div className="space-y-2.5">
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleSignIn()}
              className="w-full h-11 px-4 rounded-xl bg-white hover:bg-zinc-100 text-zinc-900 font-semibold text-sm flex items-center justify-center gap-2.5 disabled:opacity-60"
            >
              <span>
                {busy
                  ? es
                    ? 'Conectando…'
                    : 'Connecting…'
                  : es
                  ? 'Continuar con Google'
                  : 'Continue with Google'}
              </span>
            </button>
            <button
              type="button"
              onClick={() => void handleCancel()}
              className="w-full h-10 px-4 rounded-xl bg-zinc-800 hover:bg-zinc-700 text-zinc-200 font-medium text-xs"
            >
              {es ? 'Cancelar y volver' : 'Cancel & go back'}
            </button>
          </div>
        )}

        {error && <p className="text-xs text-rose-400">{error}</p>}
      </div>
    </div>
  );
};
