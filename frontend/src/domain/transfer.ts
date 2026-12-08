/**
 * 转运船救生衣复点 / 归还办理
 *
 * 现场约束：
 * 1. 一批可能包含数艘转运船。整组一起提交，但每艘船、每只活动箱都可以逐条复核；
 *    一艘船是否“就绪”只由这艘船自己的实际穿着、箱内数量和活动箱明细决定，
 *    与批次合计无关。
 * 2. 归还时允许两种等价路径：
 *    - 仓管先接下全部归还件，再把其中一部分补发给接班船；
 *    - 现场直接船边交接一部分，其余部分入仓。
 *    两条路径最终都应得到相同的“仓内待发实数”和接班船可带走件数。
 * 3. 手机离线记录按事件合并：同一条事件重复回放只记一次，先恢复哪台手机
 *    不影响最终账目。
 * 4. 中途取走烘干件要登记责任人和去向，账上必须能查到谁负责找回。
 */

export const MODULE = 'transfer'
export const NAME = '转运船救生衣清点'
export const ENTITY = '转运船清点单'
export const OPERATION_TERM = '整组提交'
export const FIELDS = ['批次号', '船号', '实际穿着', '箱内数量', '活动箱', '清点人', '逐船确认']
export const REQUIRED_FIELDS = ['船号', '实际穿着', '箱内数量', '清点人']
export const STATUS_ORDER = ['草稿', '待确认', '已确认', '已撤回']
export const ACTION_RULES: Record<string, string> = { '整组提交': '待确认', '逐船确认': '待确认', '提交清点单': '已确认', '撤回记录': '已撤回' }

/** 一只活动箱的逐箱复核结果。 */
export type TransferBox = {
  boxId: string
  count: number
  /** 是否为本船当前活动箱；停用的箱子不计入箱内合计。 */
  active: boolean
  /** 是否已逐箱开箱复核。 */
  checked: boolean
}

/** 一艘转运船的复点结果。 */
export type TransferBoat = {
  boatId: string
  /** 实际穿着件数。 */
  worn: number
  /** 箱内件数（应等于所有活动箱数量之和）。 */
  inBox: number
  boxes: TransferBox[]
  checker: string
  /** 逐船确认，不能由整组合计代签。 */
  confirmed: boolean
}

/** 一次整组提交。 */
export type TransferBatch = {
  batchId: string
  boats: TransferBoat[]
  submittedAt?: string
}

export type BoatReadiness = {
  boatId: string
  ready: boolean
  issues: string[]
}

export type BatchReadiness = {
  boats: BoatReadiness[]
  ready: boolean
  issues: string[]
}

function wholeNumber(value: unknown): number | null {
  const number = Number(value)
  if (!Number.isFinite(number) || !Number.isInteger(number) || number < 0) return null
  return number
}

function positiveWholeNumber(value: unknown): number | null {
  const number = wholeNumber(value)
  return number !== null && number > 0 ? number : null
}

/**
 * 判定单艘船是否就绪。只看本船数据，不读取批次合计。
 */
