# Journal des modifications

Toutes les évolutions notables d'AgentTrail sont consignées ici.
Format inspiré de [Keep a Changelog](https://keepachangelog.com/fr/1.1.0/), versionnage [SemVer](https://semver.org/lang/fr/).

## [Non publié]

## [0.5.0] — 2026-12-25

### Ajouté

- **Interface en anglais** : langue du navigateur par défaut, bouton de bascule en bas de la barre latérale. Exports, démonstration et messages du serveur compris. Les bases existantes n'ont pas à être réimportées. La recherche globale porte toujours sur les résumés enregistrés en français (« Modification de… »).
- Paquet npm prêt à publier sous le nom `agenttrail-local` (`agenttrail` appartient à un autre projet). Installé par npm, AgentTrail range sa base dans le dossier de données de l'utilisateur ; un dépôt cloné garde `data/`.
- README en anglais (`README.md`) ; la version française est dans `README.fr.md`.

### Sécurité

- La base SQLite, qui contient les historiques non masqués, est réservée à l'utilisateur courant (droits `600`, dossier créé en `700`). Les bases existantes sont corrigées au démarrage. Sans effet sous Windows.

### Corrigé

- Les exports contiennent toutes les commandes d'une session : la liste s'arrêtait à 500 sans avertissement.
- L'interface s'affiche aussi quand AgentTrail est installé dans un dossier caché, comme le cache de `npx`.

## [0.4.1] — 2026-12-25

### Sécurité

- **Masquage des secrets à l'export** : plusieurs formes courantes restaient visibles, y compris dans l'aperçu. Sont désormais masqués les noms préfixés (`DB_PASSWORD`, `POSTGRES_PASSWORD`, `PGPASSWORD`), les champs JSON (`"password": "…"`, `"api_key": "…"`, même échappés), les valeurs contenant des espaces, les arguments de commande (`mysql -p…`, `sshpass -p`, `curl -u`, `--password …`), les champs sensibles des paramètres d'outils et les tokens Hugging Face. Dans une URL comme `postgres://admin:admin@…`, le mot de passe est masqué au lieu de l'identifiant. Les exports déjà partagés sont à revérifier.
- Le masquage ne ralentit plus fortement sur les très longues lignes (plus de 30 s pour certaines lignes de 200 000 caractères, moins d’une seconde désormais).

## [0.4.0] — 2026-12-19

### Ajouté

- Page **Comparer** : deux sessions côte à côte, même d'agents différents (résumé avec écarts B − A, répartition des événements, commandes avec exécutions, échecs et issues inconnues, fichiers communs ou propres à chaque session, chemins rapprochés relativement au projet). Accessible depuis la navigation et chaque ligne de la liste des sessions. Aucun score ni jugement : seulement les données enregistrées.

### Corrigé

- Test de la limite de taille d'import rendu déterministe (échec aléatoire `BrokenPipeError` sur une machine chargée) ; comportement d'AgentTrail inchangé.

## [0.3.0] — 2026-12-19

### Ajouté

- Adaptateur **Aider** : historiques `.aider.chat.history.md` (plusieurs sessions par fichier, messages, réponses, commandes, fichiers modifiés avec différences `SEARCH/REPLACE`, commits, erreurs), détecté automatiquement ; recherche des historiques sous un dossier de projets configurable, import local et surveillance. Erreurs des fournisseurs de modèles reconnues ; vérifié sur un vrai historique d'Aider 0.86.2.

### Modifié

- Une session dont un seul instant est connu n'affiche plus une durée nulle mais une fin inconnue.
- Légendes des différences : « tel que transmis par l'agent ».

## [0.2.0] — 2026-12-19

### Ajouté

- Adaptateur **Codex CLI** : sessions `rollout-*.jsonl` (messages, commandes avec code de sortie et durée, correctifs `apply_patch`, recherches web, interruptions), détecté automatiquement à l'import.
- Détection des sessions **Codex** locales (`~/.codex/sessions`, `archived_sessions`, variable `CODEX_HOME`), filtrables par agent, avec décompression des fichiers `.jsonl.zst` à l'import.
- **Jetons consommés** par session (entrée, sortie, cache, raisonnement), lus dans l'historique de Claude Code et de Codex, sans estimation : fiche de session, exports Markdown, HTML et CSV.
- **Surveillance des dossiers locaux** (optionnelle, désactivée par défaut) : import automatique des sessions Claude Code et Codex nouvelles ou modifiées, sous-agents compris, sessions en cours complétées au fil de l'eau ; état affiché dans la barre latérale et les paramètres, vues rafraîchies automatiquement. Mêmes garde-fous que l'import manuel (chemins vérifiés, liens symboliques ignorés, taille maximale).
- **Recherche plein texte SQLite FTS5** (tokeniseur trigram) pour la recherche globale, les commandes et les fichiers : index tenus à jour par triggers, bases existantes indexées à la migration, casse et accents ignorés, saisie toujours traitée comme texte littéral (jamais comme syntaxe FTS5), repli sur LIKE sous 3 caractères.
- **Sous-agents Claude Code** : transcriptions `subagents/agent-*.jsonl` importées avec leur session, intercalées par horodatage, consigne de l'agent principal distinguée des messages de l'utilisateur, jetons additionnés par source, bouton pour masquer les sous-agents dans la chronologie.
- Liens vers le profil GitHub et l'adresse de contact de l'auteur dans la barre latérale et le README.

### Modifié

- Légendes des différences de fichiers rendues indépendantes de l'agent.

## [0.1.0] — 2026-12-19

### Ajouté

- Importation des historiques JSONL de **Claude Code** : envoi de fichiers (glisser-déposer, progression) et découverte des sessions locales.
- Normalisation en 10 catégories d'événements, identifiants stables, détection des doublons et fusion des sessions qui ont continué.
- Stockage SQLite avec Drizzle ORM : migrations, index, transactions.
- Vue d'ensemble : 6 indicateurs, 4 graphiques, activité récente, état vide.
- Chronologie interactive : filtres, recherche, tri, dépliage, navigation au clavier.
- Activité des fichiers : filtres créés, modifiés et supprimés, différences enregistrées par l'agent.
- Explorateur de commandes : résultats, codes de sortie, durées, copie, lien vers la session.
- Analyses sur 24 h, 7 j, 30 j et toute la période.
- Recherche globale (`Ctrl K`) avec résultats classés par catégorie.
- Exports JSON, HTML autonome, Markdown et CSV, avec masquage des secrets et aperçu.
- Mode démonstration (3 sessions fictives).
- Page Paramètres et historique des importations.
- Tests : Vitest (parseur, SQLite, API, composants), Playwright, validation Python ; intégration continue GitHub Actions.
