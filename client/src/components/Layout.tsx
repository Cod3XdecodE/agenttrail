import { AnimatePresence, motion } from 'framer-motion';
import { Activity, BarChart3, FileCode2, GitCompareArrows, History, Languages, LayoutDashboard, Mail, Menu, Settings, TerminalSquare, Upload, X, Layers } from 'lucide-react';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { HealthInfo } from '../../../shared/types';
import { useApi, useDataVersion } from '../hooks/useApi';
import { Link, useRouter } from '../lib/router';
import { GlobalSearch } from './GlobalSearch';
import { lang, setLang, tr } from '../lib/i18n';

export const NAV = [
  { to: '/', label: tr("Vue d'ensemble", 'Overview'), icon: LayoutDashboard },
  { to: '/sessions', label: 'Sessions', icon: Layers },
  { to: '/chronologie', label: tr('Chronologie', 'Timeline'), icon: History },
  { to: '/fichiers', label: tr('Activité des fichiers', 'File activity'), icon: FileCode2 },
  { to: '/commandes', label: tr('Commandes', 'Commands'), icon: TerminalSquare },
  { to: '/analyses', label: tr('Analyses', 'Analytics'), icon: BarChart3 },
  { to: '/comparer', label: tr('Comparer', 'Compare'), icon: GitCompareArrows },
  { to: '/parametres', label: tr('Paramètres', 'Settings'), icon: Settings },
] as const;

function Logo() {
  return (
    <div className="flex items-center gap-2.5 px-2">
      <svg viewBox="0 0 32 32" className="size-8" aria-hidden>
        <defs>
          <linearGradient id="logo-g" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" stopColor="#FF3434" />
            <stop offset="1" stopColor="#FF7138" />
          </linearGradient>
        </defs>
        <rect width="32" height="32" rx="9" fill="#171717" stroke="#292929" />
        <path d="M7 22c4 0 5-12 9-12s5 8 9 8" fill="none" stroke="url(#logo-g)" strokeWidth="2.6" strokeLinecap="round" />
        <circle cx="7" cy="22" r="2.2" fill="#FF3434" />
        <circle cx="25" cy="18" r="2.2" fill="#FF7138" />
      </svg>
      <div className="leading-tight">
        <div className="text-[15px] font-semibold tracking-tight">AgentTrail</div>
        <div className="text-[11px] text-muted">{tr('Analyse d’agents IA', 'AI agent analytics')}</div>
      </div>
    </div>
  );
}

function NavLinks({ onNavigate }: { onNavigate?: () => void }) {
  const { path } = useRouter();
  return (
    <nav aria-label={tr('Navigation principale', 'Main navigation')} className="flex flex-col gap-0.5">
      {NAV.map(({ to, label, icon: Icon }) => {
        const active = to === '/' ? path === '/' : path.startsWith(to);
        return (
          <Link
            key={to}
            to={to}
            onClick={onNavigate}
            aria-current={active ? 'page' : undefined}
            className={`group relative flex items-center gap-3 rounded-lg px-3 py-2 text-sm transition-colors ${
              active ? 'bg-card text-fg' : 'text-muted hover:bg-card/60 hover:text-fg'
            }`}
          >
            {active && <motion.span layoutId="nav-indicator" className="absolute inset-y-1.5 left-0 w-[2px] rounded-full bg-gradient-to-b from-red to-orange" />}
            <Icon className={`size-4 ${active ? 'text-orange' : ''}`} aria-hidden />
            {label}
          </Link>
        );
      })}
    </nav>
  );
}

function DataStatus() {
  const { data, error, reload } = useApi<HealthInfo>('/health');
  const { bump } = useDataVersion();
  const ok = data?.ok && !error;
  const watch = data?.watch;

  // Surveillance active : on interroge le serveur au rythme de ses vérifications et on
  // rafraîchit toutes les vues dès qu'un fichier a été importé automatiquement.
  useEffect(() => {
    if (!watch?.enabled) return;
    const id = window.setInterval(reload, Math.max(5, watch.intervalSeconds) * 1000);
    return () => window.clearInterval(id);
  }, [watch?.enabled, watch?.intervalSeconds, reload]);
  const seen = useRef<number | null>(null);
  useEffect(() => {
    if (watch === undefined) return;
    if (seen.current !== null && watch.importedFiles > seen.current) bump();
    seen.current = watch.importedFiles;
  }, [watch, bump]);

  return (
    <div className="rounded-xl border border-line bg-bg-2 p-3 text-xs">
      <div className="flex items-center gap-2">
        <span className={`relative flex size-2 ${ok ? '' : 'opacity-60'}`}>
          {ok && <span className="absolute inline-flex size-full animate-ping rounded-full bg-orange/60" />}
          <span className={`relative inline-flex size-2 rounded-full ${ok ? 'bg-orange' : 'bg-red'}`} />
        </span>
        <span className="font-medium">{error ? tr('Serveur injoignable', 'Server unreachable') : ok ? tr('Données locales disponibles', 'Local data available') : tr('Connexion…', 'Connecting…')}</span>
      </div>
      {data && (
        <p className="mt-1.5 text-muted">
          {data.sessions} session{data.sessions > 1 ? 's' : ''} · {tr('base SQLite locale', 'local SQLite database')}
          {(data.localSources ?? []).map((src) => (
            <span key={src.agent} className="block">
              {src.label}{tr(' :', ':')} {src.available ? tr('détectées', 'detected') : src.directory ? tr('dossier introuvable', 'folder not found') : tr('non configuré', 'not configured')}
            </span>
          ))}
          {watch?.enabled && (
            <span className="mt-1 block" title={watch.lastError ?? undefined}>
              {tr('Surveillance active', 'Watching folders')}{watch.importedFiles > 0 && ` · ${watch.importedFiles} ${tr('import', 'auto-import')}${watch.importedFiles > 1 ? 's' : ''}${tr(' auto.', '')}`}
              {watch.lastError && <span className="text-red"> · {tr('erreur', 'error')}</span>}
            </span>
          )}
        </p>
      )}
    </div>
  );
}

