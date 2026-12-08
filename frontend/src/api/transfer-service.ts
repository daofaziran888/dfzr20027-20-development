import { listRows, saveRows } from '@/data/local-store'
import {
  appendTransferEvents,
  readTransferBaseline,
  replaceTransferEvents,
  saveTransferBaseline,
  listTransferEvents,
} from '@/data/transfer-events'
import {
  batchReadiness,
  boatFromRow,
  mergeTransferEvents,
  planBoatSideSplit,
  planDryOut,
  planDryReturn,
  planWarehouseThenReissue,
  projectTransferEvents,
  signatureEvent,
  validateBatchSubmission,
} from '@/domain/transfer'
import type {
  ReturnPath,
  ReturnPlanInput,
  TransferBoat,
  TransferBox,
  TransferEvent,
} from '@/domain/transfer'
import type { EntryRow } from '@/data/types'

export const TRANSFER_KEY = 'transfer'
export const BATCH_FIELD = '批次号'
export const BOAT_FIELD = '船号'
export const BOXES_FIELD = '活动箱'
export const CONFIRM_FIELD = '逐船确认'

const RETURN_KINDS = new Set(['boat_return', 'warehouse_receipt', 'reissue', 'boat_handover'])

export function serializeBoxes(boxes: TransferBox[]): string {
  return JSON.stringify(boxes.map((box) => ({
    boxId: box.boxId,
    count: box.count,
    active: box.active,
    checked: box.checked,
  })))
}

export function boatRowToModel(row: EntryRow): TransferBoat {
  return boatFromRow(row as Record<string, unknown>)
}

export function listTransferRows(): EntryRow[] {
  return listRows(TRANSFER_KEY)
}

export function listBatchRows(batchId: string): EntryRow[] {
  return listRows(TRANSFER_KEY).filter((row) => String(row[BATCH_FIELD] ?? '') === batchId)
}

export function listBatchIds(): string[] {
  const ids = new Set<string>()
  for (const row of listTransferRows()) {
    const batchId = String(row[BATCH_FIELD] ?? '').trim()
    if (batchId) ids.add(batchId)
  }
  return [...ids].sort()
}

export function batchBoats(batchId: string): TransferBoat[] {
  return listBatchRows(batchId).map(boatRowToModel)
}

type RowValues = Record<string, string | number | boolean>

function nextRowId(rows: EntryRow[]): number {
  return Math.max(0, ...rows.map((row) => Number(row.id) || 0)) + 1
}

export type BoatInput = {
  batchId: string
  boatId: string
  worn: number
  inBox: number
  boxes: TransferBox[]
  checker: string
  confirmed?: boolean
}

/** 新增或按“批次号+船号”更新一艘船。 */
export function upsertBoat(input: BoatInput): EntryRow {
  const rows = listTransferRows()
  const index = rows.findIndex(
    (row) => String(row[BATCH_FIELD] ?? '') === input.batchId && String(row[BOAT_FIELD] ?? '') === input.boatId,
  )
  const values: RowValues = {
    [BATCH_FIELD]: input.batchId,
    [BOAT_FIELD]: input.boatId,
    '实际穿着': input.worn,
    '箱内数量': input.inBox,
    [BOXES_FIELD]: serializeBoxes(input.boxes),
    '清点人': input.checker,
    [CONFIRM_FIELD]: input.confirmed ? '是' : '否',
  }
  if (index >= 0) {
    const updated = {
      ...rows[index],
      ...values,
      // 重新编辑后需要重新逐船确认；已确认整组保持已确认，除非确认项被撤下。
      status: input.confirmed ? '已确认' : '草稿',
      pending: !input.confirmed,
    }
    const next = [...rows]
    next[index] = updated
    saveRows(TRANSFER_KEY, next)
    return updated
  }
  const entry: EntryRow = {
    id: nextRowId(rows),
    status: '草稿',
    pending: true,
    abnormal: false,
    ...values,
  }
  saveRows(TRANSFER_KEY, [...rows, entry])
  return entry
}

export function updateBoatRow(id: number, patch: RowValues): EntryRow | undefined {
  const rows = listTransferRows()
  const index = rows.findIndex((row) => Number(row.id) === id)
  if (index < 0) return undefined
  const updated = { ...rows[index], ...patch }
  const next = [...rows]
  next[index] = updated
  saveRows(TRANSFER_KEY, next)
  return updated
}

/** 逐船确认：只确认这一艘，不代签其他船。 */
export function confirmBoat(id: number): EntryRow | undefined {
  return updateBoatRow(id, { [CONFIRM_FIELD]: '是', status: '待确认', pending: true })
}

export type BatchSubmitResult = {
  ok: boolean
  message: string
  issues: Record<string, string[]>
  batchIssues: string[]
}

