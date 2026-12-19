import { FlaskConical, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { useDataVersion } from '../hooks/useApi';
import { apiSend } from '../lib/api';

export function DemoActions({ hasDemo }: { hasDemo: boolean }) {
  const { bump } = useDataVersion();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const run = async (method: 'POST' | 'DELETE') => {
    setBusy(true);
    setError(null);
    try {
      await apiSend(method, '/demo');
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
          <Trash2 className="size-4" aria-hidden /> Supprimer la démo
        </button>
      ) : (
        <button className="btn" disabled={busy} onClick={() => void run('POST')}>
          <FlaskConical className="size-4" aria-hidden /> Charger la démo
        </button>
      )}
      {error && <span className="text-xs text-red">{error}</span>}
    </div>
  );
}
