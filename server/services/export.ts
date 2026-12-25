import type { Store } from './store.js';
import { redactValue, scanForSecrets } from './redact.js';
import {
  CATEGORY_LABELS,
  FILE_OPERATION_LABELS,
  type CommandRecord,
  type EventRecord,
  type FileActivityRecord,
  type FileDiff,
  type RedactionFinding,
  type SessionSummary,
  type TokenUsage,
} from '../../shared/types.js';

export interface SessionBundle {
  generator: string;
  exportedAt: string;
  note: string;
  session: SessionSummary;
  events: EventRecord[];
  files: FileActivityRecord[];
  commands: CommandRecord[];
}

function rawBundle(store: Store, sessionId: string): SessionBundle | null {
  const session = store.getSession(sessionId);
  if (!session) return null;
  return {
    generator: 'AgentTrail',
    exportedAt: new Date().toISOString(),
    note: 'Les informations sensibles détectées ont été remplacées par [MASQUÉ].',
    session,
    events: store.listEvents(sessionId),
    files: store.sessionFileActivities(sessionId),
    commands: store.listCommands({ sessionId, limit: null }).items,
  };
}

export function previewRedactions(store: Store, sessionId: string): RedactionFinding[] | null {
  const bundle = rawBundle(store, sessionId);
  return bundle ? scanForSecrets(bundle) : null;
}

export function sessionBundle(store: Store, sessionId: string): SessionBundle | null {
  const bundle = rawBundle(store, sessionId);
  return bundle ? redactValue(bundle) : null;
}

// ───────────────────────── Utilitaires de mise en forme ─────────────────────────

export function escapeHtml(value: unknown): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

const fmtDate = (iso: string | null) => (iso ? new Date(iso).toLocaleString('fr-FR') : '—');

export function formatDuration(ms: number | null): string {
  if (ms === null || !Number.isFinite(ms)) return '—';
  const s = Math.round(ms / 1000);
  if (s < 60) return `${s} s`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m} min ${s % 60} s`;
  return `${Math.floor(m / 60)} h ${m % 60} min`;
}

function mdEscape(text: string): string {
  return text.replace(/([\\`*_|<>])/g, '\\$1');
}

function diffText(diff: FileDiff | null): string | null {
  if (!diff) return null;
  if (diff.kind === 'patch') {
    return diff.hunks.map((h) => [`@@ -${h.oldStart},${h.oldLines} +${h.newStart},${h.newLines} @@`, ...h.lines].join('\n')).join('\n');
  }
  if (diff.kind === 'replace') {
    return [...diff.oldText.split('\n').map((l) => `-${l}`), ...diff.newText.split('\n').map((l) => `+${l}`)].join('\n');
  }
  return diff.content
    .split('\n')
    .map((l) => `+${l}`)
    .join('\n');
}

function categoryCounts(events: EventRecord[]) {
  const map = new Map<string, number>();
  for (const e of events) map.set(e.category, (map.get(e.category) ?? 0) + 1);
  return [...map.entries()].sort((a, b) => b[1] - a[1]);
}

// ───────────────────────── Markdown ─────────────────────────

export function toMarkdown(b: SessionBundle): string {
  const s = b.session;
  const out: string[] = [];
  out.push(`# ${mdEscape(s.title ?? `Session ${s.externalId}`)}`, '');
  out.push(`> Rapport généré par AgentTrail le ${fmtDate(b.exportedAt)}. ${b.note}`, '');
  out.push('## Résumé', '');
  out.push('| Élément | Valeur |', '| --- | --- |');
  const rows: [string, string][] = [
    ['Identifiant', s.externalId],
    ['Agent', s.adapter],
    ['Projet', s.projectPath ?? '—'],
    ['Branche', s.gitBranch ?? '—'],
    ['Modèle', s.model ?? '—'],
    ['Début', fmtDate(s.startedAt)],
    ['Fin', fmtDate(s.endedAt)],
    ['Durée', formatDuration(s.durationMs)],
    ['Événements', String(s.eventsCount)],
    ['Commandes', String(s.commandsCount)],
    ['Fichiers', String(s.filesCount)],
    ['Erreurs', String(s.errorsCount)],
    ...tokenRows(s.tokens),
  ];
  for (const [k, v] of rows) out.push(`| ${k} | ${mdEscape(v)} |`);
  if (s.isDemo) out.push('', '_Session de démonstration : données fictives._');

  out.push('', '## Répartition des événements', '');
  for (const [cat, n] of categoryCounts(b.events)) out.push(`- ${CATEGORY_LABELS[cat as keyof typeof CATEGORY_LABELS] ?? cat} : ${n}`);

  out.push('', '## Commandes', '');
  if (b.commands.length === 0) out.push('_Aucune commande._');
  for (const c of [...b.commands].reverse()) {
    const status = c.isError === null ? 'résultat inconnu' : c.isError ? 'échec' : 'succès';
    out.push(`- \`${c.command.split('\n')[0]?.replace(/`/g, "'")}\` — ${status}${c.exitCode !== null ? `, code ${c.exitCode}` : ''}`);
  }

  out.push('', '## Activité des fichiers', '');
  if (b.files.length === 0) out.push('_Aucune activité de fichier._');
  for (const f of b.files) out.push(`- ${FILE_OPERATION_LABELS[f.operation]} : \`${f.path.replace(/`/g, "'")}\` (${fmtDate(f.timestamp)})`);

  out.push('', '## Chronologie', '');
  for (const e of b.events) {
    const time = e.timestamp ? new Date(e.timestamp).toLocaleTimeString('fr-FR') : '--:--:--';
    out.push(`- **${time}** · ${CATEGORY_LABELS[e.category]} — ${mdEscape(e.summary)}`);
  }
  out.push('');
  return out.join('\n');
}

