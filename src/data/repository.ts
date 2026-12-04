import type { CatalogData, ResourceOrigin, HarvestableResource } from '../domain/types'
import { loadStoredCatalog } from './storage'
import { applyCuratedOverrides } from './curated'

async function loadSortMetadata(): Promise<Pick<CatalogData, 'sortMetadata'>> {
  const [harvestables, resourceOrigins] = await Promise.all([
    fetch('/data/generated/harvestable_resources.json').then((response) => response.json()).catch(() => ({})) as Promise<Record<string, HarvestableResource>>,
    fetch('/data/generated/resource_origins.json').then((response) => response.json()).catch(() => ({})) as Promise<Record<string, ResourceOrigin>>,
  ])
  return { sortMetadata: { harvestables, resourceOrigins } }
}

function stripBundledImagePaths(data: CatalogData): CatalogData {
  const items = Object.fromEntries(Object.entries(data.items || {}).map(([id, item]) => {
    if (!item.image_path || item.image_path.startsWith('http://') || item.image_path.startsWith('https://')) return [id, item]
    return [id, { ...item, image_path: '' }]
  }))
  return { ...data, items }
}

export async function loadCatalogData(): Promise<CatalogData> {
  const stored = await loadStoredCatalog().catch(() => null)
  const sortMetadata = await loadSortMetadata()
  if (stored) {
    return applyCuratedOverrides({ ...stripBundledImagePaths(stored), ...sortMetadata })
  }
  return applyCuratedOverrides({
    items: {},
    recipes: {},
    itemSets: {},
    metadata: { shared_sync_state: 'bootstrap' },
    ...sortMetadata,
  })
}