const AUTHOR_GITHUB = 'https://github.com/Cod3XdecodE';
const AUTHOR_EMAIL = 'Cod3XdecodE@protonmail.com';

/** Logo GitHub (marque officielle), intégré en SVG : aucune requête externe. */
function GitHubMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 16 16" fill="currentColor" className={className} aria-hidden>
      <path d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27.68 0 1.36.09 2 .27 1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.013 8.013 0 0016 8c0-4.42-3.58-8-8-8z" />
    </svg>
  );
}

function AuthorLinks() {
  return (
    <div className="flex items-center gap-1 px-1 text-[11px] text-muted" aria-label={tr('Auteur', 'Author')}>
      <a
        href={AUTHOR_GITHUB}
        target="_blank"
        rel="noopener noreferrer"
        className="flex items-center gap-1.5 rounded-md px-1.5 py-1 hover:bg-card hover:text-fg"
        title={tr('Profil GitHub de Cod3XdecodE', 'Cod3XdecodE on GitHub')}
      >
        <GitHubMark className="size-3.5" /> Cod3XdecodE
      </a>
      <a
        href={`mailto:${AUTHOR_EMAIL}`}
        className="flex items-center gap-1.5 rounded-md px-1.5 py-1 hover:bg-card hover:text-fg"
        title={AUTHOR_EMAIL}
        aria-label={`${tr('Écrire à', 'Email')} ${AUTHOR_EMAIL}`}
      >
        <Mail className="size-3.5" aria-hidden /> Contact
      </a>
    </div>
  );
}

export function Layout({ children, onImport }: { children: ReactNode; onImport: () => void }) {
  const [mobileOpen, setMobileOpen] = useState(false);
  const { path } = useRouter();
  useEffect(() => setMobileOpen(false), [path]);

  const sidebar = (
    <div className="flex h-full flex-col gap-6 p-4">
      <Logo />
      <button className="btn-primary w-full" onClick={onImport}>
        <Upload className="size-4" aria-hidden /> {tr('Importer des sessions', 'Import sessions')}
      </button>
      <NavLinks onNavigate={() => setMobileOpen(false)} />
      <div className="mt-auto space-y-3">
        <DataStatus />
        <p className="flex items-center gap-1.5 px-1 text-[11px] text-muted">
          <Activity className="size-3" aria-hidden /> {tr('100 % local · aucune télémétrie', '100% local · no telemetry')}
        </p>
        <AuthorLinks />
        <button className="btn-ghost w-full justify-center text-xs" lang={lang === 'fr' ? 'en' : 'fr'} onClick={() => setLang(lang === 'fr' ? 'en' : 'fr')}>
          <Languages className="size-3.5" aria-hidden /> {lang === 'fr' ? 'English' : 'Français'}
        </button>
      </div>
    </div>
  );

  return (
    <div className="flex min-h-full">
      <aside className="sticky top-0 hidden h-screen w-64 shrink-0 border-r border-line bg-bg-2/60 lg:block">{sidebar}</aside>

      <AnimatePresence>
        {mobileOpen && (
          <>
            <motion.div className="fixed inset-0 z-40 bg-black/60 lg:hidden" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={() => setMobileOpen(false)} />
            <motion.aside
              className="fixed inset-y-0 left-0 z-50 w-72 border-r border-line bg-bg-2 lg:hidden"
              initial={{ x: -300 }}
              animate={{ x: 0 }}
              exit={{ x: -300 }}
              transition={{ type: 'tween', duration: 0.2 }}
            >
              <button className="btn-ghost absolute right-3 top-4" onClick={() => setMobileOpen(false)} aria-label={tr('Fermer le menu', 'Close menu')}>
                <X className="size-4" />
              </button>
              {sidebar}
            </motion.aside>
          </>
        )}
      </AnimatePresence>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 flex items-center gap-3 border-b border-line bg-bg/85 px-4 py-3 backdrop-blur lg:px-8">
          <button className="btn-ghost lg:hidden" onClick={() => setMobileOpen(true)} aria-label={tr('Ouvrir le menu', 'Open menu')}>
            <Menu className="size-5" />
          </button>
          <GlobalSearch />
          <button className="btn hidden sm:inline-flex lg:hidden" onClick={onImport}>
            <Upload className="size-4" aria-hidden /> {tr('Importer', 'Import')}
          </button>
        </header>
        <main className="mx-auto w-full max-w-[1400px] flex-1 px-4 py-6 lg:px-8 lg:py-8">{children}</main>
      </div>
    </div>
  );
}
