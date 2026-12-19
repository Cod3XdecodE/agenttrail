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
