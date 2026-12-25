import type { FileDiff } from '../../../shared/types';
import { tr } from '../lib/i18n';

function lineClass(l: string) {
  if (l.startsWith('+')) return 'bg-orange/10 text-[#ffc7ad]';
  if (l.startsWith('-')) return 'bg-red/10 text-[#ff9b9b]';
  return 'text-muted';
}

/** Affiche une différence telle qu'enregistrée par l'agent. Rien n'est reconstitué. */
export function DiffView({ diff }: { diff: FileDiff | null }) {
  if (!diff) return <p className="text-xs text-muted">{tr('Aucune différence enregistrée pour cette opération.', 'No diff recorded for this operation.')}</p>;

  let lines: { text: string; hunk?: boolean }[];
  let caption: string;
  if (diff.kind === 'patch') {
    caption = tr('Différences enregistrées par l’agent', 'Diff recorded by the agent');
    lines = diff.hunks.flatMap((h) => [{ text: `@@ -${h.oldStart},${h.oldLines} +${h.newStart},${h.newLines} @@`, hunk: true }, ...h.lines.map((text) => ({ text }))]);
  } else if (diff.kind === 'replace') {
    caption = tr('Texte avant / après (tel que transmis par l’agent)', 'Text before / after (as sent by the agent)');
    lines = [...diff.oldText.split('\n').map((l) => ({ text: `-${l}` })), ...diff.newText.split('\n').map((l) => ({ text: `+${l}` }))];
  } else {
    caption = tr('Contenu écrit (tel que transmis par l’agent)', 'Written content (as sent by the agent)');
    lines = diff.content.split('\n').map((l) => ({ text: `+${l}` }));
  }
  const max = 600;
  const shown = lines.slice(0, max);

  return (
    <figure>
      <figcaption className="mb-1.5 text-[11px] text-muted">{caption}</figcaption>
      <pre className="max-h-96 overflow-auto rounded-lg border border-line bg-bg py-2 font-mono text-[12px] leading-5" data-testid="diff-view">
        {shown.map((l, i) => (
          <div key={i} className={`whitespace-pre-wrap break-all px-3 ${l.hunk ? 'text-muted/80' : lineClass(l.text)}`}>
            {l.text || ' '}
          </div>
        ))}
        {lines.length > max && <div className="px-3 text-muted">… {lines.length - max} {tr('lignes supplémentaires', 'more lines')}</div>}
      </pre>
    </figure>
  );
}
