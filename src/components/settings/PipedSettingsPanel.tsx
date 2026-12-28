import { useState } from 'react';
import { CheckCircle2, Globe, Plus, Trash2, Zap } from 'lucide-react';

interface PipedSettingsPanelProps {
  es: boolean;
  accentColor: string;
  onToast: (msg: string) => void;
}

const DEFAULT_PIPED_INSTANCES = [
  'https://pipedapi.kavin.rocks',
  'https://pipedapi.in.projectsegfau.lt',
  'https://pipedapi.privacy.com.de',
  'https://pipedapi.garudalinux.org',
];

export function PipedSettingsPanel({
  es,
  accentColor,
  onToast,
}: PipedSettingsPanelProps) {
  const [instances, setInstances] = useState<string[]>(() => {
    try {
      const saved = localStorage.getItem('melodic_piped_instances');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.length > 0) return parsed;
      }
    } catch {
      // Ignore
    }
    return DEFAULT_PIPED_INSTANCES;
  });

  const [newUrl, setNewUrl] = useState('');
  const [testingUrl, setTestingUrl] = useState<string | null>(null);
  const [testResults, setTestResults] = useState<Record<string, boolean>>({});

  const saveInstances = (list: string[]) => {
    setInstances(list);
    try {
      localStorage.setItem('melodic_piped_instances', JSON.stringify(list));
    } catch {
      // Ignore
    }
  };

  const handleAddInstance = () => {
    const trimmed = newUrl.trim().replace(/\/+$/, '');
    if (!trimmed || !/^https?:\/\//i.test(trimmed)) {
      onToast(es ? 'URL de instancia Piped inválida' : 'Invalid Piped instance URL');
      return;
    }
    if (instances.includes(trimmed)) {
      onToast(es ? 'La instancia ya está en la lista' : 'Instance already in list');
      return;
    }
    const next = [...instances, trimmed];
    saveInstances(next);
    setNewUrl('');
    onToast(es ? 'Instancia Piped añadida' : 'Piped instance added');
  };

  const handleRemoveInstance = (url: string) => {
    if (instances.length <= 1) {
      onToast(es ? 'Debe haber al menos una instancia' : 'Must keep at least one instance');
      return;
    }
    const next = instances.filter((i) => i !== url);
    saveInstances(next);
    onToast(es ? 'Instancia eliminada' : 'Instance removed');
  };

  const handleTestInstance = async (url: string) => {
    setTestingUrl(url);
    try {
      const resp = await fetch(`${url}/trending?region=US`, { method: 'GET' });
      const ok = resp.ok;
      setTestResults((prev) => ({ ...prev, [url]: ok }));
      onToast(ok ? (es ? 'Instancia Piped online' : 'Piped instance online') : (es ? 'Error al conectar con la instancia' : 'Failed to reach instance'));
    } catch {
      setTestResults((prev) => ({ ...prev, [url]: false }));
      onToast(es ? 'Instancia offline o inaccesible' : 'Instance offline or unreachable');
    } finally {
      setTestingUrl(null);
    }
  };

  return (
    <div className="space-y-4">
      <div className="rounded-2xl bg-zinc-900/70 border border-white/10 p-4 space-y-3">
        <div className="flex items-center gap-2.5">
          <Globe className="w-5 h-5" style={{ color: accentColor }} />
          <div>
            <h3 className="text-sm font-semibold text-white">
              {es ? 'Instancias Piped (Respaldo)' : 'Piped Instances (Backup)'}
            </h3>
            <p className="text-xs text-zinc-400">
              {es
                ? 'Servidores Piped utilizados para búsqueda y streaming de respaldo con alta privacidad.'
                : 'Piped backend instances used for high-privacy backup search and audio streaming.'}
            </p>
          </div>
        </div>

        <div className="space-y-2 pt-2">
          {instances.map((url) => {
            const isOnline = testResults[url];
            const testing = testingUrl === url;
            return (
              <div
                key={url}
                className="flex items-center justify-between gap-2 p-2.5 rounded-xl bg-zinc-950/80 border border-white/10 text-xs"
              >
                <div className="flex items-center gap-2 min-w-0">
                  <CheckCircle2
                    className={`w-4 h-4 shrink-0 ${
                      isOnline === true
                        ? 'text-emerald-400'
                        : isOnline === false
                        ? 'text-rose-400'
                        : 'text-zinc-500'
                    }`}
                  />
                  <span className="font-mono text-zinc-200 truncate">{url}</span>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => void handleTestInstance(url)}
                    disabled={testing}
                    className="px-2.5 py-1 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-white font-medium text-[11px] disabled:opacity-50"
                  >
                    {testing ? (es ? 'Probando...' : 'Testing...') : (es ? 'Probar' : 'Test')}
                  </button>
                  <button
                    type="button"
                    onClick={() => handleRemoveInstance(url)}
                    aria-label={es ? 'Eliminar instancia' : 'Remove instance'}
                    className="p-1.5 rounded-lg bg-rose-500/10 hover:bg-rose-500/20 text-rose-400"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>

        <div className="space-y-2 pt-2">
          <label className="block text-[11px] font-semibold text-zinc-300 uppercase tracking-wider">
            {es ? 'Añadir instancia personalizada' : 'Add custom instance'}
          </label>
          <div className="flex items-center gap-2">
            <input
              type="url"
              value={newUrl}
              onChange={(e) => setNewUrl(e.target.value)}
              placeholder="https://pipedapi.example.com"
              className="flex-1 h-10 px-3 rounded-xl bg-zinc-950 border border-white/10 text-xs text-white placeholder:text-zinc-500 font-mono"
            />
            <button
              type="button"
              onClick={handleAddInstance}
              disabled={!newUrl.trim()}
              className="h-10 px-4 rounded-xl font-semibold text-xs text-zinc-950 disabled:opacity-50 flex items-center gap-1 shrink-0"
              style={{ backgroundColor: accentColor }}
            >
              <Plus className="w-4 h-4" />
              <span>{es ? 'Añadir' : 'Add'}</span>
            </button>
          </div>
        </div>
      </div>

      <div className="rounded-2xl bg-zinc-900/70 border border-white/10 p-4 flex items-start gap-3">
        <Zap className="w-5 h-5 shrink-0 mt-0.5" style={{ color: accentColor }} />
        <div className="text-xs text-zinc-300 leading-relaxed space-y-1">
          <p className="font-semibold text-white">
            {es ? 'Respaldo automático inteligente' : 'Smart automatic backup'}
          </p>
          <p className="text-zinc-400">
            {es
              ? 'Cuando una pista principal no esté disponible, Melodic rotará automáticamente entre estas instancias Piped para asegurar la reproducción continua sin interrupciones.'
              : 'When a primary track is unavailable, Melodic automatically rotates through these Piped instances to ensure uninterrupted playback.'}
          </p>
        </div>
      </div>
    </div>
  );
}
