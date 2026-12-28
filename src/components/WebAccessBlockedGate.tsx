import {
  CheckCircle2,
  Download,
  Lock,
  Radio,
  ShieldCheck,
  Smartphone,
} from 'lucide-react';
import { MelodicBrandMark } from './MelodicBrandMark';

export function WebAccessBlockedGate() {
  return (
    <div className="relative flex min-h-screen w-full flex-col items-center justify-center bg-[#070708] px-4 py-10 text-zinc-100 selection:bg-amber-500/30 selection:text-white">
      <div
        className="pointer-events-none absolute inset-0 overflow-hidden"
        aria-hidden="true"
      >
        <div className="absolute -top-32 left-1/2 h-[420px] w-[520px] -translate-x-1/2 rounded-full bg-amber-500/10 blur-[130px]" />
        <div className="absolute bottom-0 right-1/4 h-[350px] w-[350px] rounded-full bg-red-500/5 blur-[120px]" />
      </div>

      <div className="relative z-10 w-full max-w-md space-y-5">
        <div className="flex flex-col items-center text-center">
          <div className="relative mb-3 flex items-center justify-center">
            <span className="melodic-vinyl-badge w-20 h-20">
              <span className="melodic-vinyl-ring" aria-hidden="true" />
              <span className="melodic-vinyl-inner flex items-center justify-center">
                <MelodicBrandMark className="w-full h-full rounded-full" />
              </span>
            </span>
            <div className="absolute -bottom-1 -right-1 flex h-6 w-6 items-center justify-center rounded-full bg-red-500 text-white">
              <Lock className="h-3.5 w-3.5" />
            </div>
          </div>

          <div className="inline-flex items-center gap-1.5 rounded-full border border-red-500/30 bg-red-950/40 px-3 py-1 text-xs font-semibold uppercase tracking-wider text-red-300">
            <Lock className="h-3.5 w-3.5" />
            Acceso web deshabilitado
          </div>

          <h1 className="mt-3 font-display text-2xl font-bold tracking-tight text-zinc-100 sm:text-3xl">
            Melodic solo para Android
          </h1>
          <p className="mt-2 text-xs leading-relaxed text-zinc-400 sm:text-sm">
            El acceso desde navegadores web está bloqueado. Utiliza la aplicación
            Android compilada para acceder al reproductor y a la música remota de
            YouTube Music.
          </p>
        </div>

        <div className="rounded-2xl border border-zinc-800/80 bg-zinc-900/75 p-4 shadow-xl backdrop-blur-md sm:p-5">
          <h2 className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-zinc-400">
            <ShieldCheck className="h-4 w-4 text-emerald-400" />
            Estado del proyecto
          </h2>

          <div className="mt-3.5 divide-y divide-zinc-800/60 text-xs">
            <div className="flex items-center justify-between py-2">
              <span className="text-zinc-400">Acceso web</span>
              <span className="inline-flex items-center gap-1 font-medium text-red-400">
                <Lock className="h-3.5 w-3.5" />
                Bloqueado
              </span>
            </div>

            <div className="flex items-center justify-between py-2">
              <span className="text-zinc-400">Protección APK</span>
              <span className="inline-flex items-center gap-1 font-medium text-emerald-400">
                <CheckCircle2 className="h-3.5 w-3.5" />
                R8 + Firma SHA-256 + Anti-tamper
              </span>
            </div>

            <div className="flex items-center justify-between py-2">
              <span className="text-zinc-400">Música remota (YouTube Music)</span>
              <span className="inline-flex items-center gap-1 font-medium text-emerald-400">
                <Radio className="h-3.5 w-3.5" />
                Activa para APK Android
              </span>
            </div>

            <div className="flex items-center justify-between py-2">
              <span className="text-zinc-400">Paquete Android</span>
              <span className="font-mono text-zinc-200">app.melodic.player</span>
            </div>

            <div className="flex items-center justify-between pt-2">
              <span className="text-zinc-400">Versión</span>
              <span className="font-mono text-zinc-200">v2.1.2 (Build 14)</span>
            </div>
          </div>
        </div>

        <div className="space-y-2.5">
          <a
            href="https://github.com/Dxid-tech/Rrr-Melodic-/actions"
            target="_blank"
            rel="noopener noreferrer"
            className="flex w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-amber-500 to-amber-600 px-4 py-3 text-sm font-bold text-zinc-950 shadow-lg shadow-amber-500/20 transition-all hover:brightness-110 active:scale-[0.98]"
          >
            <Download className="h-4 w-4" />
            Descargar APK Android
          </a>

          <div className="flex items-center justify-center gap-1.5 text-[11px] text-zinc-500">
            <Smartphone className="h-3.5 w-3.5" />
            Requiere dispositivo Android 7.0+ (API 24–35)
          </div>
        </div>
      </div>
    </div>
  );
}