/** 整组提交：先逐船校验，全部就绪才整组落为已确认。 */
export function submitBatch(batchId: string): BatchSubmitResult {
  const boats = batchBoats(batchId)
  const check = validateBatchSubmission({ batchId, boats })
  if (!check.ok) {
    return {
      ok: false,
      message: '整组提交未通过：请先逐船处理下列问题',
      issues: check.issues,
      batchIssues: check.batchIssues,
    }
  }
  const rows = listTransferRows()
  const next = rows.map((row) =>
    String(row[BATCH_FIELD] ?? '') === batchId
      ? { ...row, status: '已确认', pending: false, abnormal: false }
      : row,
  )
  saveRows(TRANSFER_KEY, next)
  return {
    ok: true,
    message: `整组 ${boats.length} 艘船已逐船确认并提交`,
    issues: {},
    batchIssues: [],
  }
}

/** 保存整组草稿（实际穿着 / 箱内数量 / 活动箱明细逐条落盘）。 */
export function saveBatchDraft(batchId: string, boats: TransferBoat[]): void {
  const rows = listTransferRows()
  const next = rows.map((row) => {
    if (String(row[BATCH_FIELD] ?? '') !== batchId) return row
    const boat = boats.find((item) => item.boatId === String(row[BOAT_FIELD] ?? ''))
    if (!boat) return row
    return {
      ...row,
      '实际穿着': boat.worn,
      '箱内数量': boat.inBox,
      [BOXES_FIELD]: serializeBoxes(boat.boxes),
      '清点人': boat.checker,
      [CONFIRM_FIELD]: boat.confirmed ? '是' : '否',
      status: boat.confirmed ? '已确认' : '草稿',
      pending: !boat.confirmed,
    }
  })
  saveRows(TRANSFER_KEY, next)
}

export function resetTransferModule(): void {
  replaceTransferEvents([])
  saveTransferBaseline(0)
}

export function transferBaseline(): number {
  return readTransferBaseline()
}

export function setTransferBaseline(value: number): void {
  saveTransferBaseline(value)
}

export function transferProjection() {
  return projectTransferEvents(listTransferEvents(), transferBaseline())
}

export function transferEvents(): TransferEvent[] {
  return listTransferEvents()
}

export function importTransferEvents(incoming: TransferEvent[]): { duplicates: number; conflicts: number; total: number } {
  const merged = mergeTransferEvents(listTransferEvents(), incoming)
  replaceTransferEvents(merged.events)
  return { duplicates: merged.duplicates, conflicts: merged.conflicts, total: merged.events.length }
}

export function recordReturn(input: ReturnPlanInput & { path: ReturnPath }) {
  const plan = input.path === 'boat_side_split' ? planBoatSideSplit(input) : planWarehouseThenReissue(input)
  if (!plan.ok) return plan

  // 同一批次的归还办理可在两条路径间切换：先撤掉该批次旧的归还事件再落新路径，
  // 避免把两条路径的账重复记在一起。
  const kept = listTransferEvents().filter(
    (event) =>
      !(RETURN_KINDS.has(event.kind) && String(event.dedupeKey ?? '').startsWith(`${input.batchId}:`)),
  )
  const saved = appendTransferEvents([...kept, ...plan.events])
  const projection = projectTransferEvents(saved, transferBaseline())
  const toBoat = String(input.toBoat).trim()
  return {
    ...plan,
    ok: true,
    message: `已按${input.path === 'boat_side_split' ? '船边交接' : '仓管接收后补发'}路径办理：归还 ${input.qty} 件，仓内待发 ${projection.warehouseAvailable} 件，${toBoat} 可带走 ${projection.boatTakeaway[toBoat] ?? 0} 件`,
    warehouseAvailable: projection.warehouseAvailable,
    boatTakeaway: projection.boatTakeaway[toBoat] ?? 0,
  }
}

export function recordSignature(input: {
  batchId: string
  boatId: string
  qty: number
  at?: string
  actor?: string
}): TransferEvent {
  appendTransferEvents([signatureEvent(input)])
  return listTransferEvents().find(
    (event) => event.kind === 'boat_signature' && event.boatId === input.boatId && event.qty === input.qty,
  ) ?? signatureEvent(input)
}

export function recordDryOut(input: {
  batchId: string
  qty: number
  from: 'warehouse' | 'boat'
  boatId?: string
  custodian: string
  at?: string
  actor?: string
}): TransferEvent {
  appendTransferEvents([planDryOut(input)])
  return planDryOut(input)
}

export function recordDryReturn(input: {
  batchId: string
  qty: number
  to: 'warehouse' | 'boat'
  boatId?: string
  custodian: string
  at?: string
  actor?: string
}): TransferEvent {
  appendTransferEvents([planDryReturn(input)])
  return planDryReturn(input)
}

export function readinessForBatch(batchId: string) {
  return batchReadiness({ batchId, boats: batchBoats(batchId) })
}