export function boatReadiness(boat: TransferBoat): BoatReadiness {
  const issues: string[] = []
  const boatId = String(boat.boatId ?? '').trim()
  if (!boatId) issues.push('缺少船号')
  if (!String(boat.checker ?? '').trim()) issues.push('缺少清点人')

  const worn = wholeNumber(boat.worn)
  const inBox = wholeNumber(boat.inBox)
  if (worn === null) issues.push('实际穿着必须为非负整数')
  if (inBox === null) issues.push('箱内数量必须为非负整数')

  const boxes = Array.isArray(boat.boxes) ? boat.boxes : []
  const activeBoxes = boxes.filter((box) => box.active)
  const seenBoxIds = new Set<string>()

  for (const box of activeBoxes) {
    const boxId = String(box.boxId ?? '').trim()
    if (!boxId) {
      issues.push('活动箱缺少箱号')
    } else if (seenBoxIds.has(boxId)) {
      issues.push(`活动箱 ${boxId} 编号重复`)
    } else {
      seenBoxIds.add(boxId)
    }
    if (!box.checked) {
      issues.push(`活动箱 ${boxId || '（未编号）'} 尚未逐箱复核`)
    }
    if (positiveWholeNumber(box.count) === null) {
      issues.push(`活动箱 ${boxId || '（未编号）'} 数量必须为正整数`)
    }
  }

  if (inBox !== null) {
    if (activeBoxes.length === 0 && inBox > 0) {
      issues.push('箱内数量大于 0 但未登记活动箱')
    }
    if (activeBoxes.length > 0) {
      const boxTotal = activeBoxes.reduce((sum, box) => sum + (positiveWholeNumber(box.count) ?? 0), 0)
      if (boxTotal !== inBox) {
        issues.push(`箱内数量与活动箱合计不一致（箱内 ${inBox}，活动箱合计 ${boxTotal}）`)
      }
    }
  }

  if (!boat.confirmed) issues.push('本船尚未逐船确认')

  return { boatId, ready: issues.length === 0, issues }
}

/** 整组逐船判定，并额外检查船号不能重复。 */
export function batchReadiness(batch: TransferBatch): BatchReadiness {
  const boats = (Array.isArray(batch.boats) ? batch.boats : []).map(boatReadiness)
  const issues: string[] = []
  if (boats.length === 0) issues.push('整组至少需要一艘转运船')

  const counts = new Map<string, number>()
  for (const boat of boats) {
    if (boat.boatId) counts.set(boat.boatId, (counts.get(boat.boatId) ?? 0) + 1)
  }
  for (const [boatId, count] of counts) {
    if (count > 1) issues.push(`船号 ${boatId} 在整组中重复`)
  }
  for (const boat of boats) {
    if (boat.boatId && (counts.get(boat.boatId) ?? 0) > 1) {
      boat.issues.push(`船号 ${boat.boatId} 在整组中重复`)
      boat.ready = false
    }
  }

  return { boats, ready: boats.length > 0 && boats.every((boat) => boat.ready) && issues.length === 0, issues }
}

export type BatchSubmissionCheck = {
  ok: boolean
  /** 按船号汇总的未就绪原因。 */
  issues: Record<string, string[]>
  batchIssues: string[]
}

/** 整组提交前的逐船校验；任何一艘船未就绪都不能靠批次合计提交。 */
export function validateBatchSubmission(batch: TransferBatch): BatchSubmissionCheck {
  const summary = batchReadiness(batch)
  const issues: Record<string, string[]> = {}
  for (const boat of summary.boats) {
    issues[boat.boatId || '（未命名船）'] = [...boat.issues]
  }
  return { ok: summary.ready, issues, batchIssues: summary.issues }
}

/** 仅用于界面展示的批次合计，不参与任何就绪判定。 */
export function batchTotals(batch: TransferBatch): { worn: number; inBox: number; total: number; activeBoxes: number } {
  let worn = 0
  let inBox = 0
  let activeBoxes = 0
  for (const boat of batch.boats ?? []) {
    worn += positiveWholeNumber(boat.worn) ?? 0
    inBox += positiveWholeNumber(boat.inBox) ?? 0
    activeBoxes += (boat.boxes ?? []).filter((box) => box.active).length
  }
  return { worn, inBox, total: worn + inBox, activeBoxes }
}

/** 归还 / 烘干事件的种类。 */
export type TransferEventKind =
  | 'boat_return'
  | 'warehouse_receipt'
  | 'reissue'
  | 'boat_handover'
  | 'boat_signature'
  | 'dry_out'
  | 'dry_return'

export type StockSource = 'warehouse' | 'boat'

/** 归还办理路径：仓管接收后补发 / 船边交接后其余入仓。 */
export type ReturnPath = 'warehouse_then_reissue' | 'boat_side_split'

