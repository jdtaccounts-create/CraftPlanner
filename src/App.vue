<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue'
import { Notify } from 'quasar'
import { DcAction, DcField, DcFrostOverlay, DcFrostPanel, DcScrollArea } from '@dofus-companion/ui'
import { DcCheckControl, DcItemAction } from '@dofus-companion/ui/experimental'
import { createCatalogSearchIndex, itemCategory, searchCatalog } from './domain/catalog'
import { buildCraftPlan, craftPlanLines } from './domain/craft'
import { allocateOwned, setCraftLineAllocation, setCraftLineComplete, setOwned, type OwnedQuantities } from './domain/possession'
import { compareCatalogItems, compareCraftLines as compareResourceCraftLines } from './domain/resourceSort'
import { addItemSet, addSelectedItem, parseItemList, setSelectedQuantity, type ParsedChoice, type ParsedChoiceOption } from './domain/selection'
import { ITEM_CATEGORIES, type CatalogData, type CraftLine, type ItemCategory, type SelectedItem } from './domain/types'
import { loadCatalogData } from './data/repository'
import {
  loadCachedImagesForIds,
  loadPlannerState,
  readSharedSyncLock,
  savePlannerState,
  type SharedSyncLock,
} from './data/storage'

const data = shallowRef<CatalogData | null>(null)
const selected = ref<SelectedItem[]>([])
const owned = ref<OwnedQuantities>({})
const craftCheckedKeys = ref<Set<string>>(new Set())
const pendingChoices = ref<ParsedChoice[]>([])
const query = ref('')
const searchOpen = ref(false)
const theme = ref<'dark' | 'light'>('dark')
const craftOpen = ref(false)
const loading = ref(true)
const status = ref('Chargement des données locales...')
const cachedImageUrls = ref<Map<number, string>>(new Map())
let overflowFrame: number | undefined
let saveStateTimer: number | undefined
let wheelQuantityLockUntil = 0
const WHEEL_QUANTITY_LOCK_MS = 650
const quantityFormatter = new Intl.NumberFormat('fr-FR')
const EXTERNAL_SYNC_IDLE_CONFIRM_MS = 3500

const syncVisible = ref(false)
const syncPhase = ref('Attente des données communes...')

function persistPlannerState(): void {
  void savePlannerState({ selected: selected.value, owned: owned.value, craftCheckedKeys: [...craftCheckedKeys.value] })
}

const searchIndex = computed(() => data.value ? createCatalogSearchIndex(data.value.items, data.value.itemSets) : null)
const results = computed(() => searchIndex.value && data.value ? searchCatalog(searchIndex.value, query.value, 50, (a, b) => compareCatalogItems(data.value!, a, b)) : [])
const showSearchResults = computed(() => searchOpen.value && query.value && results.value.length)
const plan = computed(() => data.value ? buildCraftPlan(data.value, selected.value) : null)
const allCraftLines = computed(() => plan.value ? craftPlanLines(plan.value) : [])
const craftAllocations = computed(() => allocateOwned(allCraftLines.value, owned.value))
const syncLocked = computed(() => syncVisible.value)
function addCoveredDependencies(covered: Map<number, number>, line: CraftLine, progress: number): void {
  if (!plan.value || progress <= 0 || line.quantity <= 0) return
  Object.entries(plan.value.dependencies[line.lineKey] || {}).forEach(([itemId, quantity]) => {
    const coveredQuantity = Math.round((Number(quantity) * progress) / line.quantity)
    if (!coveredQuantity) return
    covered.set(Number(itemId), (covered.get(Number(itemId)) || 0) + coveredQuantity)
  })
}

const coveredByItemId = computed(() => {
  const covered = new Map<number, number>()
  if (!plan.value) return covered
  allCraftLines.value.forEach((line) => {
    if (line.role !== 'direct' && line.role !== 'subcraft') return
    addCoveredDependencies(covered, line, craftOwned(line))
  })
  return covered
})
const craftCoverageAllocations = computed(() => {
  const consumed = new Map<number, number>()
  return Object.fromEntries(allCraftLines.value.map((line) => {
    if (line.role === 'direct' || line.role === 'noncraftable') return [line.lineKey, 0]
    const alreadyAllocated = consumed.get(line.itemId) || 0
    const allocation = Math.min(Math.max((coveredByItemId.value.get(line.itemId) || 0) - alreadyAllocated, 0), line.quantity)
    consumed.set(line.itemId, alreadyAllocated + allocation)
    return [line.lineKey, allocation]
  }))
})

