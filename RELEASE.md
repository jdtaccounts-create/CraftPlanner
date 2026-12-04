# Publication de CraftPlanner

## Identité et signatures

- Dépôt GitHub : `jdtaccounts-create/CraftPlanner`
- Identifiant Tauri : `fr.moufle.craftplanner`
- Clé privée de signature locale : `C:\Users\Moufle\.tauri\updater-keys\craftplanner.key`
- Clé publique : enregistrée dans `src-tauri/tauri.conf.json`

Ne jamais afficher ni commiter le contenu de la clé privée. La clé sert à signer
les artefacts de release consommés par DofusCompanion.

## Chaîne de release

1. Mettre à jour la version dans `package.json`, `package-lock.json`, `src-tauri/Cargo.toml` et `src-tauri/tauri.conf.json`.
2. Exécuter `npm run build` et les vérifications de release prévues sous Windows.
3. Charger `TAURI_SIGNING_PRIVATE_KEY` seulement pendant la création du paquet signé.
4. Générer l’installateur Windows signé et ses artefacts Tauri updater.
5. Générer/vérifier `latest.json`, qui décrit l’installateur et sa signature.
6. Joindre l’installateur et `latest.json` à la release GitHub de la version.

Le format d’artefacts signés, la clé publique, `createUpdaterArtifacts` et
`release:latest` restent nécessaires au canal consommé par DofusCompanion.
CraftPlanner ne contient plus l’updater Tauri d’exécution : seul DofusCompanion
recherche, télécharge et installe les versions de CraftPlanner. Les informations
`plugins.updater` dans la configuration préservent la compatibilité des artefacts;
l’interface de CraftPlanner ne consulte pas ce flux.

## Commandes Windows

```powershell
npm ci
npm run build

$env:TAURI_SIGNING_PRIVATE_KEY = Get-Content -Raw "C:\Users\Moufle\.tauri\updater-keys\craftplanner.key"
npm run tauri -- build
Remove-Item Env:\TAURI_SIGNING_PRIVATE_KEY

npm run release:latest
```

Pour une réinstallation silencieuse locale de l’installateur NSIS, utiliser
`/S /currentuser`.


Avant une release ou une CI isolée, remplacer la dépendance locale temporaire
`file:../DofusCompanionUI-rebuild` par une référence versionnée distribuée du
package partagé, puis mettre à jour `package-lock.json`. Le lien local ne se
résout que dans les worktrees de ce workspace.

## Données partagées

CraftPlanner lit le catalogue et les images de
`%LOCALAPPDATA%\DofusCompanionData`. DofusCompanion possède la synchronisation,
les verrous de synchronisation et l’installation/mise à jour des applications.
CraftPlanner conserve son plan, son thème et son état local.
