import { mergeTransferEvents } from '@/domain/transfer'
import type { TransferEvent } from '@/domain/transfer'

// 清点归还事件账本：独立于模块记录，按事件持久化，两台手机各自恢复后合并。
const STORAGE_KEY = 'flood-control-patrol:transfer-events'
const BASELINE_KEY = 'flood-control-patrol:transfer-baseline'

function readArray(): TransferEvent[] {
  if (typeof window === 'undefined' || !window.localStorage) return []
  const raw = window.localStorage.getItem(STORAGE_KEY)
  if (!raw) return []
  try {
    const parsed = JSON.parse(raw)
    return Array.isArray(parsed) ? (parsed as TransferEvent[]) : []
  } catch {
    return []
  }
}

let cache: TransferEvent[] | null = null

export function listTransferEvents(): TransferEvent[] {
  if (cache === null) cache = readArray()
  return cache
}

export function saveTransferEvents(events: TransferEvent[]): void {
  cache = events
  if (typeof window !== 'undefined' && window.localStorage) {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(events))
  }
}

/** 追加一批事件；同一条幂等事件重复写入只保留一次，与写入先后无关。 */
export function appendTransferEvents(events: TransferEvent[]): TransferEvent[] {
  const merged = mergeTransferEvents(listTransferEvents(), events).events
  saveTransferEvents(merged)
  return merged
}

export function replaceTransferEvents(events: TransferEvent[]): TransferEvent[] {
  const merged = mergeTransferEvents(events).events
  saveTransferEvents(merged)
  return merged
}

export function readTransferBaseline(): number {
  if (typeof window === 'undefined' || !window.localStorage) return 0
  const value = Number(window.localStorage.getItem(BASELINE_KEY) ?? 0)
  return Number.isFinite(value) && value >= 0 ? Math.floor(value) : 0
}

export function saveTransferBaseline(value: number): void {
  if (typeof window !== 'undefined' && window.localStorage) {
    window.localStorage.setItem(BASELINE_KEY, String(Math.max(0, Math.floor(value))))
  }
}

export function storageKey(): string {
  return STORAGE_KEY
}
