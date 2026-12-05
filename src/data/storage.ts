import type { CatalogData, SelectedItem } from '../domain/types'
import type { OwnedQuantities } from '../domain/possession'

const DB_NAME = 'craftplanner'
const DB_VERSION = 2
const STORE_NAME = 'json'
const IMAGE_STORE_NAME = 'images'

type SharedImageRow = {
  item_id: number
  bytes: number[]
}

export interface SharedSyncLock {
  app: string
  pid: number
  started_at: number
  heartbeat_at: number
  phase: string
}


function isTauriRuntime(): boolean {
  return typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window
}

async function invokeShared<T>(command: string, args?: Record<string, unknown>): Promise<T> {
  const { invoke } = await import('@tauri-apps/api/core')
  return invoke<T>(command, args)
}

function bytesToBlob(bytes: number[]): Blob {
  return new Blob([new Uint8Array(bytes)], { type: 'image/png' })
}

export async function readSharedSyncLock(): Promise<SharedSyncLock | null> {
  if (!isTauriRuntime()) return null
  return invokeShared<SharedSyncLock | null>('read_shared_sync_lock')
}


function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION)
    request.onupgradeneeded = () => {
      if (!request.result.objectStoreNames.contains(STORE_NAME)) request.result.createObjectStore(STORE_NAME)
      if (!request.result.objectStoreNames.contains(IMAGE_STORE_NAME)) request.result.createObjectStore(IMAGE_STORE_NAME)
    }
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
}

async function load<T>(key: string): Promise<T | null> {
  const database = await openDatabase()
  return new Promise((resolve, reject) => {
    const transaction = database.transaction(STORE_NAME, 'readonly')
    const request = transaction.objectStore(STORE_NAME).get(key)
    request.onsuccess = () => resolve((request.result as T | undefined) || null)
    request.onerror = () => reject(request.error)
    transaction.oncomplete = () => database.close()
  })
}

export async function loadStoredCatalog(): Promise<CatalogData | null> {
  if (isTauriRuntime()) {
    const text = await invokeShared<string | null>('read_shared_json', { key: 'catalog' })
    return text ? JSON.parse(text) as CatalogData : null
  }
  return load('catalog')
}

export async function loadCachedImagesForIds(itemIds: Iterable<number>): Promise<Array<{ itemId: number; blob: Blob }>> {
  const ids = [...new Set([...itemIds].map(Number).filter(Number.isFinite))]
  if (!ids.length) return []
  if (isTauriRuntime()) {
    const rows = await invokeShared<SharedImageRow[]>('read_shared_images', { itemIds: ids })
    return rows.map((row) => ({ itemId: row.item_id, blob: bytesToBlob(row.bytes) }))
  }
  const database = await openDatabase()
  return new Promise((resolve, reject) => {
    const transaction = database.transaction(IMAGE_STORE_NAME, 'readonly')
    const store = transaction.objectStore(IMAGE_STORE_NAME)
    const rows: Array<{ itemId: number; blob: Blob }> = []
    let pending = ids.length
    for (const itemId of ids) {
      const request = store.get(itemId)
      request.onsuccess = () => {
        if (request.result instanceof Blob) rows.push({ itemId, blob: request.result })
        pending -= 1
        if (pending === 0) resolve(rows)
      }
      request.onerror = () => reject(request.error)
    }
    transaction.oncomplete = () => database.close()
    transaction.onerror = () => reject(transaction.error)
  })
}

export async function loadPlannerState(): Promise<{ selected: SelectedItem[]; owned: OwnedQuantities; craftCheckedKeys?: string[] } | null> {
  try {
    return JSON.parse(localStorage.getItem('craftplanner-state') || 'null')
  } catch {
    return null
  }
}

export async function savePlannerState(state: { selected: SelectedItem[]; owned: OwnedQuantities; craftCheckedKeys: string[] }): Promise<void> {
  localStorage.setItem('craftplanner-state', JSON.stringify(state))
}
