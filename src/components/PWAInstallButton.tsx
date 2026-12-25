import React, { useState } from 'react';
import { Download, X, Copy, Check, MoreVertical } from 'lucide-react';
import { usePWAInstall } from '../lib/usePWAInstall';

interface PWAInstallButtonProps {
  es?: boolean;
  accentColor?: string;
}

export const PWAInstallBanner: React.FC<PWAInstallButtonProps> = ({
  es = true,
  accentColor = '#f59e0b',
}) => {
  const { isInstallable, isInstalled, isIOS, isAndroid, isInAppBrowser, install } = usePWAInstall();
  const [dismissed, setDismissed] = useState(false);
  const [showGuide, setShowGuide] = useState(false);
  const [copied, setCopied] = useState(false);

  // If already running as an installed PWA or dismissed by user, hide banner
  if (isInstalled || dismissed) return null;

  const handleCopyLink = async () => {
    try {
      await navigator.clipboard.writeText(window.location.href);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // ignore
    }
  };

  const handleAction = () => {
    if (isInstallable) {
      void install();
    } else {
      setShowGuide(true);
    }
  };

  return (
    <>
      <div className="fixed top-3 inset-x-3 sm:inset-x-auto sm:right-4 z-[180] max-w-sm rounded-2xl bg-zinc-950/95 border border-amber-500/30 p-3.5 shadow-2xl backdrop-blur-xl flex items-center justify-between gap-3 animate-in fade-in slide-in-from-top-2">
        <div className="flex items-center gap-3 min-w-0">
          <img
            src="/pwa-192x192.png"
            alt="Melodic"
            className="w-10 h-10 rounded-xl shrink-0 border border-white/10 shadow-sm"
          />
          <div className="min-w-0">
            <p className="text-xs font-bold text-white truncate">
              {es ? 'Instalar Melodic' : 'Install Melodic'}
            </p>
            <p className="text-[11px] text-zinc-400 truncate">
              {isInAppBrowser
                ? (es ? 'Abrir en Chrome para instalar' : 'Open in Chrome to install')
                : (es ? 'App para pantalla de inicio' : 'Home screen standalone app')}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={handleAction}
            className="px-3 py-1.5 rounded-xl text-xs font-bold text-black flex items-center gap-1.5 transition active:scale-95 shadow-md"
            style={{ backgroundColor: accentColor }}
          >
            <Download className="w-3.5 h-3.5" />
            <span>{isInstallable ? (es ? 'Instalar' : 'Install') : (es ? 'Cómo instalar' : 'Install info')}</span>
          </button>
          <button
            type="button"
            onClick={() => setDismissed(true)}
            className="w-7 h-7 rounded-full text-zinc-400 hover:text-white flex items-center justify-center hover:bg-white/10 transition"
            aria-label={es ? 'Cerrar' : 'Close'}
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      {showGuide && (
        <div
          className="fixed inset-0 z-[100] flex items-center justify-center bg-black/80 backdrop-blur-sm p-4 animate-in fade-in"
          onClick={() => setShowGuide(false)}
        >
          <div
            className="w-full max-w-md rounded-3xl bg-[#141418] border border-white/15 p-6 space-y-4 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between pb-2 border-b border-white/10">
              <div className="flex items-center gap-2.5">
                <img src="/pwa-192x192.png" alt="Melodic" className="w-8 h-8 rounded-lg" />
                <h3 className="text-base font-bold text-white">
                  {es ? 'Cómo instalar Melodic' : 'How to install Melodic'}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setShowGuide(false)}
                className="w-7 h-7 rounded-full text-zinc-400 hover:text-white flex items-center justify-center hover:bg-white/10"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {isIOS ? (
              <div className="text-xs text-zinc-300 space-y-2.5 leading-relaxed">
                <p className="font-semibold text-white">
                  {es ? 'En Safari (iPhone / iPad):' : 'In Safari (iPhone / iPad):'}
                </p>
                <ol className="list-decimal list-inside space-y-1.5 text-zinc-300">
                  <li>
                    {es
                      ? 'Pulsa el botón Compartir (icono de cuadrado con flecha hacia arriba) en la barra inferior de Safari.'
                      : 'Tap the Share button in Safari.'}
                  </li>
                  <li>
                    {es
                      ? 'Desliza y selecciona «Añadir a la pantalla de inicio».'
                      : 'Scroll down and tap «Add to Home Screen».'}
                  </li>
                  <li>
                    {es ? 'Toca «Añadir» arriba a la derecha.' : 'Tap «Add» in top right.'}
                  </li>
                </ol>
              </div>
            ) : (
              <div className="text-xs text-zinc-300 space-y-3 leading-relaxed">
                {isInAppBrowser && (
                  <div className="p-3 rounded-2xl bg-amber-500/15 border border-amber-500/30 text-amber-300 text-xs flex items-start gap-2">
                    <MoreVertical className="w-4 h-4 shrink-0 mt-0.5" />
                    <span>
                      {es
                        ? 'Estás navegando dentro de otra app (Gmail, WhatsApp, etc.). Toca los 3 puntos (⋮) arriba a la derecha y selecciona «Abrir en Chrome».'
                        : 'You are viewing inside an in-app browser. Tap the 3 dots (⋮) and select «Open in Chrome».'}
                    </span>
                  </div>
                )}

                <div className="p-3.5 rounded-2xl bg-white/5 border border-white/10 space-y-2">
                  <p className="font-semibold text-white flex items-center gap-1.5">
                    <span className="w-5 h-5 rounded-full bg-white/15 flex items-center justify-center text-[11px]">1</span>
                    {es ? 'En Google Chrome para Android:' : 'In Google Chrome for Android:'}
                  </p>
                  <p className="text-zinc-300 pl-6">
                    {es
                      ? 'Toca los tres puntos verticales (⋮) en la esquina superior derecha del navegador.'
                      : 'Tap the three vertical dots (⋮) in the top-right corner of Chrome.'}
                  </p>
                </div>

                <div className="p-3.5 rounded-2xl bg-white/5 border border-white/10 space-y-2">
                  <p className="font-semibold text-white flex items-center gap-1.5">
                    <span className="w-5 h-5 rounded-full bg-white/15 flex items-center justify-center text-[11px]">2</span>
                    {es ? 'Selecciona la opción de instalación:' : 'Select installation:'}
                  </p>
                  <p className="text-zinc-300 pl-6">
                    {es
                      ? 'Pulsa en «Instalar aplicación» (o «Añadir a la pantalla principal»).'
                      : 'Tap «Install app» (or «Add to Home screen»).'}
                  </p>
                </div>

                <div className="p-3.5 rounded-2xl bg-white/5 border border-white/10 space-y-2">
                  <p className="font-semibold text-white flex items-center gap-1.5">
                    <span className="w-5 h-5 rounded-full bg-white/15 flex items-center justify-center text-[11px]">3</span>
                    {es ? '¡Listo para usar!' : 'Ready!'}
                  </p>
                  <p className="text-zinc-300 pl-6">
                    {es
                      ? 'Melodic se abrirá como app nativa a pantalla completa, sin pestañas ni barras de navegador.'
                      : 'Melodic will run as a native full-screen app with background playback support.'}
                  </p>
                </div>
              </div>
            )}

            <div className="pt-2 flex items-center gap-2">
              <button
                type="button"
                onClick={handleCopyLink}
                className="flex-1 py-2.5 px-3 rounded-xl bg-white/10 hover:bg-white/15 text-xs font-semibold text-white flex items-center justify-center gap-1.5 transition active:scale-95"
              >
                {copied ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                <span>{copied ? (es ? '¡Enlace copiado!' : 'Link copied!') : (es ? 'Copiar enlace' : 'Copy link')}</span>
              </button>
              <button
                type="button"
                onClick={() => setShowGuide(false)}
                className="py-2.5 px-5 rounded-xl text-xs font-bold text-black transition active:scale-95"
                style={{ backgroundColor: accentColor }}
              >
                {es ? 'Entendido' : 'Got it'}
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
};

