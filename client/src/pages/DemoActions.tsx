import { FlaskConical, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { useDataVersion } from '../hooks/useApi';
import { apiSend } from '../lib/api';
import { lang, tr } from '../lib/i18n';

export function DemoActions({ hasDemo }: { hasDemo: boolean }) {
  const { bump } = useDataVersion();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const run = async (method: 'POST' | 'DELETE') => {
    setBusy(true);
    setError(null);
    try {
      await apiSend(method, method === 'POST' ? `/demo?lang=${lang}` : '/demo');
      bump();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex items-center gap-2">
      {hasDemo ? (
        <button className="btn" disabled={busy} onClick={() => void run('DELETE')}>
          <Trash2 className="size-4" aria-hidden /> {tr('Supprimer la démo', 'Remove demo')}
        </button>
      ) : (
        <button className="btn" disabled={busy} onClick={() => void run('POST')}>
          <FlaskConical className="size-4" aria-hidden /> {tr('Charger la démo', 'Load demo')}
        </button>
      )}
      {error && <span className="text-xs text-red">{error}</span>}
    </div>
  );
}
