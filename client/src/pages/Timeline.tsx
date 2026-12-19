import { AnimatePresence, motion } from 'framer-motion';
import { ArrowDownWideNarrow, ArrowUpNarrowWide, ChevronDown, ChevronsDownUp, ChevronsUpDown, ChevronUp, Download, GitBranch, History, Search } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { EVENT_CATEGORIES, type EventCategory, type EventRecord, type FileActivityRecord, type SessionSummary, type TokenUsage } from '../../../shared/types';
import { DiffView } from '../components/DiffView';
import { ExportDialog } from '../components/ExportDialog';
import { CategoryBadge, CopyButton, EmptyState, ErrorState, Loader, PageHeader, StatusBadge } from '../components/ui';
import { useApi } from '../hooks/useApi';
import { useDebounce } from '../hooks/useDebounce';
import { enc } from '../lib/api';
import { CATEGORY_STYLES } from '../lib/categories';
import { fmtDate, fmtDuration, fmtNumber, fmtTime, sessionName } from '../lib/format';
import { useRouter } from '../lib/router';

const PAGE = 300;

export function TimelinePage() {
  const { params, navigate } = useRouter();
  const sessions = useApi<SessionSummary[]>('/sessions');
  const sessionId = params.get('session') ?? sessions.data?.[0]?.id ?? null;
  const targetEvent = params.get('event');

  if (sessions.error) return <ErrorState message={sessions.error} onRetry={sessions.reload} />;
  if (sessions.loading && !sessions.data) return <Loader />;
  if (!sessions.data || sessions.data.length === 0)
    return (
      <>
        <PageHeader title="Chronologie" />
        <EmptyState icon={History} title="Aucune session à afficher" description="Importez une session pour explorer sa chronologie événement par événement." />
      </>
    );

  return (
    <>
      <PageHeader
        title="Chronologie"
        description="Chaque message, appel d’outil, commande et modification, dans l’ordre."
        actions={
          <label className="flex items-center gap-2 text-xs text-muted">
            Session
            <select
              className="input w-72 max-w-[70vw]"
              value={sessionId ?? ''}
              onChange={(e) => navigate(`/chronologie?session=${enc(e.target.value)}`, { replace: true })}
            >
              {sessions.data.map((s) => (
                <option key={s.id} value={s.id}>
                  {sessionName(s)} — {fmtDate(s.startedAt)}
                </option>
              ))}
            </select>
          </label>
        }
      />
      {sessionId && <SessionTimeline key={sessionId} sessionId={sessionId} targetEvent={targetEvent} />}
    </>
  );
}

