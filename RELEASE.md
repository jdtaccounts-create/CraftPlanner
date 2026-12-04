# Publication de CraftPlanner

## Identité et signatures

- Dépôt GitHub : `jdtaccounts-create/CraftPlanner`
- Identifiant Tauri : `fr.moufle.craftplanner`
- Clé privée de signature locale : `$env:USERPROFILE\.tauri\updater-keys\craftplanner.key`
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

$env:TAURI_SIGNING_PRIVATE_KEY = Get-Content -Raw "$env:USERPROFILE\.tauri\updater-keys\craftplanner.key"
npm run tauri -- build
Remove-Item Env:\TAURI_SIGNING_PRIVATE_KEY

npm run release:latest
```

Pour une réinstallation silencieuse locale de l’installateur NSIS, utiliser
`/S /currentuser`.


Le package partagé est épinglé à la révision de revue 092485a5a610c41fcaf20c19daba1cf51f44d499. Si DofusCompanionUI reste privé, configure le secret Actions DOFUSCOMPANION_UI_READ_TOKEN avec seulement Contents: Read sur ce dépôt; si le dépôt est public, ce secret est inutile.

## Données partagées

CraftPlanner lit le catalogue et les images de
`%LOCALAPPDATA%\DofusCompanionData`. DofusCompanion possède la synchronisation,
les verrous de synchronisation et l’installation/mise à jour des applications.
CraftPlanner conserve son plan, son thème et son état local.

## GitHub Actions

La release Windows est publiée automatiquement lorsqu’un tag `v0.1.12` est poussé.
Le workflow exige un secret Actions `TAURI_SIGNING_PRIVATE_KEY` propre à ce dépôt
et accepte le secret facultatif `TAURI_SIGNING_PRIVATE_KEY_PASSWORD` si la clé est
protégée. Il publie l’installateur NSIS signé et `latest.json` pour DofusCompanion. Le build
CI de vérification produit séparément un installateur non signé, sans clé privée.
