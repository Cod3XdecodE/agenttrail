# Journal des modifications

Toutes les évolutions notables d'AgentTrail sont consignées ici.
Format inspiré de [Keep a Changelog](https://keepachangelog.com/fr/1.1.0/), versionnage [SemVer](https://semver.org/lang/fr/).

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