const entries = computed(() => selected.value.map((entry) => ({
  ...entry,
  item: data.value?.items[String(entry.itemId)],
})).filter((entry) => entry.item)
  .sort((a, b) => Number(entryDone(a.itemId, a.quantity)) - Number(entryDone(b.itemId, b.quantity))))

const grouped = computed(() => {
  const groups = Object.fromEntries(ITEM_CATEGORIES.map((category) => [category, [] as typeof entries.value]))
  entries.value.forEach((entry) => {
    const category = itemCategory(entry.item!)
    if (category) groups[category].push(entry)
  })
  ITEM_CATEGORIES.forEach((category) => groups[category].sort((a, b) =>
    Number(entryDone(a.itemId, a.quantity)) - Number(entryDone(b.itemId, b.quantity))
      || compareCatalogItems(data.value!, a.item!, b.item!)))
  return groups
})

const craftSections = computed(() => plan.value ? [
  { key: 'direct', title: 'Base à craft', lines: sortCraftLines(plan.value.direct) },
  { key: 'subcrafts', title: 'Sous-crafts', lines: sortCraftLines(plan.value.subcrafts) },
  { key: 'ingredients', title: 'Ingrédients', lines: sortCraftLines([...plan.value.ingredients, ...plan.value.noncraftable]) },
] : [])
const currentChoice = computed(() => pendingChoices.value[0] || null)

function categoryTitle(category: ItemCategory): string {
  return category === 'Equipement' ? 'Équipements' : `${category}s`
}

function imageUrl(path: string, itemId?: number): string {
  if (itemId && cachedImageUrls.value.has(itemId)) return cachedImageUrls.value.get(itemId)!
  if (!path) return ''
  if (/^https?:\/\//.test(path)) return ''
  return `/${path.replace(/\\/g, '/')}`
}

function setImagePath(itemIds: number[]): string {
  return data.value?.items[String(itemIds[0])]?.image_path || ''
}

function isTauriRuntime(): boolean {
  return '__TAURI_INTERNALS__' in window
}

function isSmokeMode(): boolean {
  try {
    return sessionStorage.getItem('craftplanner-smoke-mode') === '1'
  } catch {
    return false
  }
}

async function openDofusDb(itemId: number): Promise<void> {
  const url = `https://dofusdb.fr/database/object/${itemId}`
  if ('__TAURI_INTERNALS__' in window) {
    try {
      const { invoke } = await import('@tauri-apps/api/core')
      await invoke('open_external_url', { url })
      return
    } catch {
      // Browser fallback below.
    }
  }
  window.open(url, '_blank', 'noopener,noreferrer')
}

function addItem(itemId: number, quantity = 1): void {
  selected.value = addSelectedItem(selected.value, itemId, quantity)
  query.value = ''
  searchOpen.value = false
  status.value = 'Item ajouté'
}

function addSet(itemIds: number[], name: string): void {
  selected.value = addItemSet(selected.value, itemIds)
  query.value = ''
  searchOpen.value = false
  status.value = `${name} ajoutée : ${formatQuantity(itemIds.length)} items`
}

function changeRequired(itemId: number, quantity: number): void {
  selected.value = setSelectedQuantity(selected.value, itemId, quantity)
}

function adjustRequired(event: WheelEvent, itemId: number, quantity: number): void {
  event.preventDefault()
  changeRequired(itemId, quantity + (event.deltaY < 0 ? 1 : -1))
}

function totalNeed(itemId: number): number {
  return allCraftLines.value.filter((line) => line.itemId === itemId).reduce((total, line) => total + line.quantity, 0)
}

function formatQuantity(value: number): string {
  return quantityFormatter.format(Math.max(0, Math.floor(Number(value) || 0)))
}

function catalogLoadedStatus(): string {
  if (!data.value) return 'Catalogue indisponible'
  const itemCount = Object.keys(data.value.items).length
  if (!itemCount) return 'Catalogue commun absent — lance DofusCompanion pour synchroniser les données.'
  return `${formatQuantity(itemCount)} items, ${formatQuantity(Object.keys(data.value.recipes).length)} recettes, ${formatQuantity(Object.keys(data.value.itemSets).length)} panoplies chargés`
}

function visibleImageIds(): number[] {
  const ids = [
    ...results.value.map((result) => result.kind === 'item' ? result.item.id : result.itemSet.item_ids[0]),
    ...entries.value.map((entry) => entry.itemId),
    ...craftSections.value.flatMap((section) => section.lines.map((line) => line.itemId)),
    ...pendingChoices.value.flatMap((choice) =>
      choice.options.flatMap((option) => option.entries.map((entry) => entry.itemId))),
  ]
  return ids.filter((id): id is number => Number.isFinite(id))
}

async function ensureCachedImageUrlsForIds(itemIds: Iterable<number>): Promise<void> {
  const source = data.value
  if (!source) return
  const ids = [...new Set([...itemIds].map((id) => Number(id)).filter(Number.isFinite))]
    .filter((itemId) => !cachedImageUrls.value.has(itemId))
    .filter((itemId) => {
      const item = source.items[String(itemId)]
      return item && !item.image_path && item.image_url
    })
  if (!ids.length) return
  const cached = await loadCachedImagesForIds(ids).catch(() => [])
  if (!cached.length) return
  const next = new Map(cachedImageUrls.value)
  cached.forEach(({ itemId, blob }) => {
    if (!next.has(itemId)) next.set(itemId, URL.createObjectURL(blob))
  })
  cachedImageUrls.value = next
}

async function ensureVisibleCachedImageUrls(): Promise<void> {
  await ensureCachedImageUrlsForIds(visibleImageIds())
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => window.setTimeout(resolve, ms))
}

