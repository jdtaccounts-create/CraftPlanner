# État du projet — CraftPlanner

## Données et responsabilités

- Source auditée : `jdtaccounts-create/CraftPlanner`, branche par défaut `main`, commit `154c091b21a8813e802bbf5a4688056aa954753e`.
- CraftPlanner lit `%LOCALAPPDATA%\DofusCompanionData\catalog\catalog.json` et les images de `images/items/` en lecture seule.
- DofusCompanion possède la synchronisation du catalogue, le verrou commun et l’installation/mise à jour des applications.
- Le plan et la progression CraftPlanner, le thème, les règles curatées et les métadonnées de tri restent propres à l’app.
- Le moteur Sync embarqué, sa ressource Windows, les écritures/suppressions d’assets partagés, la vérification de fraîcheur et l’updater Tauri d’exécution sont retirés.
- Les artefacts de release signés et `latest.json` restent au format attendu par le launcher.

## Refonte UI

Le layout a été reconstruit autour de DofusCompanionUI : `DcFrostPanel`, `DcField`, `DcAction`, `DcScrollArea` et `DcFrostOverlay` (stables selon le package), plus `DcCheckControl` et `DcItemAction` (expérimentaux, créés dans le package durant ce chantier). Les grilles d’items, les catégories et les flux de sélection/craft restent des compositions CraftPlanner.

La dépendance locale `file:../DofusCompanionUI-rebuild` ne fonctionne que dans ces worktrees. Un clone GitHub ou une CI isolée ne résout pas ce chemin; avant publication, distribuer un commit du package, repinner le manifest/lockfile et faire tourner la CI Windows sur cette référence. Aucun composant expérimental n’est déclaré conforme et aucune occurrence applicative n’est marquée `COVERED`.

## Vérifications et limites

- Build de DofusCompanionUI : **PASS** (`npm run build`, typecheck, bundle Vite et déclarations de types).
- `npm run build` de CraftPlanner : **PASS** (Vite; bundle principal 615.29 kB, warning threshold 500 kB).
- `rustfmt`, `cargo metadata`, JSON Tauri et `git diff --check` : **PASS**.
- Build natif Windows / installateur signé : non vérifié dans l’environnement Cloud; la CI Windows n’a pas été exécutée dans cette passe.
- Revue visuelle humaine : en attente; les nouveaux contrôles restent expérimentaux.
- Aucune suite de tests n’a été exécutée dans cette passe.
- Aucun commit, push, changement de visibilité, signature ou release effectué.
