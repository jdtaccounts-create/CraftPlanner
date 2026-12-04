# Changelog

## Non publié — migration vers le catalogue commun

- CraftPlanner lit le catalogue et les images depuis `%LOCALAPPDATA%\DofusCompanionData` et attend les opérations communes actives.
- La synchronisation DofusDB et le moteur Sync embarqué ont été retirés ; DofusCompanion est le propriétaire de ces données.
- Les listes, quantités possédées, coches et données curatées propres à CraftPlanner restent conservées.
- Interface reconstruite avec DofusCompanionUI; cases et actions d’identité expérimentales en attente de revue.
- DofusCompanion possède l’installation et la mise à jour de CraftPlanner; les artefacts signés restent distribués par `latest.json`.

## 0.1.0 - 2026-06-12

Première version publique de CraftPlanner.

- Planification libre d'items et de panoplies DOFUS.
- Parseur de listes tolérant avec gestion des choix alternatifs.
- Quantités possédées et coches synchronisées.
- Plan de craft récursif avec sous-crafts et ingrédients agrégés.
- Catalogue, recettes et images disponibles hors ligne.
- Synchronisation DofusDB et mises à jour automatiques signées.
