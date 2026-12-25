import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { englishPayload, toEnglish } from '../../shared/i18n';
import { openDatabase } from '../../server/db/client';
import { buildDemoFiles } from '../../server/services/demo';
import { sessionBundle, statsCsv, toHtml, toMarkdown } from '../../server/services/export';
import { Store } from '../../server/services/store';

const read = (p: string) => readFileSync(new URL(`../../${p}`, import.meta.url), 'utf8');
const FRENCH = /[éèêàçùôîÉÈÀœ«»]| (?:de|du|des|le|la|les|un|une|sur|pour|par|dans) /;

describe('traduction anglaise', () => {
  it('couvre chaque message rédigé par le serveur', () => {
    const files = ['server/app.ts', ...readdirSync(new URL('../../server/services', import.meta.url)).map((f) => `server/services/${f}`), ...readdirSync(new URL('../../server/parsers', import.meta.url)).map((f) => `server/parsers/${f}`)];
    const patterns = [
      /(?:HttpError\(\d+, |PathError\(|ParseError\(\s*|message: |label: |error: )('(?:[^'\\]|\\.)*'|"(?:[^"\\]|\\.)*"|`[^`]*`)/g,
      /push\((?:i|0), '(?!user_message|assistant_message|command)\w+', ('(?:[^'\\]|\\.)*'|"(?:[^"\\]|\\.)*"|`[^`]*`)/g,
    ];
    const missing: string[] = [];
    let checked = 0;
    for (const file of files)
      for (const re of patterns)
        for (const m of read(file).matchAll(re)) {
          // Les expressions interpolées deviennent « 1 », valable pour un nombre comme pour un texte.
          const text = m[1]!.slice(1, -1).replace(/\$\{(?:[^{}]|\{[^{}]*\})*\}/g, '1');
          if (!FRENCH.test(text)) continue;
          checked++;
          if (toEnglish(text) === text || FRENCH.test(toEnglish(text))) missing.push(`${file} : ${text}`);
        }
    expect(missing).toEqual([]);
    expect(checked).toBeGreaterThan(40);
  });

  it('traduit les résumés du serveur sans toucher au contenu importé', () => {
    const store = new Store(openDatabase(':memory:'));
    for (const f of ['claude-code-sample.jsonl', 'claude-code-subagent.jsonl', 'codex-sample.jsonl', 'aider-sample.chat.history.md', 'aider-real.chat.history.md'])
      expect(store.importText({ fileName: f, text: read(`tests/fixtures/${f}`), source: 'upload' }).status).not.toBe('failed');
    for (const s of store.listSessions()) {
      const before = store.listEvents(s.id);
      const after = englishPayload(before);
      after.forEach((e, i) => {
        if (['user_message', 'assistant_message', 'command'].includes(e.category)) expect(e.summary).toBe(before[i]!.summary);
        else expect(e.summary).not.toMatch(/^(?:Écriture|Création|Modification|Réécriture|Suppression|Correctif|Commande|Consigne|Résultat|Contexte|Tour) | terminé$| : /);
      });
    }
  });

  it('ne traduit que les champs du serveur', () => {
    expect(englishPayload({ category: 'user_message', summary: 'Modification de a.ts' }).summary).toBe('Modification de a.ts');
    expect(englishPayload({ category: 'file_edit', summary: 'Modification de a.ts' }).summary).toBe('Edited a.ts');
    expect(englishPayload({ label: 'Mot de passe', commands: 3 }).label).toBe('Mot de passe'); // titre de session
    expect(englishPayload({ label: 'Mot de passe', occurrences: 1 }).label).toBe('Password');
    expect(englishPayload({ error: 'Session introuvable.' })).toEqual({ error: 'Session not found.' });
  });

  it('charge et exporte la démonstration entièrement en anglais', () => {
    const store = new Store(openDatabase(':memory:'));
    for (const f of buildDemoFiles(new Date(), 'en')) store.importText({ ...f, source: 'demo', isDemo: true });
    for (const s of store.listSessions()) {
      const bundle = sessionBundle(store, s.id, 'en')!;
      for (const out of [toMarkdown(bundle, 'en'), toHtml(bundle, 'en'), JSON.stringify(bundle)]) expect(FRENCH.exec(out)?.[0]).toBeUndefined();
    }
    expect(statsCsv(store, 'en')).toContain('id,title,agent');
  });

  it('masque les secrets dans les exports anglais', () => {
    const store = new Store(openDatabase(':memory:'));
    store.importText({ fileName: 'r.jsonl', text: read('tests/fixtures/codex-sample.jsonl'), source: 'upload' });
    const out = JSON.stringify(sessionBundle(store, store.listSessions()[0]!.id, 'en'));
    expect(out).toContain('[REDACTED]');
    expect(out).not.toContain('MASQUÉ');
    expect(out).not.toContain('Exemple-Fictif-2026');
  });
});