function SessionTimeline({ sessionId, targetEvent }: { sessionId: string; targetEvent: string | null }) {
  const session = useApi<SessionSummary>(`/sessions/${enc(sessionId)}`);
  const events = useApi<EventRecord[]>(`/sessions/${enc(sessionId)}/events`);
  const files = useApi<FileActivityRecord[]>(`/sessions/${enc(sessionId)}/files`);
  const [active, setActive] = useState<Set<EventCategory>>(new Set());
  const [q, setQ] = useState('');
  const debounced = useDebounce(q.trim().toLowerCase(), 200);
  const [desc, setDesc] = useState(false);
  const [hideSubagents, setHideSubagents] = useState(false);
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const [focus, setFocus] = useState<string | null>(targetEvent);
  const [limit, setLimit] = useState(PAGE);
  const [exportOpen, setExportOpen] = useState(false);
  const refs = useRef(new Map<string, HTMLLIElement>());

  const filesByEvent = useMemo(() => {
    const m = new Map<string, FileActivityRecord[]>();
    for (const f of files.data ?? []) m.set(f.eventId, [...(m.get(f.eventId) ?? []), f]);
    return m;
  }, [files.data]);

  const counts = useMemo(() => {
    const c = new Map<EventCategory, number>();
    for (const e of events.data ?? []) c.set(e.category, (c.get(e.category) ?? 0) + 1);
    return c;
  }, [events.data]);

  const sidechainCount = useMemo(() => (events.data ?? []).filter((e) => e.isSidechain).length, [events.data]);

  const filtered = useMemo(() => {
    let list = events.data ?? [];
    if (hideSubagents) list = list.filter((e) => !e.isSidechain);
    if (active.size) list = list.filter((e) => active.has(e.category));
    if (debounced) list = list.filter((e) => e.summary.toLowerCase().includes(debounced) || (e.toolName ?? '').toLowerCase().includes(debounced) || JSON.stringify(e.details ?? '').toLowerCase().includes(debounced));
    return desc ? [...list].reverse() : list;
  }, [events.data, active, debounced, desc, hideSubagents]);

  // Ouvrir et faire défiler jusqu'à l'événement ciblé (depuis la recherche ou une autre page).
  useEffect(() => {
    if (!targetEvent || !events.data) return;
    const idx = filtered.findIndex((e) => e.id === targetEvent);
    if (idx === -1) return;
    if (idx >= limit) setLimit(idx + 50);
    setExpanded((s) => new Set(s).add(targetEvent));
    setFocus(targetEvent);
    const t = setTimeout(() => refs.current.get(targetEvent)?.scrollIntoView({ block: 'center', behavior: 'smooth' }), 80);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [targetEvent, events.data]);

  const move = (dir: 1 | -1) => {
    if (filtered.length === 0) return;
    const idx = focus ? filtered.findIndex((e) => e.id === focus) : -1;
    const next = filtered[Math.max(0, Math.min(filtered.length - 1, idx + dir))];
    if (!next) return;
    const nextIdx = filtered.indexOf(next);
    if (nextIdx >= limit) setLimit(nextIdx + 50);
    setFocus(next.id);
    requestAnimationFrame(() => refs.current.get(next.id)?.scrollIntoView({ block: 'center', behavior: 'smooth' }));
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (['INPUT', 'TEXTAREA', 'SELECT'].includes((e.target as HTMLElement).tagName)) return;
      if (e.key === 'j') move(1);
      else if (e.key === 'k') move(-1);
      else if (e.key === 'Enter' && focus) toggle(focus);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const toggle = (id: string) =>
    setExpanded((s) => {
      const n = new Set(s);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });

  if (events.error) return <ErrorState message={events.error} onRetry={events.reload} />;
  if (!events.data || !session.data) return <Loader label="Chargement de la chronologie…" />;
  const s = session.data;

  return (
    <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_300px]">
      <div className="min-w-0">
        <div className="card sticky top-[61px] z-20 mb-3 space-y-3 p-3">
          <div className="flex flex-wrap items-center gap-2">
            <label className="relative min-w-48 flex-1">
              <span className="sr-only">Rechercher dans la chronologie</span>
              <Search className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-muted" aria-hidden />
              <input className="input pl-8" placeholder="Rechercher dans cette session…" value={q} onChange={(e) => setQ(e.target.value)} />
            </label>
            <button className="btn" onClick={() => setDesc((d) => !d)} title="Inverser l’ordre">
              {desc ? <ArrowUpNarrowWide className="size-4" /> : <ArrowDownWideNarrow className="size-4" />}
              {desc ? 'Plus récents d’abord' : 'Plus anciens d’abord'}
            </button>
            <button className="btn" onClick={() => setExpanded(expanded.size ? new Set() : new Set(filtered.slice(0, limit).map((e) => e.id)))}>
              {expanded.size ? <ChevronsDownUp className="size-4" /> : <ChevronsUpDown className="size-4" />}
              {expanded.size ? 'Tout replier' : 'Tout déplier'}
            </button>
            <div className="flex">
              <button className="btn rounded-r-none" onClick={() => move(-1)} aria-label="Événement précédent" title="Précédent (k)">
                <ChevronUp className="size-4" />
              </button>
              <button className="btn -ml-px rounded-l-none" onClick={() => move(1)} aria-label="Événement suivant" title="Suivant (j)">
                <ChevronDown className="size-4" />
              </button>
            </div>
          </div>
          <div className="flex flex-wrap gap-1.5" role="group" aria-label="Filtrer par catégorie">
            {EVENT_CATEGORIES.filter((c) => counts.get(c)).map((c) => {
              const st = CATEGORY_STYLES[c];
              const on = active.has(c);
              return (
                <button
                  key={c}
                  aria-pressed={on}
                  className={`chip ${on ? 'chip-active' : 'hover:text-fg'}`}
                  onClick={() =>
                    setActive((a) => {
                      const n = new Set(a);
                      if (n.has(c)) n.delete(c);
                      else n.add(c);
                      return n;
                    })
                  }
                >
                  <span className="size-1.5 rounded-full" style={{ background: st.color }} />
                  {st.label}
                  <span className="tabular-nums opacity-70">{counts.get(c)}</span>
                </button>
              );
            })}
            {active.size > 0 && (
              <button className="chip hover:text-fg" onClick={() => setActive(new Set())}>
                Réinitialiser
              </button>
            )}
            {sidechainCount > 0 && (
              <button
                aria-pressed={hideSubagents}
                className={`chip ${hideSubagents ? 'chip-active' : 'hover:text-fg'}`}
                onClick={() => setHideSubagents((h) => !h)}
                title="Événements des sous-agents lancés par l’agent principal"
              >
                {hideSubagents ? 'Afficher' : 'Masquer'} les sous-agents
                <span className="tabular-nums opacity-70">{sidechainCount}</span>
              </button>
            )}
          </div>
          <p className="text-xs text-muted" aria-live="polite">
            {fmtNumber(filtered.length)} événement{filtered.length > 1 ? 's' : ''} affiché{filtered.length > 1 ? 's' : ''} sur {fmtNumber(events.data.length)} au total
          </p>
        </div>

        {filtered.length === 0 ? (
          <EmptyState title="Aucun événement ne correspond" description="Modifiez les filtres ou la recherche." />
        ) : (
          <ol className="relative ml-3 border-l border-line" data-testid="timeline">
            {filtered.slice(0, limit).map((e) => (
              <TimelineItem
                key={e.id}
                event={e}
                files={filesByEvent.get(e.id)}
                expanded={expanded.has(e.id)}
                focused={focus === e.id}
                onToggle={() => {
                  toggle(e.id);
                  setFocus(e.id);
                }}
                ref={(el) => {
                  if (el) refs.current.set(e.id, el);
                  else refs.current.delete(e.id);
                }}
              />
            ))}
          </ol>
        )}
        {filtered.length > limit && (
          <div className="mt-4 text-center">
            <button className="btn" onClick={() => setLimit((l) => l + PAGE)}>
              Afficher {Math.min(PAGE, filtered.length - limit)} événements de plus
            </button>
          </div>
        )}
      </div>

      <aside className="space-y-3 xl:sticky xl:top-[61px] xl:self-start">
        <div className="card p-4">
          <h2 className="text-sm font-medium">{sessionName(s)}</h2>
          {s.isDemo && <p className="mt-1 text-xs text-orange">Session de démonstration — données fictives</p>}
          <dl className="mt-3 space-y-2 text-xs">
            {[
              ['Projet', s.projectPath],
              ['Branche', s.gitBranch],
              ['Modèle', s.model],
              ['Version de l’agent', s.agentVersion],
              ['Début', fmtDate(s.startedAt)],
              ['Fin', fmtDate(s.endedAt)],
              ['Durée', fmtDuration(s.durationMs)],
              ['Identifiant', s.externalId],
            ].map(([k, v]) => (
              <div key={k} className="flex justify-between gap-3">
                <dt className="shrink-0 text-muted">{k}</dt>
                <dd className="min-w-0 truncate text-right font-mono text-[11px]" title={v ?? undefined}>
                  {k === 'Branche' && v ? (
                    <span className="inline-flex items-center gap-1">
                      <GitBranch className="size-3" />
                      {v}
                    </span>
                  ) : (
                    v ?? '—'
                  )}
                </dd>
              </div>
            ))}
          </dl>
          <TokenBlock tokens={s.tokens} />
          <button className="btn mt-4 w-full" onClick={() => setExportOpen(true)}>
            <Download className="size-4" /> Exporter cette session
          </button>
        </div>
        <div className="card grid grid-cols-2 gap-3 p-4 text-xs">
          {[
            ['Événements', s.eventsCount],
            ['Commandes', s.commandsCount],
            ['Fichiers', s.filesCount],
            ['Erreurs', s.errorsCount],
          ].map(([k, v]) => (
            <div key={k as string}>
              <div className="text-muted">{k}</div>
              <div className="text-lg font-semibold tabular-nums">{fmtNumber(v as number)}</div>
            </div>
          ))}
        </div>
        <p className="px-1 text-[11px] text-muted">
          Raccourcis : <kbd className="rounded border border-line px-1">j</kbd> / <kbd className="rounded border border-line px-1">k</kbd> pour naviguer, <kbd className="rounded border border-line px-1">Entrée</kbd> pour déplier.
        </p>
      </aside>
      <ExportDialog sessionId={exportOpen ? sessionId : null} onClose={() => setExportOpen(false)} />
    </div>
  );
}

interface ItemProps {
  event: EventRecord;
  files?: FileActivityRecord[];
  expanded: boolean;
  focused: boolean;
  onToggle: () => void;
  ref: (el: HTMLLIElement | null) => void;
}

function TimelineItem({ event: e, files, expanded, focused, onToggle, ref }: ItemProps) {
  const st = CATEGORY_STYLES[e.category];
  const Icon = st.icon;
  const isCommand = e.category === 'command';
  return (
    <li ref={ref} className="relative pb-2 pl-6" data-event-id={e.id}>
      <span className="absolute -left-[9px] top-3 flex size-[18px] items-center justify-center rounded-full border border-line bg-bg">
        <Icon className="size-2.5" style={{ color: st.color }} aria-hidden />
      </span>
      <div className={`rounded-xl border transition-colors ${focused ? 'border-orange/50 bg-card' : 'border-transparent hover:border-line hover:bg-card/60'}`}>
        <button className="flex w-full items-start gap-3 px-3 py-2 text-left" onClick={onToggle} aria-expanded={expanded}>
          <time className="mt-0.5 w-16 shrink-0 font-mono text-[11px] text-muted" dateTime={e.timestamp ?? undefined}>
            {fmtTime(e.timestamp)}
          </time>
          <span className="min-w-0 flex-1">
            <span className="mb-1 flex flex-wrap items-center gap-1.5">
              <CategoryBadge category={e.category} />
              {e.toolName && <span className="rounded-md bg-bg-2 px-1.5 py-0.5 font-mono text-[10px] text-muted">{e.toolName}</span>}
              {e.status && <StatusBadge status={e.status} />}
              {e.isSidechain && <span className="chip text-[10px]">sous-agent</span>}
            </span>
            <span className={`block break-words text-sm ${isCommand ? 'font-mono text-[12.5px]' : ''} ${expanded ? '' : 'line-clamp-2'}`}>{e.summary}</span>
          </span>
          <ChevronDown className={`mt-1 size-4 shrink-0 text-muted transition-transform ${expanded ? 'rotate-180' : ''}`} aria-hidden />
        </button>
        <AnimatePresence initial={false}>
          {expanded && (
            <motion.div initial={{ height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1 }} exit={{ height: 0, opacity: 0 }} transition={{ duration: 0.16 }} className="overflow-hidden">
              <EventDetails event={e} files={files} />
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </li>
  );
}

function Block({ label, text, mono = true, copy = false }: { label: string; text: string; mono?: boolean; copy?: boolean }) {
  return (
    <div>
      <div className="mb-1 flex items-center justify-between">
        <span className="label">{label}</span>
        {copy && <CopyButton text={text} label={`Copier : ${label}`} />}
      </div>
      <pre className={`max-h-80 overflow-auto whitespace-pre-wrap break-words rounded-lg border border-line bg-bg p-3 text-[12px] leading-5 ${mono ? 'font-mono' : 'font-sans text-[13px]'}`}>{text}</pre>
    </div>
  );
}

function EventDetails({ event: e, files }: { event: EventRecord; files?: FileActivityRecord[] }) {
  const d = (e.details ?? {}) as Record<string, unknown>;
  const text = typeof d.text === 'string' ? d.text : null;
  const command = typeof d.command === 'string' ? d.command : null;
  const output = typeof d.output === 'string' ? d.output : null;
  const content = typeof d.content === 'string' ? d.content : null;
  const input = d.input && typeof d.input === 'object' ? (d.input as Record<string, unknown>) : null;
  const shownInput = input && command ? Object.fromEntries(Object.entries(input).filter(([k]) => k !== 'command' && k !== 'description')) : input;

  return (
    <div className="space-y-3 border-t border-line-soft px-3 pb-3 pt-3 sm:pl-[88px]">
      {text && <Block label="Contenu" text={text} mono={false} copy />}
      {command && <Block label="Commande (non exécutée par AgentTrail)" text={command} copy />}
      {typeof d.description === 'string' && <p className="text-xs text-muted">Description : {d.description}</p>}
      {content && <Block label="Message" text={content} />}
      {output !== null && <Block label="Résultat" text={output || '(sortie vide)'} />}
      {files?.map((f) => (
        <div key={f.id}>
          <div className="mb-1 font-mono text-[11px] text-muted">{f.path}</div>
          {f.source === 'command' ? <p className="text-xs text-muted">Suppression déduite de la commande « rm » ; aucun contenu n’est disponible.</p> : <DiffView diff={f.diff} />}
        </div>
      ))}
      {shownInput && Object.keys(shownInput).length > 0 && !files?.length && <Block label="Paramètres de l’outil" text={JSON.stringify(shownInput, null, 2)} />}
      {!text && !command && output === null && !content && !shownInput && !files?.length && <p className="text-xs text-muted">Aucun détail supplémentaire n’est disponible pour cet événement.</p>}
      <p className="font-mono text-[10px] text-muted/70">
        n° {e.seq + 1} · {e.timestamp ? new Date(e.timestamp).toLocaleString('fr-FR') : 'horodatage absent'}
        {e.toolUseId ? ` · ${e.toolUseId}` : ''}
      </p>
    </div>
  );
}

/** Jetons enregistrés par l'agent. Aucune estimation et aucun coût. */
function TokenBlock({ tokens }: { tokens: TokenUsage | null }) {
  if (!tokens) {
    return <p className="mt-3 border-t border-line pt-3 text-[11px] text-muted">Jetons : non enregistrés dans cet historique.</p>;
  }
  const rows: [string, number | null, string?][] = [
    ['Entrée', tokens.input, 'Jetons d’entrée hors cache'],
    ['Sortie', tokens.output],
    ['Lecture du cache', tokens.cacheRead],
    ['Écriture du cache', tokens.cacheWrite],
    ['dont raisonnement', tokens.reasoning, 'Partie de la sortie consacrée au raisonnement (Codex)'],
  ];
  return (
    <div className="mt-3 border-t border-line pt-3">
      <h3 className="text-xs font-medium">Jetons enregistrés par l’agent</h3>
      <dl className="mt-2 space-y-1.5 text-xs">
        {rows
          .filter(([, v]) => v !== null)
          .map(([k, v, hint]) => (
            <div key={k} className="flex justify-between gap-3" title={hint}>
              <dt className="text-muted">{k}</dt>
              <dd className="font-mono text-[11px]">{fmtNumber(v as number)}</dd>
            </div>
          ))}
      </dl>
    </div>
  );
}
