# Politique de sécurité

## Signaler une vulnérabilité

Merci de **ne pas ouvrir d'issue publique** pour une faille de sécurité. Utilisez la fonction **« Report a vulnerability »** (onglet *Security* du dépôt GitHub) pour un signalement privé, ou écrivez à [Cod3XdecodE@protonmail.com](mailto:Cod3XdecodE@protonmail.com). Nous accusons réception sous 7 jours.

Merci d'indiquer la version concernée, les étapes de reproduction et l'impact estimé.

## Modèle de menace

AgentTrail est un outil **local** qui lit des historiques susceptibles de contenir du code privé et des secrets. Les protections en place :

| Risque | Protection |
| --- | --- |
| Accès depuis le réseau | Écoute uniquement sur `127.0.0.1` |
| DNS rebinding / site malveillant | Vérification des en-têtes `Host` et `Origin`, CSP stricte, `X-Frame-Options: DENY` |
| Lecture de fichiers arbitraires | Import local limité aux `.jsonl` (et `.jsonl.zst` pour Codex) des dossiers configurés ; chemins résolus avec `realpath`, `../` et liens sortants refusés |
| Fichiers volumineux ou malformés | Limite de taille configurable (appliquée aussi après décompression), refus des fichiers binaires, validation Zod ligne par ligne |
| Injection HTML / XSS | Rendu React en texte, rapport HTML entièrement échappé, CSP sans script |
| Injection de formules CSV | Préfixe `'` devant les cellules commençant par `=`, `+`, `-` ou `@` |
| Exécution de commandes | Aucune route ni code ne lance les commandes importées |
| Fuite de secrets à l'export | Masquage automatique (clés API, tokens, mots de passe, identifiants cloud, clés privées) avec aperçu avant export |
| Injection SQL | Requêtes paramétrées ; motifs `LIKE` échappés |

## Limites

- Le masquage repose sur des motifs connus : il **réduit** le risque mais ne garantit pas la détection de tous les secrets. Relisez un export avant de le partager.
- La base SQLite locale (`data/agenttrail.sqlite`) contient les historiques **non masqués**. Sous Linux et macOS, AgentTrail la réserve à votre compte (droits `600`), mais elle n'est pas chiffrée : protégez-la comme les fichiers d'origine, sauvegardes comprises.

## Versions prises en charge

Seule la dernière version publiée reçoit des correctifs de sécurité.
