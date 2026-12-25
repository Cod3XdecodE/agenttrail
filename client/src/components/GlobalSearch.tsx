import { FileCode2, Layers, Loader2, MessageSquare, Search, TerminalSquare, Zap } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { SearchResults } from '../../../shared/types';
import { useApi } from '../hooks/useApi';
import { useDebounce } from '../hooks/useDebounce';
import { enc } from '../lib/api';
import { shortPath } from '../lib/format';
import { timelineUrl, useRouter } from '../lib/router';
import { tr } from '../lib/i18n';

interface Item {
  key: string;
  group: string;
  icon: typeof Search;
  label: string;
  sub?: string;
  mono?: boolean;
  to: string;
}

export function GlobalSearch() {
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const debounced = useDebounce(query.trim(), 250);
  const { navigate } = useRouter();
  const inputRef = useRef<HTMLInputElement>(null);
  const boxRef = useRef<HTMLDivElement>(null);
  const { data, loading } = useApi<SearchResults>(debounced.length >= 2 ? `/search?q=${enc(debounced)}` : null);

  const items = useMemo<Item[]>(() => {
    if (!data || debounced.length < 2) return [];
    return [
      ...data.sessions.map((s) => ({ key: `s-${s.id}`, group: 'Sessions', icon: Layers, label: s.title ?? s.id, sub: s.projectPath ?? undefined, to: timelineUrl(s.id) })),
      ...data.messages.map((m) => ({ key: `m-${m.eventId}`, group: 'Messages', icon: MessageSquare, label: m.summary, to: timelineUrl(m.sessionId, m.eventId) })),
      ...data.commands.map((c) => ({ key: `c-${c.eventId}`, group: tr('Commandes', 'Commands'), icon: TerminalSquare, label: c.command.split('\n')[0] ?? '', mono: true, to: timelineUrl(c.sessionId, c.eventId) })),
      ...data.files.map((f) => ({ key: `f-${f.eventId}-${f.path}`, group: tr('Fichiers', 'Files'), icon: FileCode2, label: shortPath(f.path, 4), sub: f.path, mono: true, to: timelineUrl(f.sessionId, f.eventId) })),
      ...data.events.map((e) => ({ key: `e-${e.eventId}`, group: tr('Événements', 'Events'), icon: Zap, label: e.summary, to: timelineUrl(e.sessionId, e.eventId) })),
    ];
  }, [data, debounced]);

  useEffect(() => setActive(0), [items]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.key === 'k' && (e.metaKey || e.ctrlKey)) || (e.key === '/' && !['INPUT', 'TEXTAREA'].includes((e.target as HTMLElement).tagName))) {
        e.preventDefault();
        inputRef.current?.focus();
        setOpen(true);
      }
    };
    const onClick = (e: MouseEvent) => {
      if (boxRef.current && !boxRef.current.contains(e.target as Node)) setOpen(false);
    };
    window.addEventListener('keydown', onKey);
    window.addEventListener('mousedown', onClick);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('mousedown', onClick);
    };
  }, []);

  const go = (item: Item) => {
    navigate(item.to);
    setOpen(false);
    setQuery('');
    inputRef.current?.blur();
  };

  let lastGroup = '';
  const showPanel = open && debounced.length >= 2;

  return (
    <div ref={boxRef} className="relative w-full max-w-xl">
      <label className="relative block">
        <span className="sr-only">{tr('Recherche globale', 'Global search')}</span>
        <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted" aria-hidden />
        <input
          ref={inputRef}
          type="search"
          role="combobox"
          aria-expanded={showPanel}
          aria-controls="global-search-results"
          aria-autocomplete="list"
          placeholder={tr('Rechercher sessions, messages, commandes, fichiers…', 'Search sessions, messages, commands, files…')}
          className="input pl-9 pr-16"
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setOpen(true);
          }}
          onFocus={() => setOpen(true)}
          onKeyDown={(e) => {
            if (e.key === 'ArrowDown') {
              e.preventDefault();
              setActive((a) => Math.min(a + 1, items.length - 1));
            } else if (e.key === 'ArrowUp') {
              e.preventDefault();
              setActive((a) => Math.max(a - 1, 0));
            } else if (e.key === 'Enter' && items[active]) {
              go(items[active]);
            } else if (e.key === 'Escape') {
              setOpen(false);
              inputRef.current?.blur();
            }
          }}
        />
        <kbd className="pointer-events-none absolute right-3 top-1/2 hidden -translate-y-1/2 rounded border border-line px-1.5 text-[10px] text-muted sm:block">Ctrl K</kbd>
      </label>

      {showPanel && (
        <div id="global-search-results" role="listbox" className="card absolute left-0 right-0 top-full z-50 mt-2 max-h-[70vh] overflow-y-auto p-1.5 shadow-2xl shadow-black/60">
          {loading && items.length === 0 && (
            <div className="flex items-center gap-2 p-3 text-sm text-muted">
              <Loader2 className="size-4 animate-spin" aria-hidden /> {tr('Recherche…', 'Searching…')}
            </div>
          )}
          {!loading && items.length === 0 && <div className="p-3 text-sm text-muted">{tr(`Aucun résultat pour « ${debounced} ».`, `No results for “${debounced}”.`)}</div>}
          {items.map((item, i) => {
            const header = item.group !== lastGroup ? item.group : null;
            lastGroup = item.group;
            const Icon = item.icon;
            return (
              <div key={item.key}>
                {header && <div className="label px-2.5 pb-1 pt-2.5">{header}</div>}
                <button
                  role="option"
                  aria-selected={i === active}
                  onMouseEnter={() => setActive(i)}
                  onClick={() => go(item)}
                  className={`flex w-full items-start gap-2.5 rounded-lg px-2.5 py-2 text-left text-sm ${i === active ? 'bg-bg-2' : ''}`}
                >
                  <Icon className="mt-0.5 size-4 shrink-0 text-orange" aria-hidden />
                  <span className="min-w-0">
                    <span className={`block truncate ${item.mono ? 'font-mono text-xs' : ''}`}>{item.label}</span>
                    {item.sub && <span className="block truncate text-xs text-muted">{item.sub}</span>}
                  </span>
                </button>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