function externalSyncMessage(lock: SharedSyncLock): string {
  if (lock.phase === 'app-update') {
    return `DofusCompanion installe ou met à jour une application. CraftPlanner attend la fin de l’opération commune...`
  }
  return `${lock.app} met à jour les données communes. CraftPlanner attend la fin de l'opération...`
}

async function waitForExternalSharedSync(lock: SharedSyncLock): Promise<void> {
  syncVisible.value = true
  let activeLock: SharedSyncLock | null = lock
  try {
    while (activeLock) {
      syncPhase.value = externalSyncMessage(activeLock)
      status.value = syncPhase.value
      await sleep(2000)
      activeLock = await readSharedSyncLock()
      if (!activeLock) {
        syncPhase.value = 'Vérification de la fin de l’opération commune...'
        await sleep(EXTERNAL_SYNC_IDLE_CONFIRM_MS)
        activeLock = await readSharedSyncLock()
      }
    }
    data.value = await loadCatalogData()
    await ensureVisibleCachedImageUrls().catch(() => {})
  } finally {
    syncVisible.value = false
  }
}

async function waitForStartupSharedSync(): Promise<boolean> {
  if (!isTauriRuntime()) return false
  const lock = await readSharedSyncLock()
  if (!lock) return false
  await waitForExternalSharedSync(lock)
  return true
}

function entryOwned(itemId: number): number {
  return craftAllocations.value[`direct:${itemId}`] || craftAllocations.value[`noncraftable:${itemId}`] || 0
}

function changeEntryOwned(itemId: number, quantity: number, maximum: number): void {
  const desired = Math.max(0, Math.min(Math.floor(Number(quantity) || 0), maximum))
  const globalQuantity = (owned.value[itemId] || 0) + desired - entryOwned(itemId)
  owned.value = setOwned(owned.value, itemId, globalQuantity, totalNeed(itemId))
}

function entryDone(itemId: number, maximum: number): boolean {
  return entryOwned(itemId) >= maximum
}

function craftOwned(line: CraftLine): number {
  return craftAllocations.value[line.lineKey] || 0
}

function craftCovered(line: CraftLine): number {
  return craftCoverageAllocations.value[line.lineKey] || 0
}

function craftProgress(line: CraftLine): number {
  return Math.min(line.quantity, craftOwned(line) + craftCovered(line))
}

function craftLineChecked(line: CraftLine): boolean {
  return craftProgress(line) >= line.quantity
}

function sortCraftLines(lines: CraftLine[]): CraftLine[] {
  return [...lines].sort((a, b) =>
    Number(craftProgress(a) >= a.quantity) - Number(craftProgress(b) >= b.quantity)
      || (data.value ? compareResourceCraftLines(data.value, a, b) : a.name.localeCompare(b.name, 'fr')))
}

