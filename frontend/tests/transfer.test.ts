/**
 * 转运船救生衣复点 / 归还办理 — 业务逻辑测试
 */
import { describe, expect, it } from 'vitest'
import * as transfer from '../src/domain/transfer'
import type { TransferBatch, TransferEvent } from '../src/domain/transfer'

function boat(boatId: string, worn: number, inBox: number, boxes: { boxId: string; count: number; active?: boolean; checked?: boolean }[] = []): transfer.TransferBoat {
  return {
    boatId,
    worn,
    inBox,
    boxes: boxes.map((box) => ({ boxId: box.boxId, count: box.count, active: box.active ?? true, checked: box.checked ?? true })),
    checker: `${boatId}清点人`,
    confirmed: true,
  }
}

function batch(...boats: transfer.TransferBoat[]): TransferBatch {
  return { batchId: 'TR-001', boats }
}

describe('整组提交 - 逐船、逐箱复核', () => {
  it('每艘船只看本船明细，批次合计不能替未复核的船确认', () => {
    const good = boat('甲', 10, 8, [
      { boxId: 'A-1', count: 5 },
      { boxId: 'A-2', count: 3 },
    ])
    const uncheckedBox = boat('乙', 6, 4, [{ boxId: 'B-1', count: 4, checked: false }])
    const result = transfer.validateBatchSubmission(batch(good, uncheckedBox))
    expect(result.ok).toBe(false)
    expect(result.issues['乙'].join()).toContain('尚未逐箱复核')
    expect(result.issues['甲']).toEqual([])
  })

  it('未逐船确认的船不能被其他船的确认代替', () => {
    const confirmed = boat('甲', 10, 8, [{ boxId: 'A-1', count: 8 }])
    const unconfirmed = { ...boat('乙', 6, 4, [{ boxId: 'B-1', count: 4 }]), confirmed: false }
    const result = transfer.validateBatchSubmission(batch(confirmed, unconfirmed))
    expect(result.ok).toBe(false)
    expect(result.issues['乙'].join()).toContain('尚未逐船确认')
    expect(result.issues['甲']).toEqual([])
  })

  it('箱内数量与活动箱合计不一致应拒绝', () => {
    const mismatch = boat('甲', 10, 8, [
      { boxId: 'A-1', count: 5 },
      { boxId: 'A-2', count: 2 },
    ])
    const readiness = transfer.boatReadiness(mismatch)
    expect(readiness.ready).toBe(false)
    expect(readiness.issues.join()).toContain('不一致')
  })

  it('停用的箱子不计入箱内合计', () => {
    const withInactive = boat('甲', 10, 8, [
      { boxId: 'A-1', count: 8 },
      { boxId: 'A-2', count: 4, active: false },
    ])
    expect(transfer.boatReadiness(withInactive).ready).toBe(true)
  })

  it('每艘船独立就绪，整组仅在全船就绪时就绪', () => {
    const one = boat('甲', 10, 8, [{ boxId: 'A-1', count: 8 }])
    const two = boat('乙', 6, 4, [{ boxId: 'B-1', count: 4 }])
    expect(transfer.batchReadiness(batch(one)).ready).toBe(true)
    expect(transfer.batchReadiness(batch(one, two)).ready).toBe(true)
    const duplicate = transfer.batchReadiness(batch(one, boat('甲', 6, 4, [{ boxId: 'B-1', count: 4 }])))
    expect(duplicate.ready).toBe(false)
    expect(duplicate.issues.join()).toContain('重复')
  })

  it('批次合计只做展示，不参与就绪判定', () => {
    const totals = transfer.batchTotals(batch(boat('甲', 10, 8, [{ boxId: 'A-1', count: 8 }]), boat('乙', 6, 4, [{ boxId: 'B-1', count: 4 }])))
    expect(totals.worn).toBe(16)
    expect(totals.inBox).toBe(12)
    expect(totals.total).toBe(28)
    expect(totals.activeBoxes).toBe(2)
  })
})

describe('归还办理 - 两条路径自洽', () => {
  const input = {
    batchId: 'TR-001',
    fromBoat: '甲',
    qty: 8,
    toBoat: '乙',
    boatSideQty: 3,
    at: '2026-12-08T01:00:00Z',
    warehouseAvailable: 0,
  }

  it('仓管接收后补发：仓内 5 件待发，乙可带走 3 件', () => {
    const plan = transfer.planWarehouseThenReissue(input)
    expect(plan.ok).toBe(true)
    expect(plan.warehouseAvailable).toBe(5)
    expect(plan.boatTakeaway).toBe(3)
    expect(plan.ledger.returnedTotal).toBe(8)
  })

  it('船边交接其余入仓：同样的仓内 5 件与乙 3 件', () => {
    const plan = transfer.planBoatSideSplit(input)
    expect(plan.ok).toBe(true)
    expect(plan.warehouseAvailable).toBe(5)
    expect(plan.boatTakeaway).toBe(3)
    expect(plan.ledger.returnedTotal).toBe(8)
  })

  it('两条路径账目自洽', () => {
    const a = transfer.planWarehouseThenReissue(input)
    const b = transfer.planBoatSideSplit(input)
    expect(transfer.reconcileReturnPlans(a.ledger, b.ledger)).toEqual({ consistent: true, differences: [] })
  })

  it('两台手机先后恢复、各按一条路径合并后账目一致', () => {
    const a = transfer.planWarehouseThenReissue(input)
    const b = transfer.planBoatSideSplit(input)
    const ab = transfer.projectTransferEvents(transfer.mergeTransferEvents(a.events, b.events).events, 0)
    const ba = transfer.projectTransferEvents(transfer.mergeTransferEvents(b.events, a.events).events, 0)
    expect(ab.warehouseAvailable).toBe(5)
    expect(ba.warehouseAvailable).toBe(5)
    expect(ab.boatTakeaway['乙']).toBe(3)
    expect(ba.boatTakeaway['乙']).toBe(3)
    expect(ab.returnedTotal).toBe(8)
    expect(ba.returnedTotal).toBe(8)
  })

  it('船边清点不超过归还件数', () => {
    const plan = transfer.planBoatSideSplit({ ...input, boatSideQty: 10 })
    expect(plan.boatTakeaway).toBe(8)
    expect(plan.warehouseAvailable).toBe(0)
  })

  it('归还件数为 0 或负数应拒绝', () => {
    expect(transfer.planWarehouseThenReissue({ ...input, qty: 0 }).ok).toBe(false)
  })

  it('同一艘船不能既是来源又是接班船', () => {
    expect(transfer.planBoatSideSplit({ ...input, toBoat: '甲' }).ok).toBe(false)
  })
})

