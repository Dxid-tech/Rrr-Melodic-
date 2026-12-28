import React from 'react';
import {
  CheckSquare,
  Layers,
  ListPlus,
  Loader2,
  Play,
  Plus,
  Shuffle,
  Sparkles,
  Square,
  Trash2,
} from 'lucide-react';

export type ProfileIndexMode = 'auto' | 'manual';

interface ProfileIndexationBarProps {
  active: boolean;
  mode: ProfileIndexMode;
  selectedCount: number;
  totalCount: number;
  indexingBusy?: boolean;
  accentColor: string;
  es: boolean;
  onToggleActive: () => void;
  onModeChange: (mode: ProfileIndexMode) => void;
  onSelectAll: () => void;
  onSelectNone: () => void;
  onPlaySelected: () => void;
  onShuffleSelected?: () => void;
  onAddToQueueSelected?: () => void;
  onSavePlaylistSelected?: () => void;
  onDeleteSelected?: () => void;
  className?: string;
}

export const ProfileIndexationBar: React.FC<ProfileIndexationBarProps> = ({
  active,
  mode,
  selectedCount,
  totalCount,
  indexingBusy = false,
  accentColor,
  es,
  onToggleActive,
  onModeChange,
  onSelectAll,
  onSelectNone,
  onPlaySelected,
  onShuffleSelected,
  onAddToQueueSelected,
  onSavePlaylistSelected,
  onDeleteSelected,
  className = '',
}) => {
  const allMarked = totalCount > 0 && selectedCount >= totalCount;
  const noneMarked = selectedCount === 0;

  return (
    <div
      className={`rounded-2xl border transition-colors ${
        active
          ? 'bg-zinc-900/90 border-white/18 shadow-lg'
          : 'bg-white/[0.04] border-white/[0.08] hover:border-white/15'
      } px-3 py-2.5 space-y-2.5 ${className}`}
    >
      {/* Top Bar: Activate / Deactivate Indexation + Summary Counter */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <button
          type="button"
          onClick={onToggleActive}
          className={`min-h-[34px] px-3 rounded-xl text-xs font-bold inline-flex items-center gap-2 transition-all active:scale-[0.98] border ${
            active
              ? 'text-zinc-950 border-transparent shadow-sm'
              : 'bg-white/[0.08] hover:bg-white/[0.14] text-white border-white/10'
          }`}
          style={active ? { backgroundColor: accentColor } : undefined}
        >
          {indexingBusy ? (
            <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
          ) : (
            <Layers className="w-3.5 h-3.5 shrink-0" />
          )}
          <span>
            {active
              ? es
                ? 'Modo indexación activo'
                : 'Indexation mode active'
              : es
              ? 'Activar modo indexación'
              : 'Enable indexation mode'}
          </span>
        </button>

        <div className="flex items-center gap-2 text-[11px] font-mono-tabular">
          {active ? (
            <span className="px-2.5 py-1 rounded-lg bg-white/[0.07] border border-white/10 text-zinc-200 font-semibold">
              {selectedCount} / {totalCount} {es ? 'marcadas' : 'marked'}
            </span>
          ) : (
            <span className="text-zinc-400">
              {totalCount} {es ? 'disponibles' : 'available'}
            </span>
          )}
        </div>
      </div>

      {/* Expanded Controls: Auto / Manual + All / None + Play / Shuffle / Queue / Save */}
      {active && (
        <div className="space-y-2 pt-1.5 border-t border-white/[0.08]">
          <div className="flex flex-wrap items-center justify-between gap-2">
            {/* Automatic vs Manual Switch */}
            <div className="inline-flex items-center p-0.5 rounded-xl bg-black/50 border border-white/10">
              <button
                type="button"
                onClick={() => onModeChange('auto')}
                className={`min-h-[30px] px-2.5 rounded-lg text-[11px] font-semibold inline-flex items-center gap-1 transition-colors ${
                  mode === 'auto' ? 'text-zinc-950 shadow-sm' : 'text-zinc-300 hover:text-white'
                }`}
                style={mode === 'auto' ? { backgroundColor: accentColor } : undefined}
              >
                <Sparkles className="w-3 h-3" />
                <span>{es ? 'Automático' : 'Automatic'}</span>
              </button>
              <button
                type="button"
                onClick={() => onModeChange('manual')}
                className={`min-h-[30px] px-2.5 rounded-lg text-[11px] font-semibold inline-flex items-center gap-1 transition-colors ${
                  mode === 'manual' ? 'text-zinc-950 shadow-sm' : 'text-zinc-300 hover:text-white'
                }`}
                style={mode === 'manual' ? { backgroundColor: accentColor } : undefined}
              >
                <CheckSquare className="w-3 h-3" />
                <span>{es ? 'Manual' : 'Manual'}</span>
              </button>
            </div>

            {/* Bulk Mark: All / None */}
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={onSelectAll}
                disabled={totalCount === 0 || allMarked}
                className="min-h-[30px] px-2.5 rounded-xl bg-white/[0.08] hover:bg-white/[0.15] border border-white/10 text-[11px] font-semibold text-white inline-flex items-center gap-1 disabled:opacity-40 transition-colors"
              >
                <CheckSquare className="w-3 h-3" style={{ color: accentColor }} />
                <span>{es ? 'Todas' : 'All'}</span>
              </button>
              <button
                type="button"
                onClick={onSelectNone}
                disabled={noneMarked}
                className="min-h-[30px] px-2.5 rounded-xl bg-white/[0.08] hover:bg-white/[0.15] border border-white/10 text-[11px] font-semibold text-zinc-200 inline-flex items-center gap-1 disabled:opacity-40 transition-colors"
              >
                <Square className="w-3 h-3 text-zinc-400" />
                <span>{es ? 'Ninguna' : 'None'}</span>
              </button>
            </div>
          </div>

          <p className="text-[11px] text-zinc-400">
            {mode === 'auto'
              ? es
                ? 'Indexación automática activa: carga y marca todo el perfil para reproducirlo o ajustarlo manualmente.'
                : 'Automatic indexation active: loads and marks the full profile for playback or manual tweaking.'
              : es
              ? 'Marcación manual: toca cada canción para elegirla o usa Todas / Ninguna.'
              : 'Manual selection: tap each track to pick it or use All / None.'}
          </p>

          {/* Action Bar for Marked Tracks */}
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              disabled={noneMarked}
              onClick={onPlaySelected}
              className="min-h-[34px] px-3.5 rounded-xl text-xs font-bold text-zinc-950 inline-flex items-center gap-1.5 disabled:opacity-40 transition-transform active:scale-95 shadow-sm"
              style={{ backgroundColor: accentColor }}
            >
              <Play className="w-3.5 h-3.5 fill-current" />
              <span>
                {es ? `Reproducir (${selectedCount})` : `Play (${selectedCount})`}
              </span>
            </button>

            {onShuffleSelected && (
              <button
                type="button"
                disabled={noneMarked}
                onClick={onShuffleSelected}
                className="min-h-[34px] px-3 rounded-xl bg-white/[0.08] hover:bg-white/[0.15] border border-white/10 text-xs font-semibold text-white inline-flex items-center gap-1.5 disabled:opacity-40 transition-colors"
              >
                <Shuffle className="w-3.5 h-3.5" />
                <span>{es ? 'Aleatorio' : 'Shuffle'}</span>
              </button>
            )}

            {onAddToQueueSelected && (
              <button
                type="button"
                disabled={noneMarked}
                onClick={onAddToQueueSelected}
                className="min-h-[34px] px-3 rounded-xl bg-white/[0.08] hover:bg-white/[0.15] border border-white/10 text-xs font-semibold text-white inline-flex items-center gap-1.5 disabled:opacity-40 transition-colors"
              >
                <ListPlus className="w-3.5 h-3.5" />
                <span>{es ? 'A la cola' : 'Queue'}</span>
              </button>
            )}

            {onSavePlaylistSelected && (
              <button
                type="button"
                disabled={noneMarked}
                onClick={onSavePlaylistSelected}
                className="min-h-[34px] px-3 rounded-xl bg-white/[0.08] hover:bg-white/[0.15] border border-white/10 text-xs font-semibold text-white inline-flex items-center gap-1.5 disabled:opacity-40 transition-colors"
              >
                <Plus className="w-3.5 h-3.5" style={{ color: accentColor }} />
                <span>{es ? 'Guardar' : 'Save'}</span>
              </button>
            )}

            {onDeleteSelected && selectedCount > 0 && (
              <button
                type="button"
                onClick={onDeleteSelected}
                className="min-h-[34px] px-3 rounded-xl bg-rose-500/20 hover:bg-rose-500/30 border border-rose-500/40 text-xs font-semibold text-rose-300 inline-flex items-center gap-1.5 transition-colors"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>{es ? `Eliminar (${selectedCount})` : `Delete (${selectedCount})`}</span>
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
