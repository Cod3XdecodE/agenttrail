<div align="center">

# AgentTrail

[English](README.md) · **Français**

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

AgentTrail transforme les historiques des agents de programmation IA en tableaux de bord interactifs. Il lit les fichiers JSONL que **Claude Code** et **Codex CLI** enregistrent localement. Vous voyez alors, événement par événement, ce que l'agent a fait : messages, appels d'outils, commandes shell, fichiers créés ou modifiés, erreurs et corrections.

Tout fonctionne **sur votre machine**, sans compte, sans abonnement, sans API payante et sans télémétrie.

> AgentTrail prend aujourd'hui en charge Claude Code, Codex CLI et Aider. Son architecture d'adaptateurs permet d'ajouter d'autres agents, comme Cursor (voir la [feuille de route](ROADMAP.md)).

L'interface est disponible en **français et en anglais** : elle suit la langue du navigateur, et un bouton en bas de la barre latérale permet d'en changer.

## Fonctionnalités

| Rubrique | Ce que vous obtenez |
| --- | --- |
| **Vue d'ensemble** | Sessions, commandes, fichiers modifiés, erreurs, opérations réussies, durée moyenne, activité récente et 4 graphiques |
| **Sessions** | Liste filtrable, métadonnées (projet, branche, modèle), suppression, export |
| **Chronologie** | Tous les événements d'une session : filtres par catégorie, recherche, tri, dépliage, navigation au clavier (`j` / `k`), et **jetons consommés** tels qu'enregistrés par l'agent (entrée, sortie, cache, raisonnement) |
| **Activité des fichiers** | Fichiers créés, modifiés ou supprimés, avec les différences enregistrées par l'agent |
| **Commandes** | Explorateur des commandes avec résultat, code de sortie, durée, copie et lien vers la session. Les commandes ne sont **jamais exécutées**. |
| **Analyses** | Sessions les plus actives, fichiers les plus modifiés, commandes fréquentes, erreurs et activité quotidienne, sur 24 h, 7 j, 30 j ou toute la période |
| **Comparer** | Deux sessions côte à côte, même d'agents différents : résumé avec écarts, répartition des événements, commandes et fichiers communs ou propres à chaque session (chemins rapprochés relativement au projet). Aucun score : seulement les données enregistrées |
| **Recherche globale** | `Ctrl K` : sessions, messages, commandes, chemins et événements, classés par catégorie. Index plein texte SQLite FTS5 (trigrammes) : fragments de mots, casse et accents ignorés |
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
| `CODEX_HOME` | `~/.codex` | Dossier de Codex CLI, utilisé pour trouver `sessions/` et `archived_sessions/` |
| `AGENTTRAIL_WATCH_INTERVAL_MS` | `10000` | Intervalle de la surveillance des dossiers, en millisecondes (minimum 200) |

Dans l'application, la page **Paramètres** permet de choisir les dossiers des sessions Claude Code et Codex CLI, et la taille maximale d'un import (50 Mo par défaut).

## Utilisation

1. Cliquez sur **Importer des sessions**.
2. Choisissez une méthode :
   - **Depuis un fichier** : glissez un fichier `.jsonl` ou `.aider.chat.history.md`. Claude Code les range dans `~/.claude/projects/<projet>/<session>.jsonl`, Codex CLI dans `~/.codex/sessions/AAAA/MM/JJ/rollout-<date>-<id>.jsonl`, Aider à la racine de chaque projet (`.aider.chat.history.md`). Le format est détecté automatiquement.
   - **Sessions locales** : AgentTrail liste les sessions Claude Code, Codex CLI et Aider trouvées sur votre machine, filtrables par agent. Aider n'ayant pas de dossier central, indiquez dans Paramètres le dossier où chercher ses historiques (par exemple `~/Projets`). Importez une sélection ou toutes les nouvelles. Les sessions Codex archivées et compressées (`.jsonl.zst`) sont incluses et décompressées à l'import (Node.js 22.15 ou plus récent).
   - **Surveillance (optionnelle)** : dans Paramètres, cochez « Surveiller les dossiers et importer automatiquement ». Toutes les 10 secondes, les sessions nouvelles ou modifiées sont importées, y compris celles en cours d'écriture, qui se complètent au fil de l'eau. Les sessions déjà présentes au moment de l'activation ne sont pas importées en masse : importez-les depuis l'onglet « Sessions locales ». Désactivée par défaut.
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
    └── fixtures/           Historiques Claude Code et Codex synthétiques
