const nf = new Intl.NumberFormat('fr-FR');

export const fmtNumber = (n: number | null | undefined) => (n === null || n === undefined ? '—' : nf.format(n));

export function fmtDate(iso: string | null | undefined): string {
  if (!iso) return '—';
  return new Date(iso).toLocaleString('fr-FR', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
}

export function fmtTime(iso: string | null | undefined): string {
  if (!iso) return '--:--:--';
  return new Date(iso).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
}

export function fmtDay(day: string): string {
  const d = new Date(`${day}T12:00:00`);
  return Number.isNaN(d.getTime()) ? day : d.toLocaleDateString('fr-FR', { day: '2-digit', month: 'short' });
}

export function fmtRelative(iso: string | null | undefined): string {
  if (!iso) return '—';
  const diff = Date.now() - new Date(iso).getTime();
  const m = Math.round(diff / 60000);
  if (m < 1) return "à l'instant";
  if (m < 60) return `il y a ${m} min`;
  const h = Math.round(m / 60);
  if (h < 24) return `il y a ${h} h`;
  const d = Math.round(h / 24);
  if (d < 30) return `il y a ${d} j`;
  return fmtDate(iso);
}

export function fmtDuration(ms: number | null | undefined): string {
  if (ms === null || ms === undefined || !Number.isFinite(ms)) return '—';
  if (ms < 1000) return `${Math.round(ms)} ms`;
  const s = Math.round(ms / 1000);
  if (s < 60) return `${s} s`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m} min ${String(s % 60).padStart(2, '0')} s`;
  return `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, '0')} min`;
}

export function fmtBytes(n: number): string {
  if (n < 1024) return `${n} o`;
  if (n < 1048576) return `${(n / 1024).toFixed(1)} Ko`;
  return `${(n / 1048576).toFixed(1)} Mo`;
}

export function shortPath(p: string, keep = 3): string {
  const parts = p.split('/').filter(Boolean);
  return parts.length <= keep ? p : `…/${parts.slice(-keep).join('/')}`;
}

export function sessionName(s: { title: string | null; externalId?: string; id?: string }): string {
  return s.title ?? `Session ${(s.externalId ?? s.id ?? '').replace(/^(claude-code|codex|aider):/, '').slice(0, 8)}`;
}

const AGENT_LABELS: Record<string, string> = { 'claude-code': 'Claude Code', codex: 'Codex CLI', aider: 'Aider' };

/** Nom lisible de l'agent qui a produit une session. */
export function agentLabel(adapter: string | null | undefined): string | null {
  return adapter ? (AGENT_LABELS[adapter] ?? adapter) : null;
}