describe('事件合并 - 离线恢复幂等', () => {
  const event = (id: string, qty: number, at: string): TransferEvent => ({
    id,
    kind: 'boat_return',
    qty,
    at,
    boatId: '甲',
  })

  it('同一条事件重复回放只记一次', () => {
    const merged = transfer.mergeTransferEvents([event('e1', 8, '2026-12-08T01:00:00Z')], [event('e1', 8, '2026-12-08T01:00:00Z')])
    expect(merged.events).toHaveLength(1)
    expect(merged.duplicates).toBe(1)
    expect(merged.conflicts).toBe(0)
  })

  it('先恢复哪台手机，推演结果相同', () => {
    const local = [event('e1', 8, '2026-12-08T01:00:00Z'), { ...event('e2', 3, '2026-12-08T01:10:00Z'), kind: 'boat_handover' as const, boatId: '乙' }]
    const remote = [{ ...event('e2', 3, '2026-12-08T01:10:00Z'), kind: 'boat_handover' as const, boatId: '乙' }, event('e3', 5, '2026-12-08T01:20:00Z')]
    const one = transfer.projectTransferEvents(transfer.mergeTransferEvents(local, remote).events, 10)
    const two = transfer.projectTransferEvents(transfer.mergeTransferEvents(remote, local).events, 10)
    expect(one.warehouseAvailable).toBe(two.warehouseAvailable)
    expect(one.boatHolds).toEqual(two.boatHolds)
  })
})

describe('船边签名与烘干件', () => {
  const base = transfer.planBoatSideSplit({
    batchId: 'TR-001',
    fromBoat: '甲',
    qty: 8,
    toBoat: '乙',
    boatSideQty: 3,
    at: '2026-12-08T01:00:00Z',
    warehouseAvailable: 0,
  }).events

  it('乙签名后按其签名件数确定可带走件数', () => {
    const signature = transfer.signatureEvent({ batchId: 'TR-001', boatId: '乙', qty: 3, at: '2026-12-08T02:00:00Z' })
    const projection = transfer.projectTransferEvents([...base, signature], 0)
    expect(projection.boatTakeaway['乙']).toBe(3)
    expect(projection.boatHolds['乙']).toBe(3)
  })

  it('中途拿走两件去烘干后重送签名，可带走向实持数收敛，并能查到找回责任人', () => {
    const signature = transfer.signatureEvent({ batchId: 'TR-001', boatId: '乙', qty: 3, at: '2026-12-08T02:00:00Z' })
    const dry = transfer.planDryOut({ batchId: 'TR-001', qty: 2, from: 'boat', boatId: '乙', custodian: '王仓管', at: '2026-12-08T03:00:00Z' })
    const resend = transfer.signatureEvent({ batchId: 'TR-001', boatId: '乙', qty: 3, at: '2026-12-08T04:00:00Z' })
    const merged = transfer.mergeTransferEvents([...base, signature, dry, resend], [resend, dry])
    const projection = transfer.projectTransferEvents(merged.events, 0)

    expect(merged.duplicates).toBe(3)
    expect(projection.boatHolds['乙']).toBe(1)
    expect(projection.boatTakeaway['乙']).toBe(1)
    expect(projection.warehouseAvailable).toBe(5)
    expect(transfer.allocatableToNextBoat(projection)).toBe(5)
    expect(transfer.dryingCustody(projection)).toEqual({ qty: 2, responsibles: ['王仓管'] })
  })

  it('取走烘干必须留下保管人，否则计入未登记责任人', () => {
    const dry = transfer.planDryOut({ batchId: 'TR-001', qty: 2, from: 'warehouse', custodian: '' })
    const projection = transfer.projectTransferEvents([...base, dry], 0)
    expect(projection.dryingResponsibles).toEqual(['未登记责任人'])
    expect(projection.warehouseAvailable).toBe(3)
  })

  it('烘干件找回后在外数量核销，仓内实数恢复', () => {
    const dry = transfer.planDryOut({ batchId: 'TR-001', qty: 2, from: 'warehouse', custodian: '王仓管', at: '2026-12-08T03:00:00Z' })
    const back = transfer.planDryReturn({ batchId: 'TR-001', qty: 2, to: 'warehouse', custodian: '王仓管', at: '2026-12-08T05:00:00Z' })
    const projection = transfer.projectTransferEvents([...base, dry, back], 0)
    expect(projection.dryingQty).toBe(0)
    expect(projection.warehouseAvailable).toBe(5)
    expect(projection.dryingResponsibles).toEqual([])
  })
})