export type TransferEvent = {
  id: string
  kind: TransferEventKind
  qty: number
  at: string
  /** 归还来源船 / 交接或补发对象船。 */
  boatId?: string
  /** 烘干件从哪一侧取出。 */
  from?: StockSource
  /** 烘干件归还到哪一侧。 */
  to?: StockSource
  /** 烘干件当前保管人，负责找回。 */
  custodian?: string
  /** 归还办理所走的现场路径，仅用于展示，不影响账目。 */
  path?: ReturnPath
  actor?: string
  note?: string
  /** 跨手机幂等键；不同手机写同一次交接时可填同一个键。 */
  dedupeKey?: string
}

function eventIdentity(event: TransferEvent): string {
  return String(event.dedupeKey ?? '').trim() || String(event.id)
}

function eventFingerprint(event: TransferEvent): string {
  // 现场路径只影响纸面说法，不影响账目；同一次交接无论走哪条路径都算同一条事件。
  return JSON.stringify([event.kind, event.qty, event.boatId ?? '', event.from ?? '', event.to ?? '', event.custodian ?? ''])
}

function eventOrder(a: TransferEvent, b: TransferEvent): number {
  const byTime = String(a.at ?? '').localeCompare(String(b.at ?? ''))
  return byTime !== 0 ? byTime : String(a.id).localeCompare(String(b.id))
}

function eventQty(value: unknown): number {
  const number = Number(value)
  return Number.isFinite(number) && number > 0 ? Math.floor(number) : 0
}

function nonNegativeQty(value: unknown): number {
  const number = Number(value)
  return Number.isFinite(number) && number >= 0 ? Math.floor(number) : 0
}

export type MergeResult = {
  events: TransferEvent[]
  /** 被幂等键去重的事件条数。 */
  duplicates: number
  /** 幂等键相同但内容不同的事件条数，保留先到的一条。 */
  conflicts: number
}

/**
 * 合并两台手机的事件。按幂等键去重、按时间排序，合并结果与先后顺序无关。
 */
export function mergeTransferEvents(local: TransferEvent[], remote: TransferEvent[] = []): MergeResult {
  const merged = new Map<string, TransferEvent>()
  let duplicates = 0
  let conflicts = 0

  for (const event of [...(local ?? []), ...(remote ?? [])]) {
    const key = eventIdentity(event)
    const normalized: TransferEvent = { ...event, qty: eventQty(event.qty) }
    const existing = merged.get(key)
    if (existing) {
      duplicates += 1
      if (eventFingerprint(existing) !== eventFingerprint(normalized)) conflicts += 1
      continue
    }
    merged.set(key, normalized)
  }

  return {
    events: [...merged.values()].sort(eventOrder),
    duplicates,
    conflicts,
  }
}

export type TransferProjection = {
  /** 仓内当前可发放的实数。 */
  warehouseAvailable: number
  returnedTotal: number
  /** 每艘船当前实际持有的件数（含待烘干归还的缺口，可能为负，便于发现异常）。 */
  boatHolds: Record<string, number>
  /** 每艘船最近一次签名的件数。 */
  signatures: Record<string, number>
  /** 船方实际能带走的件数：签名数与实持数取较小值。 */
  boatTakeaway: Record<string, number>
  /** 仍在烘干、尚未归还的件数。 */
  dryingQty: number
  /** 按责任人统计的在外烘干件。 */
  dryingByCustodian: Record<string, number>
  /** 对在外烘干件负责、需要把件找回的责任人。 */
  dryingResponsibles: string[]
  eventCount: number
}

const UNREGISTERED_CUSTODIAN = '未登记责任人'

function latestSignatureWins(
  current: { qty: number; at: string; id: string } | undefined,
  next: { qty: number; at: string; id: string },
): boolean {
  if (!current) return true
  const byTime = String(next.at ?? '').localeCompare(String(current.at ?? ''))
  return byTime !== 0 ? byTime > 0 : String(next.id).localeCompare(String(current.id)) > 0
}

