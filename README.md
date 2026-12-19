<div align="center">

# AgentTrail

**Comprends tout ce que fait ton agent IA.**

Visualisez, analysez et comprenez les sessions de vos agents de programmation IA.
Local, open source et respectueux de votre confidentialité.

[![Intégration continue](https://github.com/Cod3XdecodE/agenttrail/actions/workflows/ci.yml/badge.svg)](https://github.com/Cod3XdecodE/agenttrail/actions/workflows/ci.yml)
![Licence MIT](https://img.shields.io/badge/licence-MIT-FF7138)
![Node.js ≥ 20.19](https://img.shields.io/badge/node-%E2%89%A5%2020.19-FF3434)

![Tableau de bord AgentTrail](docs/captures/tableau-de-bord.png)

</div>

---

## Présentation

AgentTrail transforme les historiques des agents de programmation IA en tableaux de bord interactifs. Il lit les fichiers JSONL que **Claude Code** enregistre localement. Vous voyez alors, événement par événement, ce que l'agent a fait : messages, appels d'outils, commandes shell, fichiers créés ou modifiés, erreurs et corrections.

Tout fonctionne **sur votre machine**, sans compte, sans abonnement, sans API payante et sans télémétrie.

> AgentTrail prend aujourd'hui en charge Claude Code. Son architecture d'adaptateurs permet d'ajouter d'autres agents, comme Codex ou Cursor (voir la [feuille de route](ROADMAP.md)).

## Fonctionnalités

| Rubrique | Ce que vous obtenez |
| --- | --- |
| **Vue d'ensemble** | Sessions, commandes, fichiers modifiés, erreurs, opérations réussies, durée moyenne, activité récente et 4 graphiques |
| **Sessions** | Liste filtrable, métadonnées (projet, branche, modèle), suppression, export |
| **Chronologie** | Tous les événements d'une session : filtres par catégorie, recherche, tri, dépliage, navigation au clavier (`j` / `k`) |
| **Activité des fichiers** | Fichiers créés, modifiés ou supprimés, avec les différences enregistrées par l'agent |
| **Commandes** | Explorateur des commandes avec résultat, code de sortie, durée, copie et lien vers la session. Les commandes ne sont **jamais exécutées**. |
| **Analyses** | Sessions les plus actives, fichiers les plus modifiés, commandes fréquentes, erreurs et activité quotidienne, sur 24 h, 7 j, 30 j ou toute la période |
| **Recherche globale** | `Ctrl K` : sessions, messages, commandes, chemins et événements, classés par catégorie |
| **Importation** | Glisser-déposer, sélection de fichiers ou détection des sessions locales, avec progression, doublons et avertissements |
| **Exportation** | JSON, rapport HTML autonome (hors ligne), résumé Markdown, statistiques CSV, avec **masquage des secrets** vérifiable avant export |
| **Démonstration** | Trois sessions fictives clairement identifiées, à charger ou supprimer en un clic |

## Captures d'écran

> Les captures ci-dessous utilisent uniquement les données de démonstration fictives.

| Chronologie | Activité des fichiers |
| --- | --- |
| ![Chronologie](docs/captures/chronologie.png) | ![Fichiers](docs/captures/fichiers.png) |
| **Analyses** | **Commandes** |
| ![Analyses](docs/captures/analyses.png) | ![Commandes](docs/captures/commandes.png) |

## Installation

Prérequis : **Node.js 20.19 ou plus récent** et npm. Python 3 est facultatif : il ne sert qu'aux tests de validation.

```bash
git clone https://github.com/Cod3XdecodE/agenttrail.git
cd agenttrail
npm install
npm run build
npm start
```

Ouvrez ensuite **http://localhost:4317**.

> `better-sqlite3` fournit des binaires précompilés pour les plateformes courantes. Ailleurs, la compilation demande un compilateur C++ et Python (`build-essential` sous Debian ou Ubuntu). Avec npm 11 ou plus récent, les scripts d'installation déjà approuvés sont listés dans `allowScripts` du `package.json`.

### Mode développement

```bash
npm run dev
```

Cette commande lance l'API (port 4317) et l'interface Vite avec rechargement à chaud (http://localhost:5173).

## Configuration

| Variable | Défaut | Rôle |
| --- | --- | --- |
| `AGENTTRAIL_PORT` | `4317` | Port HTTP (le serveur écoute uniquement sur `127.0.0.1`) |
| `AGENTTRAIL_DB` | `data/agenttrail.sqlite` | Emplacement de la base SQLite |
| `CLAUDE_CONFIG_DIR` | `~/.claude` | Dossier de configuration de Claude Code, utilisé pour trouver `projects/` |

Dans l'application, la page **Paramètres** permet de choisir le dossier des sessions Claude Code et la taille maximale d'un import (50 Mo par défaut).

## Utilisation

1. Cliquez sur **Importer des sessions**.
2. Choisissez une méthode :
   - **Depuis un fichier** : glissez un fichier `.jsonl`. Claude Code les range dans `~/.claude/projects/<projet>/<session>.jsonl`.
   - **Sessions locales** : AgentTrail liste les sessions trouvées sur votre machine. Importez une sélection ou toutes les nouvelles.
3. Explorez la **Vue d'ensemble**, ouvrez une session dans la **Chronologie** et dépliez un événement pour voir ses détails.
4. Exportez une session depuis la chronologie ou la liste des sessions. La fenêtre d'export liste les informations sensibles qui seront masquées.

Réimporter une session qui a continué ajoute seulement les nouveaux événements. Un fichier identique est signalé comme doublon.

## Architecture

```
agenttrail/
├── client/                 Interface React + Vite + Tailwind
│   └── src/
│       ├── components/     Mise en page, recherche, import, export, graphiques, diff
│       ├── pages/          Une page par rubrique
│       ├── hooks/ lib/     Accès API, routeur léger, formats
├── server/                 API Express (TypeScript)
│   ├── parsers/            Adaptateurs d'agents (claude-code.ts) + normalisation
│   ├── services/           Stockage, statistiques, export, masquage, découverte, démo
│   └── db/                 Schéma Drizzle et connexion SQLite
├── shared/types.ts         Types communs client/serveur
├── drizzle/                Migrations SQL générées
└── tests/
    ├── unit/               Vitest : parseur, masquage, SQLite, API, composants
    ├── e2e/                Playwright : parcours complets dans le navigateur
    ├── python/             Validation HTTP de bout en bout (bibliothèque standard)
    └── fixtures/           Historique Claude Code synthétique
```

**Chaîne de traitement :** fichier JSONL → détection de l'adaptateur → analyse ligne par ligne (validation Zod) → événements normalisés (10 catégories) → enregistrement transactionnel dans SQLite (identifiants stables, déduplication) → requêtes agrégées → interface.

**Technologies :** React 19, TypeScript, Vite, Tailwind CSS 4, Lucide, Recharts, Framer Motion, Express 5, SQLite (better-sqlite3) avec Drizzle ORM, Zod, Vitest, React Testing Library et Playwright.

### Format Claude Code pris en charge

Le parseur exploite les champs observés dans de vrais fichiers Claude Code :

- `type` (`user`, `assistant`, `system`, `summary`, `ai-title`, `custom-title`), `sessionId`, `uuid`, `timestamp`, `cwd`, `gitBranch`, `version`, `isSidechain` ;
- `message.content` : blocs `text`, `tool_use`, `tool_result` (avec `is_error`), `thinking` (ignoré) ;
- `toolUseResult` : `stdout` / `stderr` pour Bash, `type` (`create` / `update`) et `structuredPatch` pour Write et Edit.

Les autres types d'entrée (instantanés, métadonnées internes…) sont ignorés. Une valeur absente reste vide : AgentTrail **n'invente** ni code de sortie, ni durée, ni différence, ni coût.

## Confidentialité

- Serveur lié à `127.0.0.1`, contrôle de l'en-tête `Host` (protection contre le DNS rebinding) et de l'`Origin`.
- Aucune télémétrie, aucune requête sortante, aucune dépendance à un service distant.
- Les commandes importées sont des données historiques et ne sont **jamais exécutées**.
- Les imports locaux sont limités aux fichiers `.jsonl` du dossier configuré. Les chemins `../`, les chemins absolus extérieurs et les liens symboliques sortants sont refusés.
- La taille des imports est limitée et les fichiers binaires sont refusés.
- L'interface affiche le contenu importé comme du texte, et le rapport HTML est entièrement échappé, avec une CSP stricte.
- **Masquage avant export** des clés API (Anthropic, OpenAI, Google, Stripe, npm), tokens (GitHub, GitLab, Slack, JWT, Bearer), identifiants AWS, mots de passe, identifiants dans les URL et clés privées. Les éléments détectés sont présentés pour vérification avant téléchargement.

Voir [SECURITY.md](SECURITY.md).

## Tests

```bash
npm run typecheck     # Vérification TypeScript (serveur + interface)
npm test              # Tests unitaires Vitest (parseur, SQLite, API, composants)
npm run build         # Compilation interface + serveur
npm run test:python   # Validation HTTP de bout en bout en Python
npm run test:e2e      # Parcours navigateur Playwright
npm run test:all      # Tout enchaîner
```

Pour Playwright, installez un navigateur avec `npx playwright install chromium`, ou indiquez un Chromium existant avec `PLAYWRIGHT_CHROMIUM_PATH=/usr/bin/chromium`.

## Limitations connues

- Seul **Claude Code** est pris en charge pour l'instant.
- Le **code de sortie** n'apparaît que si Claude Code l'écrit dans le résultat (en cas d'échec : « Exit code N »). Pour une commande réussie, il reste « non communiqué ».
- La **durée d'une commande** est l'écart entre l'appel et le résultat dans l'historique. Elle peut inclure un temps d'attente de validation par l'utilisateur.
- Une **suppression de fichier** n'est détectée que pour une commande `rm` simple, sans joker, redirection ni enchaînement.
- Les différences des outils `MultiEdit` et `NotebookEdit` ne s'affichent que si Claude Code a enregistré un `structuredPatch`.
- Les blocs de raisonnement (`thinking`) ne sont pas importés.
- Les transcriptions de sous-agents stockées dans des fichiers séparés ne sont pas découvertes automatiquement, mais vous pouvez les importer manuellement.

## Contribuer

Les contributions sont les bienvenues. Lisez [CONTRIBUTING.md](CONTRIBUTING.md). Pour ajouter un agent, créez un adaptateur dans `server/parsers/` et enregistrez-le dans `server/parsers/index.ts`.

## Feuille de route

Voir [ROADMAP.md](ROADMAP.md) : adaptateurs Codex et Cursor, recherche plein texte FTS5, suivi des jetons réels, comparaison de sessions, etc.

## Licence

[MIT](LICENSE)
