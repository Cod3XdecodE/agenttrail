/**
 * Version anglaise des textes produits par le serveur.
 *
 * Les événements sont enregistrés avec un résumé en français. Ils sont traduits à l'affichage et
 * à l'export, jamais en base : les bases existantes fonctionnent sans migration ni réimport.
 * Un texte non reconnu est renvoyé tel quel.
 */
import { CATEGORY_LABELS, type EventCategory, type FileOperation, type Period } from './types.js';

export type Lang = 'fr' | 'en';

export const CATEGORY_LABELS_EN: Record<EventCategory, string> = {
  user_message: 'User message',
  assistant_message: 'Assistant reply',
  tool_call: 'Tool call',
  command: 'Command run',
  file_create: 'File created',
  file_edit: 'File edited',
  file_delete: 'File deleted',
  error: 'Error',
  success: 'Success',
  other: 'Other event',
};

export const FILE_OPERATION_LABELS_EN: Record<FileOperation, string> = { create: 'Created', edit: 'Edited', delete: 'Deleted' };

export const PERIOD_LABELS_EN: Record<Period, string> = { '24h': '24 hours', '7d': '7 days', '30d': '30 days', all: 'All time' };

const EXACT: Record<string, string> = {
  // Erreurs de l'API et de l'import
  'Hôte non autorisé. AgentTrail est accessible uniquement en local.': 'Host not allowed. AgentTrail is only available locally.',
  'Origine non autorisée.': 'Origin not allowed.',
  'Session introuvable.': 'Session not found.',
  'Événement introuvable.': 'Event not found.',
  'Fichier binaire refusé : un fichier texte JSONL est attendu.': 'Binary file rejected: a JSONL text file is expected.',
  'Route API introuvable.': 'API route not found.',
  'Paramètres invalides.': 'Invalid parameters.',
  'Corps de requête JSON invalide.': 'Invalid JSON request body.',
  'Requête trop volumineuse.': 'Request too large.',
  'Erreur interne du serveur.': 'Internal server error.',
  "Erreur inattendue pendant l'analyse du fichier.": 'Unexpected error while parsing the file.',
  'Aucune session exploitable dans ce fichier.': 'No usable session in this file.',
  'Le fichier est vide.': 'The file is empty.',
  'Chemin invalide.': 'Invalid path.',
  'Le dossier des sessions locales est introuvable.': 'The local sessions folder was not found.',
  'Fichier introuvable.': 'File not found.',
  "Ce chemin n'est pas un fichier.": 'This path is not a file.',
  "Accès refusé : le fichier n'est pas dans le dossier des sessions locales.": 'Access denied: the file is not in the local sessions folder.',
  'Seuls les fichiers .aider.chat.history.md sont acceptés.': 'Only .aider.chat.history.md files are accepted.',
  'Seuls les fichiers .jsonl et .jsonl.zst sont acceptés.': 'Only .jsonl and .jsonl.zst files are accepted.',
  'Seuls les fichiers .jsonl sont acceptés.': 'Only .jsonl files are accepted.',
  'Cette version de Node.js ne sait pas lire les fichiers .zst : décompressez-le avec « zstd -d » ou utilisez Node.js 22.15 ou plus récent.':
    'This version of Node.js cannot read .zst files: decompress it with "zstd -d" or use Node.js 22.15 or later.',
  'Fichier .zst illisible ou corrompu.': 'Unreadable or corrupted .zst file.',
  'Session Codex compressée': 'Compressed Codex session',
  'Projet inconnu': 'Unknown project',
  // Avertissements des parseurs
  'Ligne JSON invalide, ignorée.': 'Invalid JSON line, skipped.',
  'Entrée sans champ « type », ignorée.': 'Entry without a "type" field, skipped.',
  'Entrée sans champs « type » et « payload », ignorée.': 'Entry without "type" and "payload" fields, skipped.',
  'Aucun événement de conversation exploitable trouvé dans ce fichier.': 'No usable conversation event found in this file.',
  'Aucune ligne « session_meta » : identifiant de session calculé à partir du contenu du fichier.': 'No "session_meta" line: session ID derived from the file content.',
  // Résumés d'événements
  'Contexte de conversation compacté': 'Conversation context compacted',
  'Image jointe au message': 'Image attached to the message',
  'Sortie de commande locale': 'Local command output',
  "Requête interrompue par l'utilisateur": 'Request interrupted by the user',
  "Tour interrompu par l'utilisateur": 'Turn interrupted by the user',
  'Tour interrompu': 'Turn interrupted',
  "Erreur de l'API": 'API error',
  'Erreur Codex': 'Codex error',
  'Recherche web': 'Web search',
  'Session Aider démarrée': 'Aider session started',
  // Informations sensibles
  'Clé privée': 'Private key',
  'Clé API Anthropic': 'Anthropic API key',
  'Clé API OpenAI': 'OpenAI API key',
  "Identifiant d'accès AWS": 'AWS access key ID',
  'Clé secrète AWS': 'AWS secret key',
  'Token GitHub': 'GitHub token',
  'Token GitLab': 'GitLab token',
  'Token Slack': 'Slack token',
  'Clé API Google': 'Google API key',
  'Clé Stripe': 'Stripe key',
  'Token npm': 'npm token',
  'Jeton JWT': 'JWT',
  "En-tête d'authentification": 'Authentication header',
  'Identifiants dans une URL': 'Credentials in a URL',
  'Token Hugging Face': 'Hugging Face token',
  'Mot de passe': 'Password',
  'Secret ou token': 'Secret or token',
  'Secret en argument de commande': 'Secret in a command argument',
  'Champ sensible': 'Sensitive field',
};