function setCraftLineChecked(line: CraftLine, checked: boolean): void {
  if (line.role === 'direct' || line.role === 'subcraft') {
    const next = new Set(craftCheckedKeys.value)
    if (checked) next.add(line.lineKey)
    else next.delete(line.lineKey)
    craftCheckedKeys.value = next
  }
  owned.value = setCraftLineComplete(owned.value, allCraftLines.value, line.lineKey, checked)
}

function changeCraftOwned(line: CraftLine, quantity: number): void {
  const desiredProgress = Math.max(0, Math.min(Math.floor(Number(quantity) || 0), line.quantity))
  const desiredOwned = Math.max(0, desiredProgress - craftCovered(line))
  const nextOwned = setCraftLineAllocation(owned.value, allCraftLines.value, line.lineKey, desiredOwned)
  const nextAllocation = allocateOwned(allCraftLines.value, nextOwned)[line.lineKey] || 0
  const nextProgress = Math.min(line.quantity, nextAllocation + craftCovered(line))
  owned.value = nextOwned
  if (line.role !== 'direct' && line.role !== 'subcraft') return
  const next = new Set(craftCheckedKeys.value)
  if (nextProgress >= line.quantity) next.add(line.lineKey)
  else next.delete(line.lineKey)
  craftCheckedKeys.value = next
}

function handleOwnedInputWheel(event: WheelEvent): void {
  const input = (event.target as HTMLElement | null)?.closest<HTMLInputElement>('.owned-input[data-wheel-kind]')
  if (!input) return
  event.preventDefault()
  event.stopPropagation()
  if (Date.now() < wheelQuantityLockUntil) return
  const delta = event.deltaY < 0 ? 1 : -1
  if (input.dataset.wheelKind === 'entry') {
    const itemId = Number(input.dataset.itemId)
    const maximum = Number(input.dataset.maximum || 0)
    if (itemId && maximum) {
      const wasDone = entryDone(itemId, maximum)
      changeEntryOwned(itemId, entryOwned(itemId) + delta, maximum)
      if (wasDone !== entryDone(itemId, maximum)) wheelQuantityLockUntil = Date.now() + WHEEL_QUANTITY_LOCK_MS
    }
    return
  }
  if (input.dataset.wheelKind === 'craft') {
    const lineKey = input.dataset.lineKey
    const line = allCraftLines.value.find((candidate) => candidate.lineKey === lineKey)
    if (line) {
      const wasDone = craftProgress(line) >= line.quantity
      changeCraftOwned(line, craftProgress(line) + delta)
      if (wasDone !== (craftProgress(line) >= line.quantity)) wheelQuantityLockUntil = Date.now() + WHEEL_QUANTITY_LOCK_MS
    }
  }
}

async function pasteItems(): Promise<void> {
  if (!data.value) return
  try {
    let text = ''
    if ('__TAURI_INTERNALS__' in window) {
      const { invoke } = await import('@tauri-apps/api/core')
      text = await invoke<string>('read_clipboard')
    } else {
      text = await navigator.clipboard.readText()
    }
    addParsedItems(text)
  } catch {
    status.value = 'Lecture du presse-papier indisponible'
    Notify.create({ type: 'warning', message: 'Lecture du presse-papier indisponible. Colle directement la liste dans la barre de recherche avec Ctrl+V.' })
  }
}

function addParsedItems(text: string, parsed = data.value ? parseItemList(data.value.items, data.value.itemSets, text) : null): void {
  if (!data.value) return
  if (!parsed) return
  parsed.found.forEach((entry) => { selected.value = addSelectedItem(selected.value, entry.itemId, entry.quantity) })
  pendingChoices.value = [...pendingChoices.value, ...parsed.choices]
  status.value = `${formatQuantity(parsed.matchedLines)} ligne(s) reconnue(s), ${formatQuantity(parsed.found.length)} item(s) ajouté(s)${parsed.matchedSets ? ` dont ${formatQuantity(parsed.matchedSets)} panoplie(s)` : ''}${parsed.choices.length ? `, ${formatQuantity(parsed.choices.length)} choix requis` : ''}${parsed.missed.length ? `, ${formatQuantity(parsed.missed.length)} ignorée(s)` : ''}`
  Notify.create({
    type: parsed.matchedLines ? (parsed.missed.length ? 'warning' : 'positive') : 'negative',
    message: status.value,
    caption: parsed.missed.length ? `Non reconnus ou ambigus : ${parsed.missed.slice(0, 3).join(' · ')}` : undefined,
    timeout: parsed.missed.length ? 6500 : 2500,
  })
}

