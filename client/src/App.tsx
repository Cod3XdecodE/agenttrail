import { AnimatePresence, motion } from 'framer-motion';
import { lazy, Suspense, useCallback, useMemo, useState } from 'react';
import { Layout } from './components/Layout';
import { ImportDialog } from './components/ImportDialog';
import { DataVersionContext } from './hooks/useApi';
import { RouterProvider, useRouter } from './lib/router';
const AnalyticsPage = lazy(() => import('./pages/Analytics').then((m) => ({ default: m.AnalyticsPage })));
const ComparePage = lazy(() => import('./pages/Compare').then((m) => ({ default: m.ComparePage })));
const CommandsPage = lazy(() => import('./pages/Commands').then((m) => ({ default: m.CommandsPage })));
const FilesPage = lazy(() => import('./pages/Files').then((m) => ({ default: m.FilesPage })));
const OverviewPage = lazy(() => import('./pages/Overview').then((m) => ({ default: m.OverviewPage })));
const SessionsPage = lazy(() => import('./pages/Sessions').then((m) => ({ default: m.SessionsPage })));
const SettingsPage = lazy(() => import('./pages/Settings').then((m) => ({ default: m.SettingsPage })));
const TimelinePage = lazy(() => import('./pages/Timeline').then((m) => ({ default: m.TimelinePage })));
import { EmptyState, Loader } from './components/ui';
import { Link } from './lib/router';
import { tr } from './lib/i18n';

function Pages({ onImport }: { onImport: () => void }) {
  const { path } = useRouter();
  let page;
  if (path === '/') page = <OverviewPage onImport={onImport} />;
  else if (path.startsWith('/sessions')) page = <SessionsPage onImport={onImport} />;
  else if (path.startsWith('/chronologie')) page = <TimelinePage />;
  else if (path.startsWith('/fichiers')) page = <FilesPage />;
  else if (path.startsWith('/commandes')) page = <CommandsPage />;
  else if (path.startsWith('/analyses')) page = <AnalyticsPage />;
  else if (path.startsWith('/comparer')) page = <ComparePage />;
  else if (path.startsWith('/parametres')) page = <SettingsPage />;
  else page = <EmptyState title={tr('Page introuvable', 'Page not found')} description={tr('Cette adresse ne correspond à aucune rubrique.', 'This address does not match any page.')} action={<Link to="/" className="btn">{tr('Retour à l’accueil', 'Back to home')}</Link>} />;

  return (
    <AnimatePresence mode="wait">
      <motion.div key={path} initial={{ opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} transition={{ duration: 0.15 }}>
        <Suspense fallback={<Loader />}>{page}</Suspense>
      </motion.div>
    </AnimatePresence>
  );
}

export function App() {
  const [version, setVersion] = useState(0);
  const [importOpen, setImportOpen] = useState(false);
  const bump = useCallback(() => setVersion((v) => v + 1), []);
  const ctx = useMemo(() => ({ version, bump }), [version, bump]);
  const openImport = useCallback(() => setImportOpen(true), []);

  return (
    <DataVersionContext.Provider value={ctx}>
      <RouterProvider>
        <Layout onImport={openImport}>
          <Pages onImport={openImport} />
        </Layout>
        <ImportDialog open={importOpen} onClose={() => setImportOpen(false)} />
      </RouterProvider>
    </DataVersionContext.Provider>
  );
}