/**
 * 按事件账本推演当前库存。事件顺序不影响结果中的数量，签名以最新一条为准。
 */
export function projectTransferEvents(events: TransferEvent[], initialWarehouse = 0): TransferProjection {
  const ordered = [...(events ?? [])].sort(eventOrder)
  const holds: Record<string, number> = {}
  const signatureRecords: Record<string, { qty: number; at: string; id: string }> = {}
  const dryingByCustodian: Record<string, number> = {}
  let warehouseAvailable = Number.isFinite(initialWarehouse) ? Math.floor(initialWarehouse) : 0
  let returnedTotal = 0
  let dryingQty = 0

  const ensureBoat = (boatId: string | undefined): string => {
    const id = String(boatId ?? '').trim()
    if (id && holds[id] === undefined) holds[id] = 0
    return id
  }

  for (const event of ordered) {
    const qty = eventQty(event.qty)
    switch (event.kind) {
      case 'boat_return': {
        returnedTotal += qty
        ensureBoat(event.boatId)
        break
      }
      case 'warehouse_receipt': {
        warehouseAvailable += qty
        break
      }
      case 'reissue': {
        const boatId = ensureBoat(event.boatId)
        warehouseAvailable -= qty
        if (boatId) holds[boatId] += qty
        break
      }
      case 'boat_handover': {
        const boatId = ensureBoat(event.boatId)
        if (boatId) holds[boatId] += qty
        break
      }
      case 'boat_signature': {
        const boatId = ensureBoat(event.boatId)
        if (boatId) {
          const next = { qty, at: String(event.at ?? ''), id: String(event.id) }
          if (latestSignatureWins(signatureRecords[boatId], next)) signatureRecords[boatId] = next
        }
        break
      }
      case 'dry_out': {
        if (event.from === 'warehouse') {
          warehouseAvailable -= qty
        } else {
          const boatId = ensureBoat(event.boatId)
          if (boatId) holds[boatId] -= qty
        }
        dryingQty += qty
        const custodian = String(event.custodian ?? '').trim() || UNREGISTERED_CUSTODIAN
        dryingByCustodian[custodian] = (dryingByCustodian[custodian] ?? 0) + qty
        break
      }
      case 'dry_return': {
        dryingQty -= qty
        if (event.to === 'warehouse') {
          warehouseAvailable += qty
        } else {
          const boatId = ensureBoat(event.boatId)
          if (boatId) holds[boatId] += qty
        }
        const custodian = String(event.custodian ?? '').trim() || UNREGISTERED_CUSTODIAN
        dryingByCustodian[custodian] = (dryingByCustodian[custodian] ?? 0) - qty
        break
      }
    }
  }

  const signatures: Record<string, number> = {}
  for (const [boatId, record] of Object.entries(signatureRecords)) signatures[boatId] = record.qty

  const boatTakeaway: Record<string, number> = {}
  const boatIds = new Set([...Object.keys(holds), ...Object.keys(signatures)])
  for (const boatId of boatIds) {
    const held = Math.max(0, holds[boatId] ?? 0)
    const signed = signatures[boatId]
    boatTakeaway[boatId] = signed === undefined ? held : Math.max(0, Math.min(held, signed))
  }

  const dryingResponsibles = Object.entries(dryingByCustodian)
    .filter(([, qty]) => qty > 0)
    .map(([custodian]) => custodian)
    .sort((a, b) => a.localeCompare(b, 'zh-Hans-CN'))

  return {
    warehouseAvailable,
    returnedTotal,
    boatHolds: holds,
    signatures,
    boatTakeaway,
    dryingQty,
    dryingByCustodian,
    dryingResponsibles,
    eventCount: ordered.length,
  }
}

export type ReturnPlanInput = {
  batchId: string
  fromBoat: string
  qty: number
  toBoat: string
  /** 接班船已在船边清点的件数。 */
  boatSideQty?: number
  at?: string
  actor?: string
  /** 归还前的仓内待发实数，用于校验“入仓后可发”不为负。 */
  warehouseAvailable?: number
}

