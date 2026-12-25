import { AnimatePresence, motion } from 'framer-motion';
import { Braces, FileText, Globe, Loader2, ShieldCheck, X } from 'lucide-react';
import { useEffect } from 'react';
import type { RedactionFinding } from '../../../shared/types';
import { useApi } from '../hooks/useApi';
import { enc } from '../lib/api';
import { lang, tr } from '../lib/i18n';

export function ExportDialog({ sessionId, onClose }: { sessionId: string | null; onClose: () => void }) {
  const { data, loading, error } = useApi<RedactionFinding[]>(sessionId ? `/export/${enc(sessionId)}/preview` : null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const formats = [
    { id: 'html', label: tr('Rapport HTML', 'HTML report'), hint: tr('Autonome, fonctionne hors ligne', 'Self-contained, works offline'), icon: Globe },
    { id: 'md', label: tr('Résumé Markdown', 'Markdown summary'), hint: tr('Idéal pour une PR ou un wiki', 'Ideal for a PR or a wiki'), icon: FileText },
    { id: 'json', label: tr('Session JSON', 'JSON session'), hint: tr('Données normalisées complètes', 'Full normalized data'), icon: Braces },
  ];

  return (
    <AnimatePresence>
      {sessionId && (
        <motion.div className="fixed inset-0 z-[60] flex items-start justify-center overflow-y-auto bg-black/70 p-4 pt-[10vh] backdrop-blur-sm" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
          <motion.div role="dialog" aria-modal="true" aria-labelledby="export-title" className="card w-full max-w-lg p-0" initial={{ y: 12, opacity: 0 }} animate={{ y: 0, opacity: 1 }} exit={{ y: 12, opacity: 0 }}>
            <header className="flex items-center justify-between border-b border-line px-5 py-4">
              <h2 id="export-title" className="text-base font-semibold">
                {tr('Exporter la session', 'Export session')}
              </h2>
              <button className="btn-ghost" onClick={onClose} aria-label={tr('Fermer', 'Close')}>
                <X className="size-4" />
              </button>
            </header>
            <div className="space-y-5 p-5">
              <section className="rounded-xl border border-line bg-bg-2 p-4">
                <h3 className="flex items-center gap-2 text-sm font-medium">
                  <ShieldCheck className="size-4 text-orange" aria-hidden /> {tr('Vérification des informations sensibles', 'Sensitive information check')}
                </h3>
                {loading && (
                  <p className="mt-2 flex items-center gap-2 text-xs text-muted">
                    <Loader2 className="size-3 animate-spin" /> {tr('Analyse en cours…', 'Checking…')}
                  </p>
                )}
                {error && <p className="mt-2 text-xs text-red">{error}</p>}
                {data && data.length === 0 && <p className="mt-2 text-xs text-muted">{tr('Aucune information sensible détectée. L’export sera tout de même filtré.', 'No sensitive information detected. The export is filtered anyway.')}</p>}
                {data && data.length > 0 && (
                  <>
                    <p className="mt-2 text-xs text-muted">{tr('Ces éléments seront remplacés par', 'These items will be replaced with')} <code>{tr('[MASQUÉ]', '[REDACTED]')}</code> {tr('dans tous les formats exportés :', 'in every export format:')}</p>
                    <ul className="mt-2 max-h-48 space-y-1 overflow-y-auto" data-testid="redaction-list">
                      {data.map((f, i) => (
                        <li key={i} className="flex items-center justify-between gap-3 rounded-md bg-card px-2.5 py-1.5 text-xs">
                          <span>{f.label}</span>
                          <code className="truncate font-mono text-muted">{f.preview}</code>
                          <span className="shrink-0 text-muted">×{f.occurrences}</span>
                        </li>
                      ))}
                    </ul>
                  </>
                )}
              </section>
              <div className="grid gap-2">
                {formats.map((f) => (
                  <a key={f.id} className="flex items-center gap-3 rounded-xl border border-line bg-bg-2 px-4 py-3 transition-colors hover:border-orange/50" href={`/api/export/${enc(sessionId)}/${f.id}?lang=${lang}`} download>
                    <f.icon className="size-5 text-orange" aria-hidden />
                    <span className="flex-1">
                      <span className="block text-sm">{f.label}</span>
                      <span className="block text-xs text-muted">{f.hint}</span>
                    </span>
                  </a>
                ))}
              </div>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
