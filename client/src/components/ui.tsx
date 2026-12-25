import { motion } from 'framer-motion';
import { AlertCircle, Check, Copy, Inbox, Loader2, type LucideIcon } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import type { EventCategory, EventStatus } from '../../../shared/types';
import { CATEGORY_STYLES } from '../lib/categories';
import { tr } from '../lib/i18n';

export function PageHeader({ title, description, actions }: { title: string; description?: string; actions?: ReactNode }) {
  return (
    <div className="mb-6 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
        {description && <p className="mt-1 text-sm text-muted">{description}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

export function Card({ title, action, children, className = '' }: { title?: ReactNode; action?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={`card p-5 ${className}`}>
      {(title || action) && (
        <header className="mb-4 flex items-center justify-between gap-2">
          {title && <h2 className="text-sm font-medium text-fg">{title}</h2>}
          {action}
        </header>
      )}
      {children}
    </section>
  );
}

export function StatCard({ label, value, icon: Icon, hint, accent = false }: { label: string; value: ReactNode; icon: LucideIcon; hint?: string; accent?: boolean }) {
  return (
    <motion.div
      initial={{ opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.25 }}
      className="card relative overflow-hidden p-4"
    >
      <div className="flex items-center justify-between">
        <span className="text-xs text-muted">{label}</span>
        <Icon className={`size-4 ${accent ? 'text-orange' : 'text-muted'}`} aria-hidden />
      </div>
      <div className={`mt-2 text-2xl font-semibold tabular-nums tracking-tight ${accent ? 'gradient-text' : ''}`}>{value}</div>
      {hint && <div className="mt-1 text-xs text-muted">{hint}</div>}
    </motion.div>
  );
}

export function Loader({ label = tr('Chargement…', 'Loading…') }: { label?: string }) {
  return (
    <div className="flex items-center justify-center gap-2 py-16 text-sm text-muted" role="status">
      <Loader2 className="size-4 animate-spin text-orange" aria-hidden />
      {label}
    </div>
  );
}

export function Skeleton({ className = '' }: { className?: string }) {
  return <div className={`animate-pulse rounded-lg bg-card ${className}`} />;
}

export function ErrorState({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <div className="card flex flex-col items-center gap-3 p-10 text-center" role="alert">
      <AlertCircle className="size-6 text-red" aria-hidden />
      <p className="text-sm">{message}</p>
      {onRetry && (
        <button className="btn" onClick={onRetry}>
          {tr('Réessayer', 'Retry')}
        </button>
      )}
    </div>
  );
}

export function EmptyState({ title, description, icon: Icon = Inbox, action }: { title: string; description?: string; icon?: LucideIcon; action?: ReactNode }) {
  return (
    <div className="card flex flex-col items-center gap-3 px-6 py-14 text-center">
      <div className="rounded-2xl border border-line bg-bg-2 p-3">
        <Icon className="size-6 text-orange" aria-hidden />
      </div>
      <h3 className="text-base font-medium">{title}</h3>
      {description && <p className="max-w-md text-sm text-muted">{description}</p>}
      {action && <div className="mt-2 flex flex-wrap justify-center gap-2">{action}</div>}
    </div>
  );
}

export function CategoryBadge({ category }: { category: EventCategory }) {
  const s = CATEGORY_STYLES[category];
  const Icon = s.icon;
  return (
    <span className="inline-flex items-center gap-1.5 rounded-full border border-line bg-bg-2 px-2 py-0.5 text-[11px] text-muted">
      <Icon className="size-3" style={{ color: s.color }} aria-hidden />
      {s.label}
    </span>
  );
}

export function StatusBadge({ status }: { status: EventStatus | 'unknown' }) {
  if (!status) return null;
  const map = {
    success: { label: tr('Réussi', 'Success'), cls: 'border-line text-fg' },
    error: { label: tr('Erreur', 'Error'), cls: 'border-red/40 text-red bg-red/5' },
    pending: { label: tr('Sans résultat', 'No result'), cls: 'border-line text-muted' },
    unknown: { label: tr('Inconnu', 'Unknown'), cls: 'border-line text-muted' },
  } as const;
  const s = map[status];
  return <span className={`inline-flex rounded-full border px-2 py-0.5 text-[11px] ${s.cls}`}>{s.label}</span>;
}

export function CopyButton({ text, label = tr('Copier', 'Copy') }: { text: string; label?: string }) {
  const [done, setDone] = useState(false);
  return (
    <button
      type="button"
      className="btn-ghost"
      aria-label={label}
      title={label}
      onClick={async (e) => {
        e.stopPropagation();
        try {
          await navigator.clipboard.writeText(text);
        } catch {
          const ta = document.createElement('textarea');
          ta.value = text;
          document.body.appendChild(ta);
          ta.select();
          document.execCommand('copy');
          ta.remove();
        }
        setDone(true);
        setTimeout(() => setDone(false), 1500);
      }}
    >
      {done ? <Check className="size-3.5 text-orange" aria-hidden /> : <Copy className="size-3.5" aria-hidden />}
      <span className="sr-only">{done ? tr('Copié', 'Copied') : label}</span>
    </button>
  );
}

export function Segmented<T extends string>({ value, options, onChange, label }: { value: T; options: { value: T; label: string }[]; onChange: (v: T) => void; label: string }) {
  return (
    <div role="radiogroup" aria-label={label} className="inline-flex rounded-lg border border-line bg-bg-2 p-0.5">
      {options.map((o) => (
        <button
          key={o.value}
          role="radio"
          aria-checked={value === o.value}
          onClick={() => onChange(o.value)}
          className={`rounded-md px-3 py-1 text-xs transition-colors ${value === o.value ? 'bg-card text-fg shadow-[inset_0_0_0_1px_#292929]' : 'text-muted hover:text-fg'}`}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}
