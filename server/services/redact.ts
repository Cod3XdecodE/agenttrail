/**
 * Détection et masquage des informations sensibles avant exportation.
 * Les données stockées localement ne sont pas modifiées : seul le contenu exporté est masqué.
 */
import type { RedactionFinding } from '../../shared/types.js';

interface Rule {
  type: string;
  label: string;
  pattern: RegExp;
  /** Groupe capturant le secret lui-même (0 = correspondance entière). */
  group?: number;
}

const RULES: Rule[] = [
  { type: 'private_key', label: 'Clé privée', pattern: /-----BEGIN (?:[A-Z0-9]+ )*PRIVATE KEY-----[\s\S]*?-----END (?:[A-Z0-9]+ )*PRIVATE KEY-----/g },
  { type: 'anthropic_key', label: 'Clé API Anthropic', pattern: /\bsk-ant-[A-Za-z0-9_-]{20,}/g },
  { type: 'openai_key', label: 'Clé API OpenAI', pattern: /\bsk-(?:proj-|svcacct-)?[A-Za-z0-9_-]{20,}/g },
  { type: 'aws_access_key', label: "Identifiant d'accès AWS", pattern: /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/g },
  {
    type: 'aws_secret',
    label: 'Clé secrète AWS',
    pattern: /\baws_secret_access_key\s*[=:]\s*["']?([A-Za-z0-9/+=]{40})["']?/gi,
    group: 1,
  },
  { type: 'github_token', label: 'Token GitHub', pattern: /\b(?:gh[pousr]_[A-Za-z0-9]{36,}|github_pat_[A-Za-z0-9_]{40,})\b/g },
  { type: 'gitlab_token', label: 'Token GitLab', pattern: /\bglpat-[A-Za-z0-9_-]{20,}\b/g },
  { type: 'slack_token', label: 'Token Slack', pattern: /\bxox[abposr]-[A-Za-z0-9-]{10,}\b/g },
  { type: 'google_api_key', label: 'Clé API Google', pattern: /\bAIza[0-9A-Za-z_-]{35}\b/g },
  { type: 'stripe_key', label: 'Clé Stripe', pattern: /\b(?:sk|rk)_(?:live|test)_[A-Za-z0-9]{16,}\b/g },
  { type: 'npm_token', label: 'Token npm', pattern: /\bnpm_[A-Za-z0-9]{36}\b/g },
  { type: 'jwt', label: 'Jeton JWT', pattern: /\beyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b/g },
  { type: 'bearer', label: "En-tête d'authentification", pattern: /\b(?:Bearer|Basic)\s+([A-Za-z0-9._~+/=-]{16,})/g, group: 1 },
  { type: 'url_credentials', label: "Identifiants dans une URL", pattern: /\b[a-z][a-z0-9+.-]*:\/\/[^\s:/@]+:([^\s@/]+)@/gi, group: 1 },
  {
    type: 'password',
    label: 'Mot de passe',
    pattern: /\b(?:password|passwd|pwd|mot_de_passe|mdp)\b\s*[=:]\s*["']?([^\s"'`,;]{4,})/gi,
    group: 1,
  },
  {
    type: 'generic_secret',
    label: 'Secret ou token',
    pattern: /\b[A-Za-z0-9_]*(?:api[_-]?key|secret|token|access[_-]?key|client[_-]?secret)[A-Za-z0-9_]*\b\s*[=:]\s*["']?([A-Za-z0-9._\-/+=]{12,})/gi,
    group: 1,
  },
];

const MASK = '[MASQUÉ]';

function preview(secret: string): string {
  if (secret.length <= 8) return '•'.repeat(secret.length);
  return `${secret.slice(0, 4)}${'•'.repeat(Math.min(12, secret.length - 6))}${secret.slice(-2)}`;
}

/** Remplace tous les secrets détectés dans un texte. */
export function redactText(text: string, findings?: Map<string, RedactionFinding>): string {
  let out = text;
  for (const rule of RULES) {
    rule.pattern.lastIndex = 0;
    out = out.replace(rule.pattern, (match: string, ...args: unknown[]) => {
      const secret = rule.group ? (args[rule.group - 1] as string | undefined) : match;
      if (!secret || secret === MASK || secret.includes(MASK)) return match;
      if (findings) {
        const key = `${rule.type}:${secret}`;
        const f = findings.get(key);
        if (f) f.occurrences++;
        else findings.set(key, { type: rule.type, label: rule.label, preview: preview(secret), occurrences: 1 });
      }
      return rule.group ? match.replace(secret, MASK) : MASK;
    });
  }
  return out;
}

/** Applique le masquage récursivement à une valeur JSON. */
export function redactValue<T>(value: T, findings?: Map<string, RedactionFinding>): T {
  if (typeof value === 'string') return redactText(value, findings) as T;
  if (Array.isArray(value)) return value.map((v) => redactValue(v, findings)) as T;
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value)) out[k] = redactValue(v, findings);
    return out as T;
  }
  return value;
}

/** Liste les éléments qui seront masqués, sans renvoyer les secrets en clair. */
export function scanForSecrets(value: unknown): RedactionFinding[] {
  const findings = new Map<string, RedactionFinding>();
  redactValue(value, findings);
  return [...findings.values()].sort((a, b) => a.label.localeCompare(b.label, 'fr'));
}
