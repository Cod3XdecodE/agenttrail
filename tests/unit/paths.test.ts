import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApp } from '../../server/app';
import { openDatabase } from '../../server/db/client';
import { Store } from '../../server/services/store';
import { defaultDbPath } from '../../server/paths';

describe('emplacement de la base par défaut', () => {
  it('reste dans data/ pour un dépôt cloné', () => {
    expect(defaultDbPath('/home/u/agenttrail', {}, 'linux', '/home/u')).toBe('/home/u/agenttrail/data/agenttrail.sqlite');
  });

  it('sort du dossier du paquet quand il est installé par npm ou npx', () => {
    const root = '/home/u/.npm/_npx/ab12/node_modules/agenttrail-local';
    expect(defaultDbPath(root, {}, 'linux', '/home/u')).toBe('/home/u/.local/share/agenttrail-local/agenttrail.sqlite');
    expect(defaultDbPath(root, { XDG_DATA_HOME: '/d' }, 'linux', '/home/u')).toBe('/d/agenttrail-local/agenttrail.sqlite');
    expect(defaultDbPath(root, {}, 'darwin', '/Users/u')).toBe('/Users/u/Library/Application Support/agenttrail-local/agenttrail.sqlite');
  });
});

it("sert l'interface depuis un dossier caché, comme le cache de npx (~/.npm)", async () => {
  const tmp = mkdtempSync(path.join(os.tmpdir(), 'agenttrail-'));
  try {
    const clientDir = path.join(tmp, '.npm', 'client');
    mkdirSync(clientDir, { recursive: true });
    writeFileSync(path.join(clientDir, 'index.html'), '<title>AgentTrail</title>');
    const app = createApp(new Store(openDatabase(':memory:')), { clientDir });
    for (const url of ['/', '/sessions']) {
      const res = await request(app).get(url).set('Host', 'localhost');
      expect(res.status, url).toBe(200);
      expect(res.text).toContain('AgentTrail');
    }
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
});