const ANSWERS: Record<string, string> = { oui: 'yes', non: 'no', 'oui pour tout': 'yes to all', 'non pour tout': 'no to all', 'ne plus demander': "don't ask again", 'réponse par défaut': 'default answer' };

const PATTERNS: [RegExp, (...m: string[]) => string][] = [
  [/^Fichier trop volumineux \(limite : (\d+) Mo\)\.$/, (_, n) => `File too large (limit: ${n} MB).`],
  [/^Fichier décompressé trop volumineux \(limite : (\d+) Mo\)\.$/, (_, n) => `Decompressed file too large (limit: ${n} MB).`],
  [/^Ce fichier a déjà été importé le (?:(\d\d)\/(\d\d)\/(\d{4}) )?(.+)\.$/, (_, d, m, y, time) => `This file was already imported on ${y ? `${y}-${m}-${d} ` : ''}${time}.`],
  [
    /^Format non reconnu\. /,
    () =>
      'Unrecognized format. AgentTrail supports Claude Code JSONL files (~/.claude/projects/<project>/<session>.jsonl), Codex CLI (~/.codex/sessions/YYYY/MM/DD/rollout-….jsonl) and Aider (.aider.chat.history.md, at the project root). Compressed Codex files (.jsonl.zst) must first be decompressed with "zstd -d".',
  ],
  [/^(\d+) ligne\(s\) avant le premier en-tête « # aider chat started at » ignorée\(s\)\.$/, (_, n) => `${n} line(s) before the first "# aider chat started at" header skipped.`],
  [/^(?:Écriture|Création) de (.+)$/s, (_, p) => `Created ${p}`],
  [/^Modification de (.+)$/s, (_, p) => `Edited ${p}`],
  [/^Réécriture de (.+)$/s, (_, p) => `Rewrote ${p}`],
  [/^Suppression de (.+)$/s, (_, p) => `Deleted ${p}`],
  [/^Correctif sur (\d+) fichiers?$/, (_, n) => `Patch on ${n} file${n === '1' ? '' : 's'}`],
  [/^Erreur système \((.+)\)$/, (_, k) => `System error (${k === 'inconnue' ? 'unknown' : k})`],
  [/^Avertissement : (.*)$/s, (_, r) => `Warning: ${r}`],
  [/^Consigne transmise au sous-agent : (.*)$/s, (_, r) => `Instructions sent to the subagent: ${r}`],
  [/^Commande slash : (.*)$/s, (_, r) => `Slash command: ${r}`],
  [/^Commande Aider : (.*)$/s, (_, r) => `Aider command: ${r}`],
  [/^Message système : (.*)$/s, (_, r) => `System message: ${r}`],
  [/^Contexte injecté par Codex : (.*)$/s, (_, r) => `Context injected by Codex: ${r}`],
  [/^Sous-agent lancé · (.*)$/s, (_, r) => `Subagent started · ${r}`],
  [/^Recherche web · (.*)$/s, (_, r) => `Web search · ${r}`],
  [/^Tour interrompu \((.+)\)$/, (_, r) => `Turn interrupted (${r})`],
  [/^Résultat de (\S+)$/, (_, n) => `Result of ${n}`],
  [/^(\S+) terminé$/, (_, n) => `${n} completed`],
  [/^(\S+) : commande toujours en cours$/, (_, n) => `${n}: command still running`],
  [/^(\S+) : code de sortie (-?\d+|null)$/, (_, n, c) => `${n}: exit code ${c}`],
  [/^(\S+) : échec$/, (_, n) => `${n}: failed`],
  [/^(.*) → (oui|non|oui pour tout|non pour tout|ne plus demander|réponse par défaut)$/s, (_, q, a) => `${q} → ${ANSWERS[a!]}`],
  // « outil : message de l'outil » : seule la ponctuation est française.
  [/^([\w-]+) : (.*)$/s, (_, n, r) => `${n}: ${r}`],
];

export function toEnglish(text: string): string {
  if (Object.hasOwn(EXACT, text)) return EXACT[text]!;
  for (const [re, to] of PATTERNS) {
    const m = re.exec(text);
    if (m) return to(...(m as unknown as string[]));
  }
  return text;
}

const TRUNCATED = /… \[(\d+) caractères tronqués par AgentTrail\]$/;
/** Catégories dont le résumé vient de l'utilisateur, du modèle ou du shell : jamais traduites. */
const VERBATIM = new Set<unknown>(['user_message', 'assistant_message', 'command'] satisfies (keyof typeof CATEGORY_LABELS)[]);

/**
 * Traduit une réponse de l'API : uniquement les champs que le serveur rédige lui-même.
 * Le contenu importé (messages, commandes, sorties) n'est pas modifié.
 */
export function englishPayload<T>(value: T): T {
  if (typeof value === 'string') return (value.endsWith('AgentTrail]') ? value.replace(TRUNCATED, '… [$1 characters truncated by AgentTrail]') : value) as T;
  if (Array.isArray(value)) return value.map(englishPayload) as T;
  if (!value || typeof value !== 'object') return value;
  const src = value as Record<string, unknown>;
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(src)) {
    const written =
      typeof v === 'string' &&
      ((k === 'summary' && 'category' in src && !VERBATIM.has(src.category)) ||
        (k === 'error' && ('status' in src || Object.keys(src).every((x) => x === 'error' || x === 'details'))) ||
        (k === 'message' && 'line' in src) ||
        (k === 'label' && 'occurrences' in src) ||
        (k === 'project' && 'sizeBytes' in src));
    out[k] = written ? toEnglish(v as string) : k === 'lastError' && typeof v === 'string' ? v.replace(/^(\S+) : (.*)$/s, (_, f: string, e: string) => `${f}: ${toEnglish(e)}`) : englishPayload(v);
  }
  return out as T;
}
