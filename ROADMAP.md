# Feuille de route

Cette feuille de route est indicative. Les priorités évoluent selon les retours de la communauté : ouvrez une discussion pour proposer une idée.

## Version 0.2 (publiée)

- [x] Adaptateur **Codex CLI** (format JSONL des sessions).
- [x] Détection des sessions **Codex** locales (`~/.codex/sessions`) et lecture des fichiers compressés `.jsonl.zst`.
- [x] Recherche plein texte **SQLite FTS5**, plus rapide sur les gros historiques.
- [x] Rattachement automatique des transcriptions de **sous-agents** stockées dans des fichiers séparés.
- [x] Affichage des **jetons réellement consommés** (`usage`) quand l'historique les contient, sans estimation de coût.
- [x] Surveillance optionnelle du dossier local, pour importer automatiquement les nouvelles sessions.

## Version 0.3 (publiée)

- [x] Adaptateur **Aider** (`.aider.chat.history.md`).

## Version 0.4 (publiée)

- [x] **Comparaison** de deux sessions côte à côte.

## Plus tard

- [ ] Adaptateur **Cursor** (format non documenté : à relever sur de vraies données).
- [ ] Liste virtualisée pour les chronologies de plusieurs dizaines de milliers d'événements.
- [ ] Règles de masquage personnalisables (motifs propres à une entreprise).
- [ ] Paquet npm exécutable (`npx agenttrail`) et application de bureau.
- [ ] Thème clair (en plus du thème sombre).
- [ ] Interface en anglais, en option.

## Hors périmètre

- Exécution ou rejeu des commandes importées.
- Envoi de données vers un service distant.