// ───────────────────────── HTML autonome ─────────────────────────

export function toHtml(b: SessionBundle): string {
  const s = b.session;
  const title = s.title ?? `Session ${s.externalId}`;
  const counts = categoryCounts(b.events);
  const max = Math.max(1, ...counts.map(([, n]) => n));

  const stat = (label: string, value: string) => `<div class="stat"><span>${escapeHtml(label)}</span><strong>${escapeHtml(value)}</strong></div>`;

  const events = b.events
    .map((e) => {
      const details = e.details ? JSON.stringify(e.details, null, 2) : '';
      return `<li class="ev ev-${escapeHtml(e.category)}">
  <div class="ev-head"><time>${escapeHtml(e.timestamp ? new Date(e.timestamp).toLocaleTimeString('fr-FR') : '—')}</time>
  <span class="tag">${escapeHtml(CATEGORY_LABELS[e.category])}</span>${e.toolName ? `<span class="tool">${escapeHtml(e.toolName)}</span>` : ''}
  ${e.status ? `<span class="st st-${escapeHtml(e.status)}">${escapeHtml(e.status === 'success' ? 'réussi' : e.status === 'error' ? 'erreur' : 'en attente')}</span>` : ''}</div>
  <p>${escapeHtml(e.summary)}</p>
  ${details ? `<details><summary>Détails</summary><pre>${escapeHtml(details)}</pre></details>` : ''}
</li>`;
    })
    .join('\n');

  const files = b.files
    .map((f) => {
      const d = diffText(f.diff);
      const diffHtml = d
        ? `<details><summary>Différences</summary><pre class="diff">${d
            .split('\n')
            .map((l) => `<span class="${l.startsWith('+') ? 'add' : l.startsWith('-') ? 'del' : l.startsWith('@@') ? 'hunk' : ''}">${escapeHtml(l)}</span>`)
            .join('\n')}</pre></details>`
        : '';
      return `<li><span class="op op-${escapeHtml(f.operation)}">${escapeHtml(FILE_OPERATION_LABELS[f.operation])}</span> <code>${escapeHtml(f.path)}</code> <small>${escapeHtml(fmtDate(f.timestamp))}</small>${diffHtml}</li>`;
    })
    .join('\n');

  const bars = counts
    .map(
      ([cat, n]) =>
        `<div class="bar"><span>${escapeHtml(CATEGORY_LABELS[cat as keyof typeof CATEGORY_LABELS] ?? cat)}</span><div><i style="width:${((n / max) * 100).toFixed(1)}%"></i></div><b>${n}</b></div>`,
    )
    .join('\n');

  return `<!DOCTYPE html>
<html lang="fr">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'">
<title>${escapeHtml(title)} — Rapport AgentTrail</title>
<style>
*{box-sizing:border-box}body{margin:0;background:#090909;color:#F5F5F5;font:15px/1.55 system-ui,-apple-system,"Segoe UI",sans-serif}
main{max-width:980px;margin:0 auto;padding:48px 24px}h1{font-size:28px;margin:0 0 4px;letter-spacing:-.02em}h2{font-size:17px;margin:40px 0 14px;color:#F5F5F5}
.sub{color:#929292;margin:0 0 28px}.note{border:1px solid #292929;background:#111;border-radius:10px;padding:10px 14px;color:#929292;font-size:13px}
.grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(170px,1fr));gap:10px}.stat{background:#171717;border:1px solid #292929;border-radius:12px;padding:14px}
.stat span{display:block;color:#929292;font-size:12px}.stat strong{font-size:18px;word-break:break-all}
.bar{display:grid;grid-template-columns:200px 1fr 50px;gap:10px;align-items:center;margin:6px 0;font-size:13px}.bar div{background:#171717;border-radius:6px;height:10px;overflow:hidden}
.bar i{display:block;height:100%;background:linear-gradient(90deg,#FF3434,#FF7138)}.bar b{text-align:right;color:#929292}
ul{list-style:none;padding:0;margin:0}.ev{border-left:2px solid #292929;padding:8px 0 8px 16px;margin-left:6px}.ev-error{border-color:#FF3434}.ev-command{border-color:#FF7138}
.ev-head{display:flex;gap:8px;align-items:center;flex-wrap:wrap;font-size:12px;color:#929292}.ev p{margin:4px 0;word-break:break-word}
.tag,.tool,.st,.op{border:1px solid #292929;border-radius:999px;padding:1px 8px;font-size:11px}.st-error,.op-delete{color:#FF3434;border-color:#5a1d1d}.st-success{color:#F5F5F5}.op-create{color:#FF7138}
details summary{cursor:pointer;color:#929292;font-size:12px}pre{background:#111;border:1px solid #292929;border-radius:8px;padding:12px;overflow:auto;font-size:12px;white-space:pre-wrap;word-break:break-word}
.diff .add{color:#ffb38f}.diff .del{color:#ff7b7b}.diff .hunk{color:#929292}code{font-size:13px}small{color:#929292}
#files li{padding:8px 0;border-bottom:1px solid #1e1e1e}footer{margin-top:48px;color:#929292;font-size:12px}
</style>
</head>
<body>
<main>
<h1>${escapeHtml(title)}</h1>
<p class="sub">${escapeHtml(s.projectPath ?? 'Projet inconnu')}${s.gitBranch ? ` · ${escapeHtml(s.gitBranch)}` : ''}${s.isDemo ? ' · données fictives de démonstration' : ''}</p>
<p class="note">${escapeHtml(b.note)} Rapport généré le ${escapeHtml(fmtDate(b.exportedAt))}.</p>
<h2>Résumé</h2>
<div class="grid">
${stat('Début', fmtDate(s.startedAt))}${stat('Fin', fmtDate(s.endedAt))}${stat('Durée', formatDuration(s.durationMs))}${stat('Modèle', s.model ?? '—')}
${stat('Événements', String(s.eventsCount))}${stat('Commandes', String(s.commandsCount))}${stat('Fichiers', String(s.filesCount))}${stat('Erreurs', String(s.errorsCount))}
${tokenRows(s.tokens).map(([k, v]) => stat(k, v)).join('')}
</div>
<h2>Statistiques</h2>
${bars || '<p class="sub">Aucun événement.</p>'}
<h2>Activité des fichiers</h2>
<ul id="files">${files || '<li class="sub">Aucune activité de fichier.</li>'}</ul>
<h2>Chronologie (${b.events.length} événements)</h2>
<ul>${events}</ul>
<footer>Généré par AgentTrail — traitement 100 % local.</footer>
</main>
</body>
</html>
`;
}