function stamp(input?: string): string {
  return input || new Date().toISOString()
}

export type ReturnPlan = {
  ok: boolean
  message: string
  events: TransferEvent[]
  /** 完成后仓内待发实数。 */
  warehouseAvailable: number
  /** 完成后接班船实际能带走件数。 */
  boatTakeaway: number
  /** 与所用路径无关的账目指纹。 */
  ledger: {
    warehouseAvailable: number
    returnedTotal: number
    boatTakeaway: number
    dryingQty: number
    dryingByCustodian: Record<string, number>
  }
}

function invalidReturnPlan(message: string): ReturnPlan {
  return {
    ok: false,
    message,
    events: [],
    warehouseAvailable: 0,
    boatTakeaway: 0,
    ledger: { warehouseAvailable: 0, returnedTotal: 0, boatTakeaway: 0, dryingQty: 0, dryingByCustodian: {} },
  }
}

function buildReturnPlan(input: ReturnPlanInput, events: TransferEvent[]): ReturnPlan {
  const qty = eventQty(input.qty)
  const boatSideQty = Math.min(qty, nonNegativeQty(input.boatSideQty))
  const warehouseStart = Number.isFinite(input.warehouseAvailable)
    ? Math.max(0, Math.floor(input.warehouseAvailable as number))
    : 0

  if (qty <= 0) return invalidReturnPlan('归还件数必须为正整数')
  if (!String(input.fromBoat ?? '').trim()) return invalidReturnPlan('缺少归还来源船')
  if (!String(input.toBoat ?? '').trim()) return invalidReturnPlan('缺少接班船')
  if (String(input.fromBoat).trim() === String(input.toBoat).trim()) {
    return invalidReturnPlan('归还来源船与接班船不能是同一艘')
  }

  const projected = projectTransferEvents(events, warehouseStart)
  if (projected.warehouseAvailable < 0) return invalidReturnPlan('仓内待发实数不足，无法按此路径办理')

  return {
    ok: true,
    message: `已按${events.some((event) => event.kind === 'boat_handover') ? '船边交接' : '仓管接收后补发'}路径办理`,
    events,
    warehouseAvailable: projected.warehouseAvailable,
    boatTakeaway: projected.boatTakeaway[String(input.toBoat).trim()] ?? 0,
    ledger: ledgerOf(projected, String(input.toBoat).trim()),
  }
}

/**
 * 路径一：仓管先接下全部归还件，再向接班船补发船边已清点的那部分。
 *
 * 两条路径的“净流向”相同：归还 8 件、接班船得 3 件、仓内净入 5 件。
 * 因此无论先恢复哪台手机，合并事件后账目都一致。
 */
export function planWarehouseThenReissue(input: ReturnPlanInput): ReturnPlan {
  const at = stamp(input.at)
  const qty = eventQty(input.qty)
  const boatSideQty = Math.min(qty, nonNegativeQty(input.boatSideQty))
  const path: ReturnPath = 'warehouse_then_reissue'
  const returnKey = `${input.batchId}:return:${input.fromBoat}:${qty}`
  return buildReturnPlan(input, [
    { id: `${returnKey}:event`, dedupeKey: returnKey, kind: 'boat_return', qty, at, boatId: input.fromBoat, path, actor: input.actor },
    { id: `${input.batchId}:warehouse-receipt`, dedupeKey: `${input.batchId}:warehouse`, kind: 'warehouse_receipt', qty, at, path, actor: input.actor },
    { id: `${input.batchId}:reissue:${input.toBoat}`, dedupeKey: `${input.batchId}:to-boat:${input.toBoat}:${boatSideQty}`, kind: 'reissue', qty: boatSideQty, at, boatId: input.toBoat, path, actor: input.actor },
  ])
}

