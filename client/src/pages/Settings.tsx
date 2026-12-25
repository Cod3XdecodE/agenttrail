import { Database, FlaskConical, FolderOpen, Lock, Save, Trash2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import type { AppSettings, HealthInfo, ImportRecord, OverviewStats } from '../../../shared/types';
import { Card, ErrorState, Loader, PageHeader } from '../components/ui';
import { useApi, useDataVersion } from '../hooks/useApi';
import { apiSend } from '../lib/api';
import { fmtDate } from '../lib/format';
import { DemoActions } from './DemoActions';
import { tr } from '../lib/i18n';

const STATUS_LABEL: Record<ImportRecord['status'], string> = {
  success: tr('Réussi', 'Success'),
  partial: tr('Partiel', 'Partial'),
  failed: tr('Échec', 'Failed'),
  duplicate: tr('Doublon', 'Duplicate'),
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
      setMessage({ ok: true, text: tr('Paramètres enregistrés.', 'Settings saved.') });
      bump();
    } catch (e) {
      setMessage({ ok: false, text: (e as Error).message });
    }
  };

  const wipe = async () => {
    if (!window.confirm(tr('Supprimer toutes les sessions et tout l’historique d’import de la base locale ?\nVos fichiers JSONL d’origine ne sont pas modifiés.', 'Delete all sessions and the whole import history from the local database?\nYour original JSONL files are not modified.'))) return;
    await apiSend('DELETE', '/data');
    bump();
    setMessage({ ok: true, text: tr('Toutes les données ont été supprimées.', 'All data has been deleted.') });
  };

  return (
    <>
      <PageHeader title={tr('Paramètres', 'Settings')} description={tr('Configuration locale d’AgentTrail.', 'Local AgentTrail configuration.')} />
      <div className="grid gap-4 xl:grid-cols-2">
        <Card title={<span className="flex items-center gap-2"><FolderOpen className="size-4 text-orange" /> {tr('Sources de données', 'Data sources')}</span>}>
          <form
            className="space-y-4"
            onSubmit={(e) => {
              e.preventDefault();
              void save();
            }}
          >
            <label className="block">
              <span className="text-sm">{tr('Dossier des sessions Claude Code', 'Claude Code sessions folder')}</span>
              <input className="input mt-1.5 font-mono" placeholder={health.data?.localSourcePath ?? '~/.claude/projects'} value={form.claudeProjectsDir} onChange={(e) => setForm({ ...form, claudeProjectsDir: e.target.value })} />
              <span className="mt-1 block text-xs text-muted">
                {tr('Laisser vide pour utiliser l’emplacement par défaut', 'Leave empty to use the default location')} ({health.data?.localSourcePath ?? '~/.claude/projects'}). {tr('Seuls les fichiers .jsonl de ce dossier peuvent être importés depuis l’onglet « Sessions locales ».', 'Only .jsonl files in this folder can be imported from the “Local sessions” tab.')}
              </span>
            </label>
            <label className="block">
              <span className="text-sm">{tr('Dossier des sessions Codex CLI', 'Codex CLI sessions folder')}</span>
              <input className="input mt-1.5 font-mono" placeholder={codexDefault} value={form.codexSessionsDir} onChange={(e) => setForm({ ...form, codexSessionsDir: e.target.value })} />
              <span className="mt-1 block text-xs text-muted">
                {tr('Laisser vide pour utiliser l’emplacement par défaut', 'Leave empty to use the default location')} ({codexDefault}). {tr('Le dossier voisin « archived_sessions » est aussi parcouru. Les sessions compressées (.jsonl.zst) sont décompressées à l’import.', 'The sibling “archived_sessions” folder is scanned too. Compressed sessions (.jsonl.zst) are decompressed on import.')}
              </span>
            </label>
            <label className="block">
              <span className="text-sm">{tr('Dossier des projets Aider', 'Aider projects folder')}</span>
              <input className="input mt-1.5 font-mono" placeholder={tr('ex. ~/Projets', 'e.g. ~/Projects')} value={form.aiderProjectsDir} onChange={(e) => setForm({ ...form, aiderProjectsDir: e.target.value })} />
              <span className="mt-1 block text-xs text-muted">
                {tr('Aider écrit son historique (.aider.chat.history.md) à la racine de chaque projet. AgentTrail le cherche sous ce dossier, sur 5 niveaux au plus, sans entrer dans les dossiers cachés ni node_modules. Laisser vide pour ne pas chercher.', 'Aider writes its history (.aider.chat.history.md) at the root of each project. AgentTrail looks for it under this folder, up to 5 levels deep, skipping hidden folders and node_modules. Leave empty to disable.')}
              </span>
            </label>
            <label className="block">
              <span className="text-sm">{tr('Taille maximale d’un fichier importé (Mo)', 'Maximum size of an imported file (MB)')}</span>
              <input type="number" min={1} max={500} className="input mt-1.5 w-32" value={form.maxImportMb} onChange={(e) => setForm({ ...form, maxImportMb: Number(e.target.value) })} />
            </label>
            <label className="flex items-start gap-2.5">
              <input type="checkbox" className="mt-0.5 size-4 accent-[#FF7138]" checked={form.watchEnabled} onChange={(e) => setForm({ ...form, watchEnabled: e.target.checked })} />
              <span>
                <span className="text-sm">{tr('Surveiller les dossiers et importer automatiquement', 'Watch folders and import automatically')}</span>
                <span className="mt-1 block text-xs text-muted">
                  {tr('Toutes les', 'Every')} {health.data?.watch?.intervalSeconds ?? 10} s, {tr('les sessions nouvelles ou modifiées dans ces dossiers sont importées (sous-agents compris), y compris pendant qu’un agent travaille. Les sessions déjà présentes à l’activation s’importent depuis l’onglet « Sessions locales ».', 'new or modified sessions in these folders are imported (subagents included), even while an agent is working. Sessions that already exist when you turn this on are imported from the “Local sessions” tab.')}
                  {health.data?.watch?.enabled && health.data.watch.lastCheckAt && ` ${tr('Dernière vérification :', 'Last check:')} ${fmtDate(health.data.watch.lastCheckAt)}.`}
                  {health.data?.watch?.lastError && <span className="block text-red">{tr('Dernière erreur :', 'Last error:')} {health.data.watch.lastError}</span>}
                </span>
              </span>
            </label>
            <div className="flex items-center gap-3">
              <button type="submit" className="btn-primary">
                <Save className="size-4" /> {tr('Enregistrer', 'Save')}
              </button>
              {message && (
                <span role="status" className={`text-xs ${message.ok ? 'text-muted' : 'text-red'}`}>
                  {message.text}
                </span>
              )}
            </div>
          </form>
        </Card>

        <Card title={<span className="flex items-center gap-2"><Lock className="size-4 text-orange" /> {tr('Confidentialité', 'Privacy')}</span>}>
          <ul className="space-y-2.5 text-sm">
            {[
              tr('Traitement 100 % local : le serveur écoute uniquement sur 127.0.0.1.', '100% local: the server only listens on 127.0.0.1.'),
              tr('Aucune télémétrie, aucun appel réseau sortant, aucune API payante.', 'No telemetry, no outgoing network calls, no paid API.'),
              tr('Les commandes importées ne sont jamais exécutées.', 'Imported commands are never run.'),
              tr('Les clés API, tokens, mots de passe, identifiants cloud et clés privées sont masqués dans chaque export, avec une vérification préalable.', 'Known API key, token, password, cloud credential and private key formats are redacted in every export, with a preview first.'),
              tr('Le contenu importé est affiché comme du texte : aucune injection HTML possible.', 'Imported content is displayed as text, never as HTML.'),
            ].map((t) => (
              <li key={t} className="flex gap-2 text-muted">
                <span className="mt-2 size-1 shrink-0 rounded-full bg-orange" />
                {t}
              </li>
            ))}
          </ul>
        </Card>

        <Card title={<span className="flex items-center gap-2"><Database className="size-4 text-orange" /> {tr('Données', 'Data')}</span>}>
          <div className="space-y-4 text-sm">
            <p className="text-muted">
              {health.data?.sessions ?? 0} {tr('session(s) dans la base SQLite locale.', 'session(s) in the local SQLite database.')} Version {health.data?.version}.
            </p>
            <div className="flex flex-wrap items-center gap-3">
              <span className="flex items-center gap-2 text-muted">
                <FlaskConical className="size-4" /> {tr('Démonstration (données fictives) :', 'Demo (fictional data):')}
              </span>
              <DemoActions hasDemo={overview.data?.hasDemo ?? false} />
            </div>
            <button className="btn border-red/40 text-red hover:bg-red/10" onClick={() => void wipe()}>
              <Trash2 className="size-4" /> {tr('Supprimer toutes les données', 'Delete all data')}
            </button>
          </div>
        </Card>

        <Card title={tr('Historique des importations', 'Import history')}>
          {imports.data && imports.data.length === 0 && <p className="text-sm text-muted">{tr('Aucune importation.', 'No imports.')}</p>}
          <ul className="max-h-80 divide-y divide-line-soft overflow-y-auto">
            {imports.data?.map((i) => (
              <li key={i.id} className="flex items-center gap-3 py-2 text-xs">
                <span className={`w-16 shrink-0 ${i.status === 'failed' ? 'text-red' : i.status === 'duplicate' ? 'text-muted' : 'text-orange'}`}>{STATUS_LABEL[i.status]}</span>
                <span className="min-w-0 flex-1 truncate font-mono" title={i.error ?? i.fileName}>
                  {i.fileName}
                </span>
                <span className="shrink-0 text-muted">{i.status === 'failed' ? i.error : `${i.eventsCount} ${tr('évén.', 'events')}`}</span>
                <span className="shrink-0 text-muted">{fmtDate(i.createdAt)}</span>
              </li>
            ))}
          </ul>
        </Card>
      </div>
    </>
  );
}