// ───────────────────────── CSV ─────────────────────────

function csvCell(value: unknown): string {
  let s = String(value ?? '');
  // Protection contre l'injection de formules dans les tableurs.
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\n;]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

/** Lignes « jetons » des rapports : uniquement les valeurs enregistrées par l'agent. */
function tokenRows(tokens: TokenUsage | null): [string, string][] {
  if (!tokens) return [['Jetons', 'non enregistrés']];
  const fmt = (n: number) => n.toLocaleString('fr-FR');
  const rows: [string, string][] = [
    ['Jetons d’entrée (hors cache)', fmt(tokens.input)],
    ['Jetons de sortie', fmt(tokens.output)],
    ['Jetons lus depuis le cache', fmt(tokens.cacheRead)],
    ['Jetons écrits dans le cache', fmt(tokens.cacheWrite)],
  ];
  if (tokens.reasoning !== null) rows.push(['dont raisonnement', fmt(tokens.reasoning)]);
  return rows;
}

export function statsCsv(store: Store): string {
  const sessions = redactValue(store.listSessions());
  const header = ['id', 'titre', 'agent', 'projet', 'branche', 'modele', 'debut', 'fin', 'duree_ms', 'evenements', 'commandes', 'fichiers', 'erreurs', 'demo', 'jetons_entree', 'jetons_sortie', 'jetons_cache_lecture', 'jetons_cache_ecriture', 'jetons_raisonnement'];
  const lines = [header.join(',')];
  for (const s of sessions) {
    lines.push(
      [s.id, s.title, s.adapter, s.projectPath, s.gitBranch, s.model, s.startedAt, s.endedAt, s.durationMs, s.eventsCount, s.commandsCount, s.filesCount, s.errorsCount, s.isDemo ? 'oui' : 'non', s.tokens?.input, s.tokens?.output, s.tokens?.cacheRead, s.tokens?.cacheWrite, s.tokens?.reasoning]
        .map(csvCell)
        .join(','),
    );
  }
  return `\uFEFF${lines.join('\r\n')}\r\n`;
}