/**
 * 路径二：船边先交接已清点的部分，其余入仓。
 */
export function planBoatSideSplit(input: ReturnPlanInput): ReturnPlan {
  const at = stamp(input.at)
  const qty = eventQty(input.qty)
  const boatSideQty = Math.min(qty, nonNegativeQty(input.boatSideQty))
  const path: ReturnPath = 'boat_side_split'
  const returnKey = `${input.batchId}:return:${input.fromBoat}:${qty}`
  return buildReturnPlan(input, [
    { id: `${returnKey}:event`, dedupeKey: returnKey, kind: 'boat_return', qty, at, boatId: input.fromBoat, path, actor: input.actor },
    { id: `${input.batchId}:boat-handover:${input.toBoat}`, dedupeKey: `${input.batchId}:to-boat:${input.toBoat}:${boatSideQty}`, kind: 'boat_handover', qty: boatSideQty, at, boatId: input.toBoat, path, actor: input.actor },
    { id: `${input.batchId}:warehouse-receipt`, dedupeKey: `${input.batchId}:warehouse`, kind: 'warehouse_receipt', qty: qty - boatSideQty, at, path, actor: input.actor },
  ])
}

function ledgerOf(projection: TransferProjection, boatId: string): ReturnPlan['ledger'] {
  return {
    warehouseAvailable: projection.warehouseAvailable,
    returnedTotal: projection.returnedTotal,
    boatTakeaway: projection.boatTakeaway[boatId] ?? 0,
    dryingQty: projection.dryingQty,
    dryingByCustodian: { ...projection.dryingByCustodian },
  }
}

/**
 * 两个手机按不同路径恢复后的账目应当一致。调用方传入各自路径推演出的账目，
 * 返回是否自洽以及差异说明。
 */
export function reconcileReturnPlans(
  a: ReturnPlan['ledger'],
  b: ReturnPlan['ledger'],
): { consistent: boolean; differences: string[] } {
  const differences: string[] = []
  if (a.warehouseAvailable !== b.warehouseAvailable) {
    differences.push(`仓内待发实数不一致：${a.warehouseAvailable} / ${b.warehouseAvailable}`)
  }
  if (a.returnedTotal !== b.returnedTotal) {
    differences.push(`归还合计不一致：${a.returnedTotal} / ${b.returnedTotal}`)
  }
  if (a.boatTakeaway !== b.boatTakeaway) {
    differences.push(`接班船可带走件数不一致：${a.boatTakeaway} / ${b.boatTakeaway}`)
  }
  if (a.dryingQty !== b.dryingQty) {
    differences.push(`在外烘干件不一致：${a.dryingQty} / ${b.dryingQty}`)
  }
  const custodians = new Set([...Object.keys(a.dryingByCustodian), ...Object.keys(b.dryingByCustodian)])
  for (const custodian of custodians) {
    if ((a.dryingByCustodian[custodian] ?? 0) !== (b.dryingByCustodian[custodian] ?? 0)) {
      differences.push(`保管人 ${custodian} 名下烘干件不一致`)
    }
  }
  return { consistent: differences.length === 0, differences }
}

export type SignatureInput = {
  batchId: string
  boatId: string
  qty: number
  at?: string
  actor?: string
  /** 自定义事件号；重送同一份签名可沿用，改签时换新号。 */
  eventId?: string
}

/**
 * 船方签名。同船同数量重送时事件号相同，会被幂等合并；改签数量会产生新事件，
 * 推演时以最新一条签名为准。
 */
export function signatureEvent(input: SignatureInput): TransferEvent {
  const qty = eventQty(input.qty)
  return {
    id: input.eventId || `${input.batchId}:signature:${input.boatId}:${qty}`,
    kind: 'boat_signature',
    qty,
    at: stamp(input.at),
    boatId: input.boatId,
    actor: input.actor,
    dedupeKey: input.eventId ? undefined : `${input.batchId}:signature:${input.boatId}:${qty}`,
  }
}

