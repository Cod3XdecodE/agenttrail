# Contribuer à AgentTrail

Merci de votre intérêt ! Toutes les contributions sont bienvenues : signalements de bugs, idées, documentation, nouveaux adaptateurs d'agents et améliorations de l'interface.

## Préparer l'environnement

```bash
git clone https://github.com/Cod3XdecodE/agenttrail.git
cd agenttrail
npm install
npm run dev          # API sur :4317, interface sur :5173
```

## Avant d'ouvrir une pull request

```bash
npm run typecheck
npm test
npm run build
npm run test:python
npm run test:e2e     # nécessite Chromium : npx playwright install chromium
```

Toutes ces commandes doivent réussir. L'intégration continue GitHub Actions les exécute aussi.

## Règles du projet

- **Langues** : tout texte visible existe en **français et en anglais**. Dans l'interface, écrivez `tr('texte français', 'English text')` (`client/src/lib/i18n.ts`). Les messages du serveur sont écrits en français et traduits dans `shared/i18n.ts` ; un test échoue si une traduction manque. Le code garde les conventions anglaises.
- **Languages**: every visible string exists in French and English. English-only contributors are welcome: write the English text and we will add the French one.
- **Aucune donnée inventée** : si une information n'existe pas dans l'historique (code de sortie, durée, différence, coût), elle reste vide. Le mode démonstration est la seule exception, et ses données sont clairement marquées comme fictives.
- **Confidentialité d'abord** : pas de télémétrie, pas d'appel réseau sortant, pas d'exécution de commandes importées.
- **Pas de dépendance superflue** : justifiez tout nouvel ajout dans la PR.
- **Tests** : toute correction ou fonctionnalité s'accompagne d'un test.
- **Design** : respectez la palette (fond `#090909`, rouge `#FF3434`, orange `#FF7138`) et n'utilisez jamais le vert comme couleur principale.

## Ajouter un agent

1. Créez `server/parsers/<agent>.ts`, qui implémente l'interface `AgentAdapter` (`server/parsers/types.ts`).
2. Documentez en tête de fichier les champs **réellement observés** dans le format de l'agent.
3. Enregistrez l'adaptateur dans `ADAPTERS` (`server/parsers/index.ts`).
4. Ajoutez un fichier d'exemple synthétique dans `tests/fixtures/` et des tests dans `tests/unit/`.

## Fichiers d'exemple

N'ajoutez **jamais** de vrai historique au dépôt : il peut contenir du code privé, des chemins personnels ou des secrets. Créez des exemples synthétiques.

## Messages de commit

Format conseillé : `type: description` (par exemple `feat: adaptateur Codex`, `fix: durée des commandes`, `docs: installation Windows`).