function selectParsedChoice(option: ParsedChoiceOption): void {
  option.entries.forEach((entry) => {
    selected.value = addSelectedItem(selected.value, entry.itemId, entry.quantity)
  })
  pendingChoices.value = pendingChoices.value.slice(1)
}

function skipParsedChoice(): void {
  pendingChoices.value = pendingChoices.value.slice(1)
}

function pasteIntoSearch(event: ClipboardEvent): void {
  const text = event.clipboardData?.getData('text/plain') || ''
  if (!text || !data.value) return
  const parsed = parseItemList(data.value.items, data.value.itemSets, text)
  const looksLikeList = text.includes('\n') || text.includes('\t') || /[;,\r]/.test(text) || parsed.matchedLines > 0
  if (!looksLikeList) return
  event.preventDefault()
  query.value = ''
  addParsedItems(text, parsed)
}

function clearAll(): void {
  selected.value = []
  owned.value = {}
  craftCheckedKeys.value = new Set()
  pendingChoices.value = []
  craftOpen.value = false
  status.value = 'Liste vidée'
}

function toggleTheme(): void {
  theme.value = theme.value === 'dark' ? 'light' : 'dark'
  document.documentElement.dataset.theme = theme.value
  localStorage.setItem('craftplanner-theme', theme.value)
}

function progress(category: ItemCategory): string {
  const rows = grouped.value[category]
  return `${formatQuantity(rows.filter((entry) => entryDone(entry.itemId, entry.quantity)).length)}/${formatQuantity(rows.length)}`
}

function quantityTotalWidth(category: ItemCategory): string {
  const chars = grouped.value[category].reduce((maximum, entry) =>
    Math.max(maximum, formatQuantity(entry.quantity).length), 1)
  return `${10 + chars * 8}px`
}

function quantityInputWidthForValues(values: number[]): string {
  const chars = values.reduce((maximum, value) => Math.max(maximum, String(Math.max(0, Math.floor(value))).length), 1)
  return `${Math.max(42, 14 + chars * 8)}px`
}

function quantityInputWidth(category: ItemCategory): string {
  return quantityInputWidthForValues(grouped.value[category].map((entry) => entry.quantity))
}

function craftQuantityTotalWidth(lines: CraftLine[]): string {
  const chars = lines.reduce((maximum, line) => Math.max(maximum, formatQuantity(line.quantity).length), 1)
  return `${10 + chars * 8}px`
}

function craftQuantityInputWidth(lines: CraftLine[]): string {
  return quantityInputWidthForValues(lines.map((line) => line.quantity))
}

function updateScrollClasses(): void {
  document.querySelectorAll<HTMLElement>('.selection-list, .item-list, .craft-list').forEach((list) => {
    list.classList.toggle('has-scroll', list.scrollHeight > list.clientHeight + 1)
  })
}

watch([selected, craftOpen], () => {
  void nextTick(() => {
    if (overflowFrame) cancelAnimationFrame(overflowFrame)
    overflowFrame = requestAnimationFrame(updateScrollClasses)
  })
}, { deep: true, flush: 'post' })

watch([selected, owned, craftCheckedKeys], () => {
  if (saveStateTimer) window.clearTimeout(saveStateTimer)
  saveStateTimer = window.setTimeout(persistPlannerState, 120)
}, { flush: 'post' })

watch(
  () => visibleImageIds().join(','),
  () => {
    void ensureVisibleCachedImageUrls()
  },
  { flush: 'post' },
)

onMounted(async () => {
  window.addEventListener('wheel', handleOwnedInputWheel, { capture: true, passive: false })
  window.addEventListener('beforeunload', persistPlannerState)
  theme.value = localStorage.getItem('craftplanner-theme') === 'light' ? 'light' : 'dark'
  document.documentElement.dataset.theme = theme.value
  try {
    const loadedFromSharedSync = !isSmokeMode() && await waitForStartupSharedSync()
    if (!loadedFromSharedSync || !data.value) {
      data.value = await loadCatalogData()
    }
    const saved = await loadPlannerState().catch(() => null)
    if (saved) {
      selected.value = saved.selected || []
      owned.value = saved.owned || {}
      craftCheckedKeys.value = new Set(saved.craftCheckedKeys || [])
    }
    await ensureVisibleCachedImageUrls()
    status.value = catalogLoadedStatus()
  } catch (error) {
    status.value = `Chargement impossible : ${String(error)}`
  } finally {
    loading.value = false
  }
})

