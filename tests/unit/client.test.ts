import { chmodSync, mkdtempSync, rmSync, statSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { openDatabase } from '../../server/db/client';

const mode = (file: string) => statSync(file).mode & 0o777;

describe.skipIf(process.platform === 'win32')('droits de la base SQLite', () => {
  let dir: string;
  beforeEach(() => {
    dir = mkdtempSync(path.join(os.tmpdir(), 'agenttrail-droits-'));
  });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  it('crée une base et un dossier réservés à l’utilisateur', () => {
    const file = path.join(dir, 'data', 'base.sqlite');
    const db = openDatabase(file);
    expect(mode(path.dirname(file))).toBe(0o700);
    for (const suffix of ['', '-wal', '-shm']) expect(mode(file + suffix)).toBe(0o600);
    db.$client.close();
  });

  it('restreint une base existante sans toucher au dossier', () => {
    const file = path.join(dir, 'base.sqlite');
    writeFileSync(file, '');
    chmodSync(file, 0o644);
    chmodSync(dir, 0o755);
    const db = openDatabase(file);
    expect(mode(file)).toBe(0o600);
    expect(mode(dir)).toBe(0o755);
    db.$client.close();
  });
});
