import express, { type NextFunction, type Request, type Response } from 'express';
import { existsSync, promises as fs } from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import type { Store } from './services/store.js';
import { buildDemoFiles } from './services/demo.js';
import { previewRedactions, sessionBundle, statsCsv, toHtml, toMarkdown } from './services/export.js';
import { claudeSubagentFiles, discoverAll, localSources, PathError, readSessionFile, resolveLocalImport, safeResolve } from './services/discovery.js';
import type { DiscoveryResult, HealthInfo, ImportRecord } from '../shared/types.js';

export const APP_VERSION = '0.1.0';

class HttpError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

const ALLOWED_HOSTS = /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/i;

const periodSchema = z.enum(['24h', '7d', '30d', 'all']).default('7d');
const settingsSchema = z
  .object({
    claudeProjectsDir: z.string().max(1024).optional(),
    codexSessionsDir: z.string().max(1024).optional(),
    maxImportMb: z.number().int().min(1).max(500).optional(),
  })
  .strict();
const fileNameSchema = z
  .string()
  .max(255)
  .transform((s) => path.basename(s).replace(/[^\p{L}\p{N}._ -]/gu, '_') || 'fichier.jsonl');

function readBody(req: Request, maxBytes: number): Promise<string> {
  return new Promise((resolve, reject) => {
    const declared = Number(req.headers['content-length'] ?? 0);
    if (declared > maxBytes) {
      reject(new HttpError(413, `Fichier trop volumineux (limite : ${Math.round(maxBytes / 1048576)} Mo).`));
      req.resume();
      return;
    }
    const chunks: Buffer[] = [];
    let size = 0;
    req.on('data', (chunk: Buffer) => {
      size += chunk.length;
      if (size > maxBytes) {
        reject(new HttpError(413, `Fichier trop volumineux (limite : ${Math.round(maxBytes / 1048576)} Mo).`));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

function attachment(res: Response, fileName: string, type: string) {
  res.setHeader('Content-Type', type);
  res.setHeader('Content-Disposition', `attachment; filename="${fileName.replace(/[^A-Za-z0-9._-]/g, '_')}"`);
}

const qs = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, 200) : undefined);

export function createApp(store: Store, options: { clientDir?: string } = {}) {
  const app = express();
  app.disable('x-powered-by');
  app.set('query parser', 'simple');

  // Sécurité : uniquement accessible depuis la machine locale, en-têtes défensifs.
  app.use((req, res, next) => {
    const host = req.headers.host ?? '';
    if (!ALLOWED_HOSTS.test(host)) {
      res.status(403).json({ error: 'Hôte non autorisé. AgentTrail est accessible uniquement en local.' });
      return;
    }
    const origin = req.headers.origin;
    if (req.method !== 'GET' && req.method !== 'HEAD' && origin) {
      try {
        if (!ALLOWED_HOSTS.test(new URL(origin).host)) throw new Error();
      } catch {
        res.status(403).json({ error: 'Origine non autorisée.' });
        return;
      }
    }
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader(
      'Content-Security-Policy',
      "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; frame-ancestors 'none'",
    );
    next();
  });

  const api = express.Router();
  api.use(express.json({ limit: '1mb' }));

  api.get('/health', (_req, res) => {
    const sources = localSources(store.getSettings());
    const claude = sources[0]!;
    const info: HealthInfo = {
      ok: true,
      version: APP_VERSION,
      database: true,
      sessions: store.sessionCount(),
      localSourceAvailable: claude.available,
      localSourcePath: claude.directory,
      localSources: sources,
    };
    res.json(info);
  });

  // ── Statistiques
  api.get('/stats/overview', (_req, res) => res.json(store.overview()));
  api.get('/stats/analytics', (req, res) => {
    const period = periodSchema.parse(qs(req.query.period));
    res.json(store.analytics(period));
  });

  // ── Sessions & événements
  api.get('/sessions', (req, res) => res.json(store.listSessions({ q: qs(req.query.q) })));
  api.get('/sessions/:id', (req, res) => {
    const session = store.getSession(req.params.id);
    if (!session) throw new HttpError(404, 'Session introuvable.');
    res.json(session);
  });
  api.delete('/sessions/:id', (req, res) => {
    if (!store.deleteSession(req.params.id)) throw new HttpError(404, 'Session introuvable.');
    res.json({ ok: true });
  });
  api.get('/sessions/:id/events', (req, res) => {
    if (!store.getSession(req.params.id)) throw new HttpError(404, 'Session introuvable.');
    res.json(store.listEvents(req.params.id));
  });
  api.get('/sessions/:id/files', (req, res) => res.json(store.sessionFileActivities(req.params.id)));
  api.get('/events/:id', (req, res) => {
    const event = store.getEvent(req.params.id);
    if (!event) throw new HttpError(404, 'Événement introuvable.');
    res.json(event);
  });

  // ── Fichiers
  api.get('/files', (req, res) => {
    const operation = z.enum(['create', 'edit', 'delete']).optional().parse(qs(req.query.operation));
    res.json(store.listFiles({ operation, q: qs(req.query.q), sessionId: qs(req.query.sessionId) }));
  });
  api.get('/files/activities', (req, res) => {
    const p = z.string().min(1).max(4096).parse(req.query.path);
    res.json(store.fileActivities(p));
  });

  // ── Commandes
  api.get('/commands', (req, res) => {
    const q = z
      .object({
        q: z.string().max(200).optional(),
        sessionId: z.string().max(300).optional(),
        status: z.enum(['success', 'error', 'unknown']).optional(),
        limit: z.coerce.number().int().min(1).max(500).default(100),
        offset: z.coerce.number().int().min(0).default(0),
      })
      .parse({
        q: qs(req.query.q),
        sessionId: qs(req.query.sessionId),
        status: qs(req.query.status),
        limit: qs(req.query.limit),
        offset: qs(req.query.offset),
      });
    res.json(store.listCommands(q));
  });

  // ── Recherche globale
  api.get('/search', (req, res) => {
    const q = qs(req.query.q);
    if (!q || q.length < 2) {
      res.json({ query: q ?? '', sessions: [], messages: [], commands: [], files: [], events: [] });
      return;
    }
    res.json(store.search(q));
  });

  // ── Importation
  api.post('/import', async (req, res) => {
    const maxBytes = store.getSettings().maxImportMb * 1048576;
    const fileName = fileNameSchema.parse(String(req.headers['x-file-name'] ?? 'fichier.jsonl'));
    let decodedName = fileName;
    try {
      decodedName = fileNameSchema.parse(decodeURIComponent(String(req.headers['x-file-name'] ?? 'fichier.jsonl')));
    } catch {
      /* nom non décodable : version brute nettoyée */
    }
    const text = await readBody(req, maxBytes);
    if (text.includes('\0')) throw new HttpError(400, 'Fichier binaire refusé : un fichier texte JSONL est attendu.');
    const record = store.importText({ fileName: decodedName, text, source: 'upload' });
    res.status(record.status === 'failed' ? 422 : 200).json(record);
  });
  api.get('/imports', (_req, res) => res.json(store.listImports()));

  api.get('/discover', async (_req, res) => {
    const settings = store.getSettings();
    const ids = new Set(store.listSessions().map((s) => s.externalId));
    const result: DiscoveryResult = { sources: localSources(settings), files: await discoverAll(settings, ids) };
    res.json(result);
  });
  api.post('/discover/import', async (req, res) => {
    const { paths } = z.object({ paths: z.array(z.string().max(4096)).min(1).max(200) }).parse(req.body);
    const settings = store.getSettings();
    const maxBytes = settings.maxImportMb * 1048576;
    const results = [];
    for (const p of paths) {
      try {
        const { agent, real } = await resolveLocalImport(settings, p, maxBytes);
        const text = await readSessionFile(real, maxBytes);
        if (text.includes('\0')) throw new PathError('Fichier binaire refusé : un fichier texte JSONL est attendu.');
        const record: ImportRecord = store.importText({ fileName: path.basename(real).replace(/\.zst$/, ''), text, source: 'local' });
        // Claude Code : les transcriptions de sous-agents sont importées avec leur session.
        if (agent === 'claude-code' && record.status !== 'failed') {
          const root = path.dirname(path.dirname(real));
          let subagents = 0;
          for (const sub of await claudeSubagentFiles(real)) {
            try {
              const subReal = await safeResolve(root, sub, maxBytes);
              const r = store.importText({ fileName: path.basename(subReal), text: await fs.readFile(subReal, 'utf8'), source: 'local' });
              if (r.status === 'failed') continue;
              subagents++;
              record.eventsCount += r.eventsCount;
              record.newEventsCount += r.newEventsCount;
              if (record.status === 'duplicate' && r.newEventsCount > 0) record.status = 'success';
            } catch (err) {
              if (!(err instanceof PathError)) throw err;
            }
          }
          if (subagents) record.subagents = subagents;
        }
        results.push(record);
      } catch (err) {
        if (!(err instanceof PathError)) throw err;
        results.push({ fileName: path.basename(p), status: 'failed', error: err.message });
      }
    }
    res.json(results);
  });

  // ── Démonstration
  api.post('/demo', (_req, res) => {
    store.deleteDemo();
    const results = buildDemoFiles().map((f) => store.importText({ fileName: f.fileName, text: f.text, source: 'demo', isDemo: true }));
    res.json({ ok: true, sessions: results.reduce((n, r) => n + r.sessionsCount, 0) });
  });
  api.delete('/demo', (_req, res) => res.json({ ok: true, deleted: store.deleteDemo() }));

  // ── Paramètres & données
  api.get('/settings', (_req, res) => res.json(store.getSettings()));
  api.put('/settings', (req, res) => res.json(store.saveSettings(settingsSchema.parse(req.body))));
  api.delete('/data', (_req, res) => {
    store.deleteAll();
    res.json({ ok: true });
  });

  // ── Exportation (toujours masquée)
  api.get('/export/stats.csv', (_req, res) => {
    attachment(res, `agenttrail-statistiques-${new Date().toISOString().slice(0, 10)}.csv`, 'text/csv; charset=utf-8');
    res.send(statsCsv(store));
  });
  api.get('/export/:id/preview', (req, res) => {
    const findings = previewRedactions(store, req.params.id);
    if (!findings) throw new HttpError(404, 'Session introuvable.');
    res.json(findings);
  });
  api.get('/export/:id/:format', (req, res) => {
    const format = z.enum(['json', 'html', 'md']).parse(req.params.format);
    const bundle = sessionBundle(store, req.params.id);
    if (!bundle) throw new HttpError(404, 'Session introuvable.');
    const base = `agenttrail-${bundle.session.externalId.slice(0, 12)}`;
    if (format === 'json') {
      attachment(res, `${base}.json`, 'application/json; charset=utf-8');
      res.send(JSON.stringify(bundle, null, 2));
    } else if (format === 'md') {
      attachment(res, `${base}.md`, 'text/markdown; charset=utf-8');
      res.send(toMarkdown(bundle));
    } else {
      attachment(res, `${base}.html`, 'text/html; charset=utf-8');
      res.send(toHtml(bundle));
    }
  });

  api.use((_req, _res, next) => next(new HttpError(404, 'Route API introuvable.')));
  app.use('/api', api);

  // ── Interface compilée
  const clientDir = options.clientDir;
  if (clientDir && existsSync(path.join(clientDir, 'index.html'))) {
    app.use(express.static(clientDir, { index: false, maxAge: '1h' }));
    app.get(/.*/, (_req, res) => res.sendFile(path.join(clientDir, 'index.html')));
  }

  // ── Gestion des erreurs
  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (err instanceof HttpError) {
      res.status(err.status).json({ error: err.message });
    } else if (err instanceof z.ZodError) {
      res.status(400).json({ error: 'Paramètres invalides.', details: err.issues.map((i) => `${i.path.join('.')} : ${i.message}`) });
    } else if (err instanceof SyntaxError && 'body' in err) {
      res.status(400).json({ error: 'Corps de requête JSON invalide.' });
    } else if (typeof err === 'object' && err !== null && 'type' in err && (err as { type: string }).type === 'entity.too.large') {
      res.status(413).json({ error: 'Requête trop volumineuse.' });
    } else {
      console.error(err);
      res.status(500).json({ error: 'Erreur interne du serveur.' });
    }
  });

  return app;
}