export type DryOutInput = {
  batchId: string
  qty: number
  from: StockSource
  /** from 为 boat 时必填。 */
  boatId?: string
  custodian: string
  at?: string
  actor?: string
  note?: string
}

/** 取出烘干：必须登记保管人，账上据此确定谁负责找回。 */
export function planDryOut(input: DryOutInput): TransferEvent {
  return {
    id: `${input.batchId}:dry-out:${input.from}:${input.boatId ?? 'warehouse'}:${input.custodian}:${input.at ?? ''}`,
    kind: 'dry_out',
    qty: eventQty(input.qty),
    at: stamp(input.at),
    from: input.from,
    boatId: input.from === 'boat' ? input.boatId : undefined,
    custodian: input.custodian,
    actor: input.actor,
    note: input.note,
    dedupeKey: `${input.batchId}:dry-out:${input.from}:${input.boatId ?? 'warehouse'}:${eventQty(input.qty)}`,
  }
}

export type DryReturnInput = {
  batchId: string
  qty: number
  to: StockSource
  boatId?: string
  custodian: string
  at?: string
  actor?: string
}

/** 烘干件找回：按同一保管人核销在外烘干件。 */
export function planDryReturn(input: DryReturnInput): TransferEvent {
  return {
    id: `${input.batchId}:dry-return:${input.to}:${input.boatId ?? 'warehouse'}:${input.custodian}:${input.at ?? ''}`,
    kind: 'dry_return',
    qty: eventQty(input.qty),
    at: stamp(input.at),
    to: input.to,
    boatId: input.to === 'boat' ? input.boatId : undefined,
    custodian: input.custodian,
    actor: input.actor,
    dedupeKey: `${input.batchId}:dry-return:${input.to}:${input.boatId ?? 'warehouse'}:${input.custodian}:${eventQty(input.qty)}`,
  }
}

/** 可用于向下一艘船发放的件数，等于仓内待发实数。 */
export function allocatableToNextBoat(projection: TransferProjection): number {
  return projection.warehouseAvailable
}

/** 当前仍在外、需要找回的烘干件及责任人。 */
export function dryingCustody(projection: TransferProjection): { qty: number; responsibles: string[] } {
  return { qty: projection.dryingQty, responsibles: [...projection.dryingResponsibles] }
}

export function validate(values: Record<string, string>): string[] {
  return REQUIRED_FIELDS.filter((field) => !values[field]?.trim())
}

export function actionTarget(action: string): string | undefined {
  return ACTION_RULES[action]
}

/** 一行工作台记录还原成一艘船（用于整组提交前的逐船复核）。 */
export function boatFromRow(row: Record<string, unknown>): TransferBoat {
  let boxes: TransferBox[] = []
  try {
    const parsed = JSON.parse(String(row['活动箱'] ?? '[]'))
    if (Array.isArray(parsed)) boxes = parsed as TransferBox[]
  } catch {
    boxes = []
  }
  return {
    boatId: String(row['船号'] ?? ''),
    worn: Number(row['实际穿着'] ?? 0),
    inBox: Number(row['箱内数量'] ?? 0),
    boxes,
    checker: String(row['清点人'] ?? ''),
    confirmed: String(row['逐船确认'] ?? '') === '是',
  }
}

export function domainSnapshot(rows: Record<string, unknown>[]) {
  const boats = rows.map(boatFromRow)
  const readiness = boats.map(boatReadiness)
  return {
    module: MODULE,
    entity: ENTITY,
    artifact: `${ENTITY}状态记录`,
    count: rows.length,
    abnormal: boats.filter((boat, index) => !readiness[index].ready).length,
    readyBoats: readiness.filter((boat) => boat.ready).length,
    totals: batchTotals({ batchId: 'snapshot', boats }),
    byStatus: Object.fromEntries(
      STATUS_ORDER.map((status) => [status, rows.filter((row) => row.status === status).length]),
    ),
  }
}
