# CraftPlanner

CraftPlanner est une application desktop communautaire, gratuite et non officielle pour planifier n'importe quelle liste d'items et de crafts DOFUS.

![Icône CraftPlanner](assets/app-icon.png)

## Présentation

CraftPlanner transforme une liste libre d'objets DOFUS en plan de collecte et de fabrication exploitable. L'application reconnaît les items, additionne les doublons, ajoute les panoplies complètes et décompose récursivement les recettes pour distinguer ce qui doit être crafté de ce qui doit être directement obtenu.

La recherche, les calculs et les images lisent la base commune entretenue par DofusCompanion dans le profil Windows de l'utilisateur. CraftPlanner attend qu'une opération commune déjà en cours se termine avant de relire le catalogue. Si le catalogue n'est pas encore présent, lancez DofusCompanion pour synchroniser les données.

## Fonctionnalités

- Recherche locale parmi les équipements, consommables, ressources et panoplies.
- Collage de listes avec quantités, fautes légères, commentaires entre parenthèses et choix avec `ou`.
- Ajout d'une panoplie complète sous forme d'items individuels.
- Agrégation exacte des doublons et classement automatique par catégorie.
- Quantités possédées ajustables au clavier ou à la molette au survol.
- Cases à cocher synchronisées avec les quantités, sans double comptage.
- Plan de craft récursif : base à craft, sous-crafts, ingrédients et items non craftables.
- Verrouillage logique des crafts déjà validés pour éviter les incohérences de calcul.
- Tri enrichi des ressources par récoltables, origines de monstres, familles, types et ordre alphabétique.
- Liens directs vers les fiches DofusDB.
- Modes clair et sombre.
- Lecture du catalogue et des images partagés, sans copie complète ni moteur de synchronisation dans CraftPlanner.
- Mises à jour de CraftPlanner gérées par DofusCompanion à partir des releases signées.

## Utilisation

1. Rechercher un item ou une panoplie, ou coller directement une liste complète.
2. Ajuster les quantités requises dans la liste sélectionnée.
3. Indiquer progressivement les quantités déjà possédées.
4. Ouvrir le plan de craft pour suivre les crafts principaux, sous-crafts et ingrédients agrégés.

Les items terminés descendent automatiquement en bas de leur colonne. Les quantités et coches sont conservées entre les lancements.

## Données hors ligne

La base locale commune est stockée dans :

```text
%LOCALAPPDATA%\DofusCompanionData
```

Elle contient le catalogue DofusDB, les recettes, les panoplies et les images utiles entretenus par DofusCompanion. CraftPlanner lit le catalogue et les images, et n'écrit ni ne supprime ces fichiers partagés. Il attend le verrou `sync.lock` avant de relire les données si DofusCompanion ou un installateur effectue une opération commune.

Les listes sélectionnées, les quantités possédées et les cases de craft restent dans l'état local `craftplanner-state`. Les exclusions de recettes et d'items, les remplacements de catalogue et les métadonnées de tri restent des fichiers propres à CraftPlanner sous `public/data`. Ils ne sont pas remplacés par la synchronisation commune.

## Installation et mise à jour

Installez et mettez à jour CraftPlanner depuis [DofusCompanion](https://github.com/jdtaccounts-create/DofusCompanion). Le launcher récupère les releases signées et gère leur installation.

## Désinstallation

La désinstallation Windows retire l'application installée. Le dossier `%LOCALAPPDATA%\DofusCompanionData` n'est pas supprimé automatiquement, car il peut être partagé par plusieurs outils locaux utilisant les mêmes données DOFUS.

Pour tout supprimer après avoir désinstallé les outils concernés, supprimer manuellement :

```text
%LOCALAPPDATA%\DofusCompanionData
```

## Développement local

```powershell
npm install
npm test
npm run smoke
npm run build
npm run dev
```

Ouvrir ensuite `http://127.0.0.1:5175`.

Le workflow GitHub Actions `Windows CI` exécute les tests et compile l'application sur un runner Windows MSVC, sans produire ni publier de release.

## Publication

La procédure de build signé et de release est décrite dans [RELEASE.md](RELEASE.md). La clé privée de signature ne doit jamais être affichée ni commitée.

## Crédits et droits

CraftPlanner n'est affilié ni à Ankama ni à DofusDB. Les crédits détaillés, conditions d'utilisation des données et mentions de droits figurent dans [NOTICE.md](NOTICE.md).