```

**Chaîne de traitement :** fichier JSONL → détection de l'adaptateur → analyse ligne par ligne (validation Zod) → événements normalisés (10 catégories) → enregistrement transactionnel dans SQLite (identifiants stables, déduplication) → requêtes agrégées → interface.

**Technologies :** React 19, TypeScript, Vite, Tailwind CSS 4, Lucide, Recharts, Framer Motion, Express 5, SQLite (better-sqlite3) avec Drizzle ORM, Zod, Vitest, React Testing Library et Playwright.

### Format Claude Code pris en charge

Le parseur exploite les champs observés dans de vrais fichiers Claude Code :

- `type` (`user`, `assistant`, `system`, `summary`, `ai-title`, `custom-title`), `sessionId`, `uuid`, `timestamp`, `cwd`, `gitBranch`, `version`, `isSidechain` ;
- `message.content` : blocs `text`, `tool_use`, `tool_result` (avec `is_error`), `thinking` (ignoré) ;
- `toolUseResult` : `stdout` / `stderr` pour Bash, `type` (`create` / `update`) et `structuredPatch` pour Write et Edit ;
- sous-agents : `<projet>/<sessionId>/subagents/agent-<agentId>.jsonl`, dont les lignes portent le `sessionId` parent, `isSidechain` et `agentId`. Leurs événements s'intercalent par horodatage dans la session parente ; leur premier message est la consigne de l'agent principal, pas un message de l'utilisateur ;
- `message.usage` des réponses (`input_tokens`, `output_tokens`, `cache_read_input_tokens`, `cache_creation_input_tokens`), compté **une fois par `message.id`** car Claude Code le répète sur chaque ligne d'une même réponse.

Les autres types d'entrée (instantanés, métadonnées internes…) sont ignorés. Une valeur absente reste vide : AgentTrail **n'invente** ni code de sortie, ni durée, ni différence, ni coût.

### Format Codex CLI pris en charge

Le format a été relevé dans le code source officiel de Codex (dépôt `openai/codex`, crates `history`, `protocol` et `rollout`). Chaque ligne est un objet `{ "timestamp", "type", "payload" }` :

- `session_meta` : identifiant, dossier de travail, version du CLI, branche Git ; `turn_context` : modèle ;
- `response_item` : messages `user` / `assistant` (blocs `input_text` / `output_text`), appels `function_call`, `custom_tool_call` et `local_shell_call` avec leurs résultats (`function_call_output`, `custom_tool_call_output`), recherches web ; le raisonnement (`reasoning`) et les messages `developer` sont ignorés ;
- `event_msg` : `patch_apply_end` (réussite d'un correctif), `exec_command_end`, `turn_aborted` et `error` quand Codex les enregistre ;
- jetons : dernier total cumulé `token_count.info.total_token_usage`. L'entrée hors cache suit la règle de Codex (`input_tokens − cached_input_tokens`). Le total synthétique que Codex écrit quand la fenêtre de contexte est pleine est ignoré ;
- commandes : outils `exec_command`, `shell`, `shell_command` et `local_shell_call`. Le code de sortie et la durée sont lus dans l'en-tête que Codex place devant la sortie (`Exit code: N` / `Process exited with code N`, `Wall time: X seconds`) ;
- fichiers : les correctifs `apply_patch` sont découpés en créations, modifications, suppressions et déplacements ;
- le contexte injecté automatiquement (instructions `AGENTS.md`, balises comme `<environment_context>`) est classé à part et ne compte pas comme message utilisateur.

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

### Format Aider pris en charge

Le format a été relevé dans le code source officiel d'Aider (dépôt `Aider-AI/aider`, v0.86 : `aider/io.py`, `coders/base_coder.py`, `coders/editblock_coder.py`, `repo.py`, `commands.py`). L'historique `.aider.chat.history.md` est du Markdown, complété à chaque session :

- `# aider chat started at AAAA-MM-JJ HH:MM:SS` ouvre une session (un fichier en contient plusieurs) ; l'heure est locale, sans fuseau ;
- messages de l'utilisateur : lignes `#### …` terminées par deux espaces ; réponses du modèle : Markdown brut ; messages d'Aider : `> …` terminés par deux espaces ;
- annonces de démarrage (`Aider v…`, `Model:` / `Main model:`), modifications (`Applied edit to …`, `Creating empty file …`), commits (`Commit <hash> <message>`), commandes (`Running …` pour celles proposées par le modèle, `/run`, `!` et `/test` pour celles de l'utilisateur), confirmations et erreurs connues ;
- différences : lues dans les blocs `SEARCH/REPLACE` de la réponse du modèle quand un seul bloc concerne le fichier ;
- erreurs des fournisseurs de modèles (`litellm.<Nom>Error: …`), avec l'explication qu'Aider écrit à la suite.

Vérifié sur un vrai historique écrit par Aider 0.86.2 (`tests/fixtures/aider-real.chat.history.md`) : démarrages, annonces, commandes `/run`, `!` et `/test`, confirmations et erreurs d'authentification. Les réponses du modèle, les modifications de fichiers et les commits suivent le code source d'Aider mais n'ont pas encore été vérifiés sur une session réelle avec un modèle.

## Limitations connues

- Agents pris en charge : **Claude Code**, **Codex CLI** et **Aider**.
- Claude Code : le **code de sortie** n'apparaît que s'il est écrit dans le résultat (en cas d'échec : « Exit code N »). Pour une commande réussie, il reste « non communiqué ».
- La **durée d'une commande** est l'écart entre l'appel et le résultat dans l'historique. Elle peut inclure un temps d'attente de validation par l'utilisateur.
- Une **suppression de fichier** n'est détectée que pour une commande `rm` simple, sans joker, redirection ni enchaînement.
- Les différences des outils `MultiEdit` et `NotebookEdit` ne s'affichent que si Claude Code a enregistré un `structuredPatch`.
- Les blocs de raisonnement (`thinking`) ne sont pas importés.
- Les **jetons** ne s'affichent que si l'historique les contient. AgentTrail n'estime ni jetons manquants ni coût.
- **Codex CLI** :
  - un fichier `.jsonl.zst` déposé dans la fenêtre d'import n'est pas accepté : importez-le depuis l'onglet « Sessions locales », ou décompressez-le avec `zstd -d` ;
  - Codex ne dit pas si un outil autre qu'une commande ou un correctif a réussi : son statut reste « inconnu » ;
  - les correctifs `apply_patch` ne contiennent pas de numéros de ligne : la différence s'affiche en « avant / après » ;
  - le titre de session est le premier message de l'utilisateur (Codex enregistre les noms de session dans un fichier séparé, non lu).
- **Aider** :
  - seul le démarrage d'une session est daté : les événements n'ont pas d'heure, la session n'a ni fin ni durée ;
  - l'heure de démarrage est lue dans le fuseau de la machine qui exécute AgentTrail ;
  - le code de sortie et la sortie des commandes ne sont pas écrits dans l'historique : leur statut reste « inconnu » ;
  - Aider recopie sa ligne de commande au démarrage : une clé passée en option (`--api-key …`) se retrouve dans l'historique, donc dans la base locale d'AgentTrail (elle reste masquée dans les exports) ;
  - les jetons du rapport `Tokens:` sont arrondis (« 2.3k ») et parfois estimés par Aider : ils restent visibles dans la chronologie mais ne sont pas comptabilisés ;
  - le chemin du projet n'est pas enregistré dans l'historique : la session s'affiche en « Projet inconnu » (l'onglet « Sessions locales » montre le dossier du fichier) ;
  - l'identifiant d'une session est son heure de démarrage : deux projets démarrés à la même seconde seraient confondus ;
  - une réponse du modèle contenant une ligne `#### …` ou `> …` terminée par deux espaces serait lue comme un message de l'utilisateur ou d'Aider ;
  - les formats d'édition autres que `SEARCH/REPLACE` (`whole`, `udiff`…) n'affichent pas de différence.
- Sous-agents Claude Code : importés automatiquement avec leur session depuis l'onglet « Sessions locales ». En glisser-déposer, déposez aussi les fichiers `agent-*.jsonl` : ils se rattachent d'eux-mêmes à leur session. Les sous-agents de Codex (fichiers de session distincts) restent des sessions séparées.

## Contribuer

Les contributions sont les bienvenues. Lisez [CONTRIBUTING.md](CONTRIBUTING.md). Pour ajouter un agent, créez un adaptateur dans `server/parsers/` et enregistrez-le dans `server/parsers/index.ts`.

## Feuille de route

Voir [ROADMAP.md](ROADMAP.md) : adaptateur Cursor, etc.

## Auteur

<a href="https://github.com/Cod3XdecodE"><img src="https://github.com/Cod3XdecodE.png" width="64" alt="Avatar GitHub de Cod3XdecodE"></a>

**Cod3XdecodE**

[![GitHub](https://img.shields.io/badge/GitHub-Cod3XdecodE-181717?logo=github)](https://github.com/Cod3XdecodE)
[![E-mail](https://img.shields.io/badge/E--mail-Cod3XdecodE%40protonmail.com-FF7138?logo=protonmail&logoColor=white)](mailto:Cod3XdecodE@protonmail.com)

## Licence

[MIT](LICENSE)
