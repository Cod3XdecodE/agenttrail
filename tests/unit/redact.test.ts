import { describe, expect, it } from 'vitest';
import { redactText, redactValue, scanForSecrets } from '../../server/services/redact';

describe('masquage des secrets', () => {
  const cases: [string, string, string][] = [
    ['Anthropic', 'clé sk-ant-api03-ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789 ici', 'sk-ant-api03'],
    ['OpenAI', 'OPENAI=sk-proj-abcdefghijklmnopqrstuvwxyz123456', 'sk-proj-abc'],
    ['AWS', 'AKIAIOSFODNN7EXAMPLE', 'AKIAIOSFODNN7EXAMPLE'],
    ['AWS secret', 'aws_secret_access_key = wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY', 'wJalrXUtnFEMI'],
    ['GitHub', 'token ghp_abcdefghijklmnopqrstuvwxyz0123456789AB', 'ghp_abc'],
    ['Slack', 'xoxb-123456789012-abcdefghij', 'xoxb-1234'],
    ['Google', 'AIzaSyA1234567890abcdefghijklmnopqrstuv', 'AIzaSyA'],
    ['JWT', 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.dozjgNryP4J3jVmNHl0w5N_XgL0n3I9PlFUP0THsR8U', 'eyJhbGciOiJIUzI1NiJ9'],
    ['Bearer', 'Authorization: Bearer abcdef1234567890abcdef', 'abcdef1234567890abcdef'],
    ['URL', 'postgres://admin:SuperSecret42@db.local/app', 'SuperSecret42'],
    ['mot de passe', 'password=hunter2hunter2', 'hunter2hunter2'],
    ['générique', 'API_KEY="abcd1234efgh5678ijkl"', 'abcd1234efgh5678ijkl'],
  ];

  it.each(cases)('masque : %s', (_, input, secret) => {
    const out = redactText(input);
    expect(out).not.toContain(secret);
    expect(out).toContain('[MASQUÉ]');
  });

  const S = 'Hunter2xyz';
  const leaks: [string, string][] = [
    ['variable préfixée', `DB_PASSWORD=${S}`],
    ['variable préfixée YAML', `POSTGRES_PASSWORD: ${S}`],
    ['variable collée', `PGPASSWORD=${S} psql`],
    ['MYSQL_PWD', `MYSQL_PWD=${S}`],
    ['camelCase', `dbPassword = '${S}'`],
    ['JSON', `{"password": "${S}"}`],
    ['JSON échappé', `curl -d "{\\"password\\":\\"${S}\\"}"`],
    ['guillemets et espaces', `password="mon ${S} long"`],
    ['guillemet échappé', `{"password": "abcd\\"${S}"}`],
    ['mysql -p', `mysql -u root -p${S} base`],
    ['mysqldump -p', `mysqldump -p'${S}' base`],
    ['sshpass', `sshpass -p ${S} ssh a@b`],
    ['curl -u', `curl -u bob:${S} https://exemple.fr`],
    ['curl --user', `curl -s "https://exemple.fr?a=1&b=2" --user "bob:${S}"`],
    ['option longue', `outil --password ${S}`],
    ['option préfixée', `outil --db-password "${S}"`],
    ['URL sans utilisateur', `redis://:${S}@localhost`],
  ];
  it.each(leaks)('masque : %s', (_, input) => {
    const out = redactText(input);
    expect(out).not.toContain(S);
    expect(out).toContain('[MASQUÉ]');
  });

  it('masque les clés API en JSON et les tokens Hugging Face', () => {
    expect(redactText('{"api_key": "abcdef1234567890"}')).toBe('{"api_key": "[MASQUÉ]"}');
    expect(redactText(`hf_${'a'.repeat(34)}`)).toBe('[MASQUÉ]');
  });

  it("masque le mot de passe et non l'identifiant quand ils sont identiques", () => {
    expect(redactText('postgres://admin:admin@db/x')).toBe('postgres://admin:[MASQUÉ]@db/x');
    expect(redactText('password=password')).toBe('password=[MASQUÉ]');
  });

  it('masque les champs sensibles des paramètres, sans toucher aux compteurs', () => {
    const value = { input: { password: S, apiKey: 'court', user: 'bob' }, tokens: { input: 12 }, input_tokens: 42 };
    expect(redactValue(value)).toEqual({ input: { password: '[MASQUÉ]', apiKey: '[MASQUÉ]', user: 'bob' }, tokens: { input: 12 }, input_tokens: 42 });
    expect(scanForSecrets(value).map((f) => f.type)).toEqual(['sensitive_field', 'sensitive_field']);
  });

  it.each([
    'mysql -u root -P 3306 base',
    'curl -s https://exemple.fr/page:8080',
    'ssh -p 2222 bob@serveur',
    'mkdir -p dossier/secret && ls',
    'outil --password --verbose',
    'Le mot de passe est demandé au démarrage',
    'input_tokens: 1234, output_tokens: 5678',
  ])('laisse intact : %s', (text) => {
    expect(redactText(text)).toBe(text);
  });

  it('reste rapide sur de longues lignes', () => {
    const start = performance.now();
    for (const unit of ['a', 'a-', 'password', 'mysql ', 'curl -u ', 'token="', 'password="\\']) redactText(unit.repeat(Math.ceil(200_000 / unit.length)));
    expect(performance.now() - start).toBeLessThan(5000);
  });

  it('masque les clés privées complètes', () => {
    const key = '-----BEGIN RSA PRIVATE KEY-----\nMIIEowIBAAKCAQEA\nabc\n-----END RSA PRIVATE KEY-----';
    expect(redactText(`avant\n${key}\naprès`)).toBe('avant\n[MASQUÉ]\naprès');
  });

  it('laisse le texte ordinaire intact', () => {
    const text = 'npm run build && git commit -m "fix: token parsing"';
    expect(redactText(text)).toBe(text);
  });

  it('parcourt récursivement les objets', () => {
    const value = { a: ['ok', { b: 'ghp_abcdefghijklmnopqrstuvwxyz0123456789AB' }], n: 3 };
    expect(JSON.stringify(redactValue(value))).not.toContain('ghp_');
    expect(redactValue(value).n).toBe(3);
  });

  it('liste les éléments masqués sans les révéler', () => {
    const findings = scanForSecrets({ x: 'AKIAIOSFODNN7EXAMPLE et AKIAIOSFODNN7EXAMPLE' });
    expect(findings).toHaveLength(1);
    expect(findings[0]!.occurrences).toBe(2);
    expect(findings[0]!.preview).not.toBe('AKIAIOSFODNN7EXAMPLE');
    expect(findings[0]!.label).toBe("Identifiant d'accès AWS");
  });
});
