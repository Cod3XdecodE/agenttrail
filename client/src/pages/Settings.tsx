import { Database, FlaskConical, FolderOpen, Lock, Save, Trash2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import type { AppSettings, HealthInfo, ImportRecord, OverviewStats } from '../../../shared/types';
import { Card, ErrorState, Loader, PageHeader } from '../components/ui';
import { useApi, useDataVersion } from '../hooks/useApi';
import { apiSend } from '../lib/api';
import { fmtDate } from '../lib/format';
import { DemoActions } from './DemoActions';

const STATUS_LABEL: Record<ImportRecord['status'], string> = {
  success: 'Réussi',
  partial: 'Partiel',
  failed: 'Échec',
  duplicate: 'Doublon',
};

export function SettingsPage() {
  const settings = useApi<AppSettings>('/settings');
  const health = useApi<HealthInfo>('/health');
  const imports = useApi<ImportRecord[]>('/imports');
  const overview = useApi<OverviewStats>('/stats/overview');
  const { bump } = useDataVersion();
  const [form, setForm] = useState<AppSettings | null>(null);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => {
    if (settings.data) setForm(settings.data);
  }, [settings.data]);

  if (settings.error) return <ErrorState message={settings.error} onRetry={settings.reload} />;
  if (!form) return <Loader />;
  const codexDefault = health.data?.localSources?.find((src) => src.agent === 'codex')?.directory ?? '~/.codex/sessions';

  const save = async () => {
    setMessage(null);
    try {
      await apiSend('PUT', '/settings', { claudeProjectsDir: form.claudeProjectsDir.trim(), codexSessionsDir: form.codexSessionsDir.trim(), aiderProjectsDir: form.aiderProjectsDir.trim(), maxImportMb: Number(form.maxImportMb), watchEnabled: form.watchEnabled });
      setMessage({ ok: true, text: 'Paramètres enregistrés.' });
      bump();
    } catch (e) {
      setMessage({ ok: false, text: (e as Error).message });
    }
  };

  const wipe = async () => {
    if (!window.confirm('Supprimer toutes les sessions et tout l’historique d’import de la base locale ?\nVos fichiers JSONL d’origine ne sont pas modifiés.')) return;
    await apiSend('DELETE', '/data');
    bump();
    setMessage({ ok: true, text: 'Toutes les données ont été supprimées.' });
  };

  return (
    <>
      <PageHeader title="Paramètres" description="Configuration locale d’AgentTrail." />
      <div className="grid gap-4 xl:grid-cols-2">
        <Card title={<span className="flex items-center gap-2"><FolderOpen className="size-4 text-orange" /> Sources de données</span>}>
          <form
            className="space-y-4"
            onSubmit={(e) => {
              e.preventDefault();
              void save();
            }}
          >
            <label className="block">
              <span className="text-sm">Dossier des sessions Claude Code</span>
              <input className="input mt-1.5 font-mono" placeholder={health.data?.localSourcePath ?? '~/.claude/projects'} value={form.claudeProjectsDir} onChange={(e) => setForm({ ...form, claudeProjectsDir: e.target.value })} />
              <span className="mt-1 block text-xs text-muted">
                Laisser vide pour utiliser l’emplacement par défaut ({health.data?.localSourcePath ?? '~/.claude/projects'}). Seuls les fichiers .jsonl de ce dossier peuvent être importés depuis l’onglet « Sessions locales ».
              </span>
            </label>
            <label className="block">
              <span className="text-sm">Dossier des sessions Codex CLI</span>
              <input className="input mt-1.5 font-mono" placeholder={codexDefault} value={form.codexSessionsDir} onChange={(e) => setForm({ ...form, codexSessionsDir: e.target.value })} />
              <span className="mt-1 block text-xs text-muted">
                Laisser vide pour utiliser l’emplacement par défaut ({codexDefault}). Le dossier voisin « archived_sessions » est aussi parcouru. Les sessions compressées (.jsonl.zst) sont décompressées à l’import.
              </span>
            </label>
            <label className="block">
              <span className="text-sm">Dossier des projets Aider</span>
              <input className="input mt-1.5 font-mono" placeholder="ex. ~/Projets" value={form.aiderProjectsDir} onChange={(e) => setForm({ ...form, aiderProjectsDir: e.target.value })} />
              <span className="mt-1 block text-xs text-muted">
                Aider écrit son historique (.aider.chat.history.md) à la racine de chaque projet. AgentTrail le cherche sous ce dossier, sur 5 niveaux au plus, sans entrer dans les dossiers cachés ni node_modules. Laisser vide pour ne pas chercher.
              </span>
            </label>
            <label className="block">
              <span className="text-sm">Taille maximale d’un fichier importé (Mo)</span>
              <input type="number" min={1} max={500} className="input mt-1.5 w-32" value={form.maxImportMb} onChange={(e) => setForm({ ...form, maxImportMb: Number(e.target.value) })} />
            </label>
            <label className="flex items-start gap-2.5">
              <input type="checkbox" className="mt-0.5 size-4 accent-[#FF7138]" checked={form.watchEnabled} onChange={(e) => setForm({ ...form, watchEnabled: e.target.checked })} />
              <span>
                <span className="text-sm">Surveiller les dossiers et importer automatiquement</span>
                <span className="mt-1 block text-xs text-muted">
                  Toutes les {health.data?.watch?.intervalSeconds ?? 10} s, les sessions nouvelles ou modifiées dans ces dossiers sont importées (sous-agents compris), y compris pendant qu’un agent travaille. Les sessions déjà présentes à l’activation s’importent depuis l’onglet « Sessions locales ».
                  {health.data?.watch?.enabled && health.data.watch.lastCheckAt && ` Dernière vérification : ${fmtDate(health.data.watch.lastCheckAt)}.`}
                  {health.data?.watch?.lastError && <span className="block text-red">Dernière erreur : {health.data.watch.lastError}</span>}
                </span>
              </span>
            </label>
            <div className="flex items-center gap-3">
              <button type="submit" className="btn-primary">
                <Save className="size-4" /> Enregistrer
              </button>
              {message && (
                <span role="status" className={`text-xs ${message.ok ? 'text-muted' : 'text-red'}`}>
                  {message.text}
                </span>
              )}
            </div>
          </form>
        </Card>

        <Card title={<span className="flex items-center gap-2"><Lock className="size-4 text-orange" /> Confidentialité</span>}>
          <ul className="space-y-2.5 text-sm">
            {[
              'Traitement 100 % local : le serveur écoute uniquement sur 127.0.0.1.',
              'Aucune télémétrie, aucun appel réseau sortant, aucune API payante.',
              'Les commandes importées ne sont jamais exécutées.',
              'Les clés API, tokens, mots de passe, identifiants cloud et clés privées sont masqués dans chaque export, avec une vérification préalable.',
              'Le contenu importé est affiché comme du texte : aucune injection HTML possible.',
            ].map((t) => (
              <li key={t} className="flex gap-2 text-muted">
                <span className="mt-2 size-1 shrink-0 rounded-full bg-orange" />
                {t}
              </li>
            ))}
          </ul>
        </Card>

        <Card title={<span className="flex items-center gap-2"><Database className="size-4 text-orange" /> Données</span>}>
          <div className="space-y-4 text-sm">
            <p className="text-muted">
              {health.data?.sessions ?? 0} session(s) dans la base SQLite locale. Version {health.data?.version}.
            </p>
            <div className="flex flex-wrap items-center gap-3">
              <span className="flex items-center gap-2 text-muted">
                <FlaskConical className="size-4" /> Démonstration (données fictives) :
              </span>
              <DemoActions hasDemo={overview.data?.hasDemo ?? false} />
            </div>
            <button className="btn border-red/40 text-red hover:bg-red/10" onClick={() => void wipe()}>
              <Trash2 className="size-4" /> Supprimer toutes les données
            </button>
          </div>
        </Card>

        <Card title="Historique des importations">
          {imports.data && imports.data.length === 0 && <p className="text-sm text-muted">Aucune importation.</p>}
          <ul className="max-h-80 divide-y divide-line-soft overflow-y-auto">
            {imports.data?.map((i) => (
              <li key={i.id} className="flex items-center gap-3 py-2 text-xs">
                <span className={`w-16 shrink-0 ${i.status === 'failed' ? 'text-red' : i.status === 'duplicate' ? 'text-muted' : 'text-orange'}`}>{STATUS_LABEL[i.status]}</span>
                <span className="min-w-0 flex-1 truncate font-mono" title={i.error ?? i.fileName}>
                  {i.fileName}
                </span>
                <span className="shrink-0 text-muted">{i.status === 'failed' ? i.error : `${i.eventsCount} évén.`}</span>
                <span className="shrink-0 text-muted">{fmtDate(i.createdAt)}</span>
              </li>
            ))}
          </ul>
        </Card>
      </div>
    </>
  );
}