onBeforeUnmount(() => {
  window.removeEventListener('wheel', handleOwnedInputWheel, { capture: true })
  window.removeEventListener('beforeunload', persistPlannerState)
  persistPlannerState()
})
</script>

<template>
  <main class="planner-app" @click="searchOpen = false">
    <header class="planner-header">
      <div class="brand-block"><span class="brand-mark material-icons" aria-hidden="true">construction</span><div><p class="brand-eyebrow">DOFUS COMPANION</p><h1>CraftPlanner</h1></div></div>
      <p class="status-line" role="status" aria-live="polite">{{ syncVisible ? syncPhase : status }}</p>
      <nav class="header-actions" aria-label="Actions de CraftPlanner">
        <DcAction variant="text" @click="toggleTheme"><span class="material-icons" aria-hidden="true">{{ theme === 'dark' ? 'light_mode' : 'dark_mode' }}</span><span>{{ theme === 'dark' ? 'Mode clair' : 'Mode sombre' }}</span></DcAction>
        <DcAction variant="text" @click.stop="pasteItems"><span class="material-icons" aria-hidden="true">content_paste</span><span>Coller une liste</span></DcAction>
        <DcAction variant="icon" tone="destructive" aria-label="Vider la sélection" title="Vider la sélection" @click.stop="clearAll"><span class="material-icons" aria-hidden="true">delete_sweep</span></DcAction>
      </nav>
    </header>

    <section v-if="syncVisible" class="status-card" role="status" aria-live="polite"><span class="material-icons" aria-hidden="true">sync</span><div><strong>{{ syncPhase }}</strong><p>Le launcher termine son opération commune avant la relecture du catalogue.</p></div></section>

    <section class="planner-workspace" :class="{ 'craft-open': craftOpen }">
      <DcFrostPanel as="aside" class="workspace-panel selection-panel" :style="{ '--dc-surface-radius': 'var(--dc-radius-envelope)' }">
        <header class="panel-heading"><div><p class="section-eyebrow">PRÉPARATION</p><h2>Sélection</h2></div><span class="count-badge">{{ formatQuantity(selected.length) }}</span></header>
        <div class="search-controls" @click.stop><label class="field-label" for="craft-search">Rechercher un item ou une panoplie</label><DcField id="craft-search" v-model="query" class="search-field" variant="search" placeholder="Ex. Coiffe du Bouftou…" :disabled="syncLocked" @focus="searchOpen = true" @update:model-value="searchOpen = true" @paste="pasteIntoSearch" /></div>
        <div v-if="showSearchResults" class="results-panel">
          <p class="list-heading">Résultats · {{ formatQuantity(results.length) }}</p>
          <DcScrollArea label="Résultats de recherche" :gap="8" class="results-scroll">
            <DcItemAction v-for="result in results" :key="result.kind === 'item' ? `i:${result.item.id}` : `s:${result.itemSet.id}`" class="result-row" :disabled="syncLocked" @click="result.kind === 'item' ? addItem(result.item.id) : addSet(result.itemSet.item_ids, result.itemSet.name)">
              <template #media><img v-if="imageUrl(result.kind === 'item' ? result.item.image_path : setImagePath(result.itemSet.item_ids), result.kind === 'item' ? result.item.id : result.itemSet.item_ids[0])" :src="imageUrl(result.kind === 'item' ? result.item.image_path : setImagePath(result.itemSet.item_ids), result.kind === 'item' ? result.item.id : result.itemSet.item_ids[0])" alt=""><span v-else class="material-icons" aria-hidden="true">{{ result.kind === 'item' ? 'inventory_2' : 'apps' }}</span></template>
              {{ result.kind === 'item' ? result.item.name : result.itemSet.name }}
              <template #metadata>{{ result.kind === 'item' ? result.item.type_name || result.item.raw_type : `${formatQuantity(result.itemSet.item_ids.length)} items` }}</template>
              <template #trailing><span class="material-icons" aria-hidden="true">add</span></template>
            </DcItemAction>
          </DcScrollArea>
        </div>
        <div class="selected-heading"><h3>Items à préparer</h3><span>{{ formatQuantity(entries.length) }} sélectionnés</span></div>
        <DcScrollArea label="Items sélectionnés" :gap="8" class="selected-list">
          <p v-if="!entries.length" class="empty-state">Ajoute des items, une panoplie ou colle une liste.</p>
          <article v-for="entry in entries" :key="entry.itemId" class="selected-row">
            <DcItemAction class="selected-item-action" @click="openDofusDb(entry.itemId)"><template #media><img v-if="imageUrl(entry.item!.image_path, entry.itemId)" :src="imageUrl(entry.item!.image_path, entry.itemId)" alt=""><span v-else class="material-icons" aria-hidden="true">inventory_2</span></template>{{ entry.item!.name }}<template #metadata>{{ entry.item!.type_name || entry.item!.raw_type }}</template></DcItemAction>
            <DcField type="number" variant="text" min="0" :model-value="entry.quantity" aria-label="Quantité requise" class="quantity-input" @wheel.stop="adjustRequired($event, entry.itemId, entry.quantity)" @change="changeRequired(entry.itemId, Number(($event.target as HTMLInputElement).value))" />
            <DcAction tone="destructive" aria-label="Retirer cet item" title="Retirer cet item" @click="changeRequired(entry.itemId, 0)"><span class="material-icons" aria-hidden="true">close</span></DcAction>
          </article>
        </DcScrollArea>
      </DcFrostPanel>

      <section class="category-board" aria-label="Ressources par catégorie">
        <header class="board-heading"><div><p class="section-eyebrow">RESSOURCES</p><h2>À récupérer</h2></div><span>{{ formatQuantity(entries.length) }} objectifs</span></header>
        <div class="category-grid">
          <DcFrostPanel v-for="category in ITEM_CATEGORIES" :key="category" as="section" class="category-panel" :style="{ '--quantity-total-width': quantityTotalWidth(category), '--owned-input-width': quantityInputWidth(category), '--dc-surface-radius': 'var(--dc-radius-envelope)' }">
            <header class="category-heading"><h3>{{ categoryTitle(category) }}</h3><span class="count-badge">{{ progress(category) }}</span></header>
            <DcScrollArea v-if="grouped[category].length" :label="categoryTitle(category)" :gap="8" class="item-list">
              <article v-for="entry in grouped[category]" :key="entry.itemId" class="item-row" :class="{ done: entryDone(entry.itemId, entry.quantity) }" :data-item-id="entry.itemId">
                <DcCheckControl :model-value="entryDone(entry.itemId, entry.quantity)" :disabled="syncLocked" :aria-label="`Objectif atteint : ${entry.item!.name}`" @update:model-value="changeEntryOwned(entry.itemId, $event ? entry.quantity : 0, entry.quantity)" />
                <div class="quantity-control"><DcField class="owned-input" type="number" variant="text" min="0" :max="entry.quantity" :model-value="entryOwned(entry.itemId)" aria-label="Quantité possédée" data-wheel-kind="entry" :data-item-id="entry.itemId" :data-maximum="entry.quantity" @change="changeEntryOwned(entry.itemId, Number(($event.target as HTMLInputElement).value), entry.quantity)" /><span class="quantity-total">/ {{ formatQuantity(entry.quantity) }}</span></div>
                <DcItemAction class="item-identity" @click="openDofusDb(entry.itemId)"><template #media><img v-if="imageUrl(entry.item!.image_path, entry.itemId)" :src="imageUrl(entry.item!.image_path, entry.itemId)" alt=""><span v-else class="material-icons" aria-hidden="true">inventory_2</span></template>{{ entry.item!.name }}<template #metadata>{{ entry.item!.type_name || entry.item!.raw_type }}</template></DcItemAction>
              </article>
            </DcScrollArea>
            <p v-else class="empty-state">Aucun item dans cette catégorie.</p>
          </DcFrostPanel>
        </div>
      </section>

      <DcFrostPanel v-if="craftOpen" as="aside" class="workspace-panel craft-panel" :style="{ '--dc-surface-radius': 'var(--dc-radius-envelope)' }">
        <header class="panel-heading"><div><p class="section-eyebrow">FABRICATION</p><h2>Plan de craft</h2></div><div class="panel-heading-actions"><span class="count-badge">{{ formatQuantity(allCraftLines.filter(line => craftProgress(line) >= line.quantity).length) }}/{{ formatQuantity(allCraftLines.length) }}</span><DcAction aria-label="Fermer le plan" title="Fermer le plan" @click="craftOpen = false"><span class="material-icons" aria-hidden="true">close</span></DcAction></div></header>
        <div class="craft-sections">
          <section v-for="section in craftSections" :key="section.key" class="craft-section" :style="{ '--quantity-total-width': craftQuantityTotalWidth(section.lines), '--owned-input-width': craftQuantityInputWidth(section.lines) }">
            <header class="category-heading"><h3>{{ section.title }}</h3><span>{{ formatQuantity(section.lines.filter(line => craftProgress(line) >= line.quantity).length) }}/{{ formatQuantity(section.lines.length) }}</span></header>
            <DcScrollArea :label="section.title" :gap="8" class="craft-list"><p v-if="!section.lines.length" class="empty-state">Aucun item.</p>
              <article v-for="line in section.lines" :key="line.lineKey" class="craft-row" :class="{ done: craftProgress(line) >= line.quantity }" :data-item-id="line.itemId" :data-line-key="line.lineKey" :data-progress="craftProgress(line)" :data-quantity="line.quantity">
                <DcCheckControl :model-value="craftLineChecked(line)" :aria-label="`Ligne terminée : ${line.name}`" @update:model-value="setCraftLineChecked(line, $event)" />
                <div class="quantity-control"><DcField class="owned-input" type="number" variant="text" min="0" :max="line.quantity" :model-value="craftProgress(line)" aria-label="Quantité validée" data-wheel-kind="craft" :data-line-key="line.lineKey" @change="changeCraftOwned(line, Number(($event.target as HTMLInputElement).value))" /><span class="quantity-total">/ {{ formatQuantity(line.quantity) }}</span></div>
                <DcItemAction class="item-identity" @click="openDofusDb(line.itemId)"><template #media><img v-if="imageUrl(line.imagePath, line.itemId)" :src="imageUrl(line.imagePath, line.itemId)" alt=""><span v-else class="material-icons" aria-hidden="true">inventory_2</span></template>{{ line.name }}<template #metadata>{{ line.rawType }}</template></DcItemAction>
              </article>
            </DcScrollArea>
          </section>
        </div>
      </DcFrostPanel>
      <DcAction v-else class="craft-launch" variant="text" :disabled="!selected.length" @click="craftOpen = true"><span class="material-icons" aria-hidden="true">construction</span><span>Voir le plan de craft · {{ formatQuantity(allCraftLines.length) }}</span></DcAction>
    </section>

    <div v-if="currentChoice" class="modal-layer" role="presentation" @click.self="skipParsedChoice">
      <DcFrostOverlay class="choice-dialog" role="dialog" aria-modal="true" aria-labelledby="choice-title" :style="{ '--dc-surface-radius': 'var(--dc-radius-envelope)' }">
        <header class="dialog-heading"><div><p class="section-eyebrow">CHOIX REQUIS</p><h2 id="choice-title">Quel item ajouter ?</h2></div><DcAction aria-label="Ignorer ce choix" title="Ignorer ce choix" @click="skipParsedChoice"><span class="material-icons" aria-hidden="true">close</span></DcAction></header>
        <p>{{ currentChoice.source }}</p>
        <DcScrollArea label="Items possibles" :gap="8" class="choice-options"><DcItemAction v-for="option in currentChoice.options" :key="option.label" class="choice-option" @click="selectParsedChoice(option)"><template #media><img v-if="imageUrl(option.imagePath, option.entries[0]?.itemId)" :src="imageUrl(option.imagePath, option.entries[0]?.itemId)" alt=""><span v-else class="material-icons" aria-hidden="true">inventory_2</span></template>{{ formatQuantity(currentChoice.quantity) }} × {{ option.label }}<template #metadata>{{ option.typeName }}</template><template #trailing><span class="material-icons" aria-hidden="true">arrow_forward</span></template></DcItemAction></DcScrollArea>
      </DcFrostOverlay>
    </div>
  </main>
</template>
