<template>
  <section class="transfer-page">
    <header class="transfer-head">
      <div>
        <p class="eyebrow">车辆管理 · 现场清点</p>
        <h2>转运船救生衣复点</h2>
        <p class="hint">
          按数艘转运船整组提交实际穿着与箱内数量，逐船、逐只活动箱复核；一艘船是否就绪只看本船明细，
          不靠批次合计确认。
        </p>
      </div>
      <div class="head-actions">
        <RouterLink class="btn ghost" to="/vehicle">返回车辆管理</RouterLink>
        <button class="btn" type="button" data-testid="transfer-export" @click="exportEvents">导出本机事件</button>
      </div>
    </header>

    <p v-if="message" class="flash" :class="{ error: messageError }" data-testid="transfer-message">{{ message }}</p>

    <section class="panel">
      <div class="panel-head">
        <h3>整组复点</h3>
        <div class="inline">
          <label class="inline-label">
            批次
            <select v-model="activeBatch" data-testid="transfer-batch" @change="loadBatch">
              <option v-for="batchId in batchIds" :key="batchId" :value="batchId">{{ batchId }}</option>
            </select>
          </label>
          <input v-model="newBatch" class="batch-input" data-testid="transfer-new-batch" placeholder="新批次号，如 TR-002" />
          <button class="btn" type="button" data-testid="transfer-add-batch" @click="addBatch">新建批次</button>
          <button class="btn" type="button" data-testid="transfer-add-boat" @click="addBoat">添加一艘船</button>
          <label class="inline-label">
            仓内起始实数
            <input
              v-model.number="baseline"
              type="number"
              min="0"
              step="1"
              data-testid="transfer-baseline"
              @change="applyBaseline"
            />
          </label>
        </div>
      </div>

      <p class="batch-totals" data-testid="transfer-totals">
        批次合计（仅供展示）：穿着 {{ totals.worn }} 件 · 箱内 {{ totals.inBox }} 件 · 活动箱 {{ totals.activeBoxes }} 只
      </p>

      <article v-for="(boat, boatIndex) in boats" :key="boatIndex" class="boat-card" :data-testid="`boat-${boat.boatId}`">
        <div class="boat-head">
          <strong>转运船 {{ boat.boatId }}</strong>
          <span class="pill" :class="{ ready: boatReadiness(boat).ready, notReady: !boatReadiness(boat).ready }">
            {{ boatReadiness(boat).ready ? '本船就绪' : '本船未就绪' }}
          </span>
          <button class="btn small" type="button" :data-testid="`boat-confirm-${boat.boatId}`" @click="confirmBoat(boat)">
            逐船确认
          </button>
          <button class="link danger" type="button" @click="removeBoat(boat)">移出本组</button>
        </div>

        <div class="boat-fields">
          <label>船号<input v-model="boat.boatId" :data-testid="`boat-id-${boat.boatId}`" /></label>
          <label>实际穿着<input v-model.number="boat.worn" type="number" min="0" step="1" data-testid="boat-worn" /></label>
          <label>箱内数量<input v-model.number="boat.inBox" type="number" min="0" step="1" data-testid="boat-inbox" /></label>
          <label>清点人<input v-model="boat.checker" data-testid="boat-checker" /></label>
          <label class="check">已逐船确认<input v-model="boat.confirmed" type="checkbox" data-testid="boat-confirmed" /></label>
        </div>

        <div class="boxes">
          <div class="boxes-head">
            <span>活动箱明细（逐只开箱复核）</span>
            <button class="btn small" type="button" @click="addBox(boat)">加一只箱</button>
          </div>
          <div v-for="(box, index) in boat.boxes" :key="index" class="box-row" :data-testid="`box-${boat.boatId}-${index}`">
            <input v-model="box.boxId" class="box-id" placeholder="箱号" />
            <input v-model.number="box.count" class="box-count" type="number" min="1" step="1" placeholder="件数" />
            <label class="check"><input v-model="box.active" type="checkbox" /> 活动箱</label>
            <label class="check"><input v-model="box.checked" type="checkbox" /> 已复核</label>
            <button class="link danger" type="button" @click="removeBox(boat, index)">删除</button>
          </div>
          <p v-if="boat.boxes.length === 0" class="hint">本船尚未登记活动箱；箱内数量大于 0 时无法确认就绪。</p>
        </div>

        <ul v-if="boatReadiness(boat).issues.length" class="issues" :data-testid="`boat-issues-${boat.boatId}`">
          <li v-for="issue in boatReadiness(boat).issues" :key="issue">{{ issue }}</li>
        </ul>

        <div class="boat-foot">
          <button class="btn" type="button" @click="saveBoat(boat)">保存本船</button>
          <span class="hint">本船 {{ boat.worn + boat.inBox }} 件（穿着 + 箱内）</span>
        </div>
      </article>

      <p v-if="boats.length === 0 && !loadedFromSeed" class="hint">本批次还没有船，请先“添加一艘船”。</p>

      <div class="panel-foot">
        <button class="btn primary" type="button" data-testid="transfer-submit-batch" @click="submitWholeBatch">
          整组提交（逐船确认后）
        </button>
        <span class="hint">整组提交只验证每艘船本身；任何一艘未逐船确认都会被点名。</span>
      </div>
    </section>

    <section class="panel" data-testid="transfer-return">
      <div class="panel-head">
        <h3>归还办理</h3>
        <span class="pill" data-testid="warehouse-available">仓内待发 {{ projection.warehouseAvailable }} 件</span>
      </div>
      <p class="hint">
        甲船靠岸归还、接班船已在船边清点其中一部分但尚未回仓时，可走“仓管接收后补发”或“船边交接、其余入仓”，
        两条路径的仓内待发实数与接班船可带走件数应一致。
      </p>

      <div class="return-grid">
        <label>归还来源船<input v-model="returnForm.fromBoat" data-testid="return-from" /></label>
        <label>归还件数<input v-model.number="returnForm.qty" type="number" min="1" step="1" data-testid="return-qty" /></label>
        <label>接班船<input v-model="returnForm.toBoat" data-testid="return-to" /></label>
        <label>船边已清点<input v-model.number="returnForm.boatSideQty" type="number" min="0" step="1" data-testid="return-boat-side" /></label>
        <label class="radio-line">
          办理路径
          <span>
            <label class="check"><input v-model="returnForm.path" type="radio" value="warehouse_then_reissue" /> 仓管接收后补发</label>
            <label class="check"><input v-model="returnForm.path" type="radio" value="boat_side_split" /> 船边交接、其余入仓</label>
          </span>
        </label>
      </div>

      <div class="preview" data-testid="return-preview">
        <div>
          <span>仓管接收后补发</span>
          <strong>{{ preview.warehouse.warehouseAvailable }} 件待发 · {{ returnForm.toBoat || '接班船' }}可带走 {{ preview.warehouse.boatTakeaway }}</strong>
        </div>
        <div>
          <span>船边交接、其余入仓</span>
          <strong>{{ preview.boatSide.warehouseAvailable }} 件待发 · {{ returnForm.toBoat || '接班船' }}可带走 {{ preview.boatSide.boatTakeaway }}</strong>
        </div>
        <div>
          <span>两路径自洽</span>
          <strong :class="{ bad: !preview.consistent }">{{ preview.consistent ? '一致' : preview.differences.join('；') }}</strong>
        </div>
      </div>

      <button class="btn primary" type="button" data-testid="return-submit" @click="submitReturn">按所选路径办理</button>
    </section>

    <section class="panel" data-testid="transfer-stock">
      <div class="panel-head">
        <h3>船边签名与烘干件</h3>
      </div>
      <div class="return-grid">
        <label>签名船号<input v-model="signatureForm.boatId" data-testid="signature-boat" /></label>
        <label>签名件数<input v-model.number="signatureForm.qty" type="number" min="1" step="1" data-testid="signature-qty" /></label>
        <button class="btn" type="button" data-testid="signature-submit" @click="submitSignature">记录船边签名</button>
      </div>

      <div class="return-grid">
        <label>取走件数<input v-model.number="dryForm.qty" type="number" min="1" step="1" data-testid="dry-qty" /></label>
        <label>从哪一侧取
          <select v-model="dryForm.from" data-testid="dry-from">
            <option value="boat">船上</option>
            <option value="warehouse">仓内</option>
          </select>
        </label>
        <label v-if="dryForm.from === 'boat'">船号<input v-model="dryForm.boatId" data-testid="dry-boat" /></label>
        <label>保管人<input v-model="dryForm.custodian" data-testid="dry-custodian" /></label>
        <button class="btn" type="button" data-testid="dry-submit" @click="submitDryOut">登记取走烘干</button>
      </div>

      <div class="return-grid">
        <label>找回件数<input v-model.number="dryReturnForm.qty" type="number" min="1" step="1" data-testid="dry-return-qty" /></label>
        <label>归还到
          <select v-model="dryReturnForm.to" data-testid="dry-return-to">
            <option value="warehouse">仓内</option>
            <option value="boat">船上</option>
          </select>
        </label>
        <label v-if="dryReturnForm.to === 'boat'">船号<input v-model="dryReturnForm.boatId" data-testid="dry-return-boat" /></label>
        <label>保管人<input v-model="dryReturnForm.custodian" data-testid="dry-return-custodian" /></label>
        <button class="btn" type="button" data-testid="dry-return-submit" @click="submitDryReturn">登记烘干件找回</button>
      </div>

      <div class="stock-grid">
        <div>
          <span>下一艘船可发</span>
          <strong data-testid="next-boat-allocatable">{{ nextBoatAllocatable }} 件</strong>
        </div>
        <div>
          <span>各船可带走</span>
          <strong data-testid="boat-takeaway">{{ takeawayText }}</strong>
        </div>
        <div>
          <span>在外烘干件</span>
          <strong data-testid="drying-total">{{ projection.dryingQty }} 件</strong>
        </div>
        <div>
          <span>找回责任人</span>
          <strong data-testid="drying-responsibles">{{ projection.dryingResponsibles.join('、') || '无' }}</strong>
        </div>
      </div>
      <p class="hint">签名以最新一条为准；重送同一份签名只记一次，改签后按最新签名计算可带走件数。</p>
    </section>

    <section class="panel">
      <div class="panel-head">
        <h3>两台手机恢复</h3>
        <span class="pill">本机事件 {{ events.length }} 条</span>
      </div>
      <p class="hint">
        两台手机先后恢复时，把对方导出的事件粘贴进来合并：同一事件按幂等键只记一次，先恢复哪台结果都一样。
      </p>
      <textarea v-model="importText" data-testid="transfer-import-text" placeholder="粘贴另一台手机导出的 JSON 事件数组"></textarea>
      <div class="panel-foot">
        <button class="btn primary" type="button" data-testid="transfer-import" @click="importEvents">合并对方事件</button>
        <span v-if="importResult" class="hint" data-testid="transfer-import-result">{{ importResult }}</span>
      </div>
      <table v-if="events.length" class="event-table">
        <thead>
          <tr><th>时间</th><th>事件</th><th>件数</th><th>对象</th><th>路径 / 保管人</th></tr>
        </thead>
        <tbody>
          <tr v-for="event in events" :key="event.id">
            <td>{{ event.at }}</td>
            <td>{{ kindLabel(event.kind) }}</td>
            <td>{{ event.qty }}</td>
            <td>{{ event.boatId || '仓' }}</td>
            <td>{{ event.path ? pathLabel(event.path) : event.custodian || event.from || event.to || '' }}</td>
          </tr>
        </tbody>
      </table>
    </section>
  </section>
</template>

<script setup lang="ts">
import { computed, onMounted, reactive, ref } from 'vue'

import {
  batchBoats,
  listBatchIds,
  listBatchRows,
  recordDryOut,
  recordDryReturn,
  recordReturn,
  recordSignature,
  saveBatchDraft,
  setTransferBaseline,
  submitBatch,
  transferBaseline,
  transferEvents,
  transferProjection,
  importTransferEvents,
  upsertBoat,
  updateBoatRow,
} from '@/api/transfer-service'
import {
  allocatableToNextBoat,
  batchTotals,
  boatReadiness,
  planBoatSideSplit,
  planWarehouseThenReissue,
  reconcileReturnPlans,
} from '@/domain/transfer'
import type { ReturnPath, TransferBoat, TransferBox, TransferEvent } from '@/domain/transfer'

const batchIds = ref<string[]>([])
const activeBatch = ref('')
const baseline = ref(0)
const loadedFromSeed = ref(false)
const newBatch = ref('')
const boats = ref<TransferBoat[]>([])
const message = ref('')
const messageError = ref(false)
const events = ref<TransferEvent[]>([])
const importText = ref('')
const importResult = ref('')

const returnForm = reactive({
  fromBoat: '甲',
  qty: 8,
  toBoat: '乙',
  boatSideQty: 3,
  path: 'warehouse_then_reissue' as ReturnPath,
})
const signatureForm = reactive({ boatId: '乙', qty: 3 })
const dryForm = reactive({ qty: 2, from: 'boat' as 'boat' | 'warehouse', boatId: '乙', custodian: '' })
const dryReturnForm = reactive({ qty: 1, to: 'warehouse' as 'warehouse' | 'boat', boatId: '乙', custodian: '' })

const projection = ref(transferProjection())

const totals = computed(() => batchTotals({ batchId: activeBatch.value, boats: boats.value }))

const preview = computed(() => {
  const start = Math.max(0, projection.value.warehouseAvailable)
  const base = { ...returnForm, batchId: activeBatch.value || 'TR-001', warehouseAvailable: start, at: '2026-12-08T00:00:00Z' }
  const warehouse = planWarehouseThenReissue(base)
  const boatSide = planBoatSideSplit(base)
  const reconcile = reconcileReturnPlans(warehouse.ledger, boatSide.ledger)
  return {
    warehouse: warehouse.ledger,
    boatSide: boatSide.ledger,
    consistent: reconcile.consistent,
    differences: reconcile.differences,
  }
})

const nextBoatAllocatable = computed(() => allocatableToNextBoat(projection.value))
const takeawayText = computed(() =>
  Object.entries(projection.value.boatTakeaway)
    .filter(([, qty]) => qty > 0)
    .map(([boatId, qty]) => `${boatId} ${qty} 件`)
    .join(' · ') || '无',
)

function notify(text: string, error = false) {
  message.value = text
  messageError.value = error
}

function kindLabel(kind: string): string {
  const labels: Record<string, string> = {
    boat_return: '归还',
    warehouse_receipt: '入仓',
    reissue: '补发',
    boat_handover: '船边交接',
    boat_signature: '船边签名',
    dry_out: '取走烘干',
    dry_return: '烘干找回',
  }
  return labels[kind] ?? kind
}

function pathLabel(path: string): string {
  return path === 'boat_side_split' ? '船边交接' : '仓管接收后补发'
}

function loadBatch() {
  boats.value = structuredClone(batchBoats(activeBatch.value))
  loadedFromSeed.value = boats.value.length > 0
}

function addBatch() {
  const id = newBatch.value.trim()
  if (!id) {
    notify('请填写新批次号', true)
    return
  }
  if (!batchIds.value.includes(id)) batchIds.value = [...batchIds.value, id].sort()
  activeBatch.value = id
  newBatch.value = ''
  boats.value = []
  notify(`已新建批次 ${id}，请添加转运船`)
}

function addBoat() {
  const id = `船${boats.value.length + 1}`
  if (!activeBatch.value) {
    notify('请先选择或新建批次', true)
    return
  }
  const boat: TransferBoat = { boatId: id, worn: 0, inBox: 0, boxes: [], checker: '', confirmed: false }
  boats.value = [...boats.value, boat]
  upsertBoat({ batchId: activeBatch.value, ...boat })
  notify(`已添加 ${id}，请填写实际穿着与活动箱`)
}

function removeBoat(boat: TransferBoat) {
  const rows = listBatchRows(activeBatch.value)
  const row = rows.find((item) => String(item['船号'] ?? '') === boat.boatId)
  if (row) updateBoatRow(Number(row.id), { '逐船确认': '否', status: '已撤回', pending: false, abnormal: true })
  boats.value = boats.value.filter((item) => item.boatId !== boat.boatId)
  notify(`已移出 ${boat.boatId}`)
}

function addBox(boat: TransferBoat) {
  const box: TransferBox = { boxId: `箱${boat.boxes.length + 1}`, count: 1, active: true, checked: false }
  boat.boxes = [...boat.boxes, box]
}

function removeBox(boat: TransferBoat, index: number) {
  boat.boxes = boat.boxes.filter((_, i) => i !== index)
}

function saveBoat(boat: TransferBoat) {
  upsertBoat({
    batchId: activeBatch.value,
    boatId: boat.boatId,
    worn: Number(boat.worn),
    inBox: Number(boat.inBox),
    boxes: boat.boxes,
    checker: boat.checker,
    confirmed: boat.confirmed,
  })
  saveBatchDraft(activeBatch.value, boats.value)
  notify(`已保存 ${boat.boatId}`)
}

function confirmBoat(boat: TransferBoat) {
  boat.confirmed = true
  saveBoat(boat)
  notify(`已逐船确认 ${boat.boatId}`)
}

function submitWholeBatch() {
  // 先把每艘船的编辑落盘，再做整组逐船校验。
  for (const boat of boats.value) saveBoat(boat)
  const result = submitBatch(activeBatch.value)
  if (!result.ok) {
    const detail = Object.entries(result.issues)
      .filter(([, issues]) => issues.length)
      .map(([boatId, issues]) => `${boatId}：${issues.join('；')}`)
    notify(`${result.message}${detail.length ? `（${detail.join('｜')}）` : ''}`, true)
    return
  }
  loadBatch()
  notify(result.message)
}

function submitReturn() {
  const result = recordReturn({
    batchId: activeBatch.value || 'TR-001',
    fromBoat: returnForm.fromBoat,
    qty: returnForm.qty,
    toBoat: returnForm.toBoat,
    boatSideQty: returnForm.boatSideQty,
    path: returnForm.path,
    warehouseAvailable: Math.max(0, projection.value.warehouseAvailable),
  })
  if (!result.ok) {
    notify(result.message, true)
    return
  }
  refreshLedger()
  notify(result.message)
}

function submitSignature() {
  if (!activeBatch.value) {
    notify('请先选择批次', true)
    return
  }
  recordSignature({ batchId: activeBatch.value, boatId: signatureForm.boatId, qty: signatureForm.qty })
  refreshLedger()
  notify(`已记录 ${signatureForm.boatId} 船边签名 ${signatureForm.qty} 件`)
}

function submitDryOut() {
  if (!activeBatch.value) {
    notify('请先选择批次', true)
    return
  }
  if (!dryForm.custodian.trim()) {
    notify('取走烘干必须登记保管人，否则无法确定谁负责找回', true)
    return
  }
  if (dryForm.from === 'boat' && !dryForm.boatId.trim()) {
    notify('从船上取走需填写船号', true)
    return
  }
  recordDryOut({
    batchId: activeBatch.value,
    qty: dryForm.qty,
    from: dryForm.from,
    boatId: dryForm.from === 'boat' ? dryForm.boatId : undefined,
    custodian: dryForm.custodian,
  })
  refreshLedger()
  notify(`已登记 ${dryForm.custodian} 取走 ${dryForm.qty} 件烘干`)
}

function submitDryReturn() {
  if (!activeBatch.value) {
    notify('请先选择批次', true)
    return
  }
  if (!dryReturnForm.custodian.trim()) {
    notify('找回烘干件需填写保管人', true)
    return
  }
  recordDryReturn({
    batchId: activeBatch.value,
    qty: dryReturnForm.qty,
    to: dryReturnForm.to,
    boatId: dryReturnForm.to === 'boat' ? dryReturnForm.boatId : undefined,
    custodian: dryReturnForm.custodian,
  })
  refreshLedger()
  notify(`${dryReturnForm.custodian} 名下烘干件已核销 ${dryReturnForm.qty} 件`)
}

function refreshLedger() {
  events.value = transferEvents()
  projection.value = transferProjection()
}

function exportEvents() {
  const payload = JSON.stringify(transferEvents(), null, 2)
  const blob = new Blob([payload], { type: 'application/json;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = 'transfer-events.json'
  document.body.appendChild(anchor)
  anchor.click()
  document.body.removeChild(anchor)
  URL.revokeObjectURL(url)
}

function importEvents() {
  try {
    const parsed = JSON.parse(importText.value)
    if (!Array.isArray(parsed)) throw new Error('请粘贴事件数组')
    const result = importTransferEvents(parsed as TransferEvent[])
    importText.value = ''
    importResult.value = `合并完成：共 ${result.total} 条，重复 ${result.duplicates} 条，冲突 ${result.conflicts} 条`
    refreshLedger()
    notify(importResult.value)
  } catch (error) {
    notify(error instanceof Error ? error.message : '合并失败', true)
  }
}

function applyBaseline() {
  const value = Math.max(0, Math.floor(Number(baseline.value) || 0))
  setTransferBaseline(value)
  baseline.value = value
  refreshLedger()
  notify(`仓内起始实数已设为 ${value} 件`)
}

onMounted(() => {
  // 示例场景从仓内 0 件起算；已有真实基线则沿用本机保存的值。
  baseline.value = transferBaseline()
  batchIds.value = listBatchIds()
  activeBatch.value = batchIds.value[0] ?? ''
  if (activeBatch.value) loadBatch()
  refreshLedger()
})
</script>

<style scoped>
.transfer-page {
  display: grid;
  gap: 16px;
  max-width: 980px;
}
.transfer-head {
  display: flex;
  justify-content: space-between;
  gap: 16px;
  flex-wrap: wrap;
}
.eyebrow {
  color: var(--muted);
  font-size: 12px;
  margin: 0;
}
.hint {
  color: var(--muted);
  font-size: 13px;
  margin: 6px 0;
}
.head-actions, .panel-foot, .inline {
  display: flex;
  gap: 8px;
  flex-wrap: wrap;
  align-items: center;
}
.panel {
  background: #fff;
  border: 1px solid var(--border);
  border-radius: 12px;
  padding: 14px;
}
.panel-head {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 10px;
  flex-wrap: wrap;
  margin-bottom: 8px;
}
.panel-head h3 {
  margin: 0;
  font-size: 17px;
}
.flash {
  border-radius: 8px;
  background: #e5f4ea;
  color: #14532d;
  padding: 8px 10px;
  font-size: 13px;
  margin: 0;
}
.flash.error {
  background: #fdeaea;
  color: #8a1c1c;
}
.batch-totals {
  color: var(--muted);
  font-size: 13px;
}
.boat-card {
  border: 1px solid var(--border);
  border-radius: 10px;
  padding: 12px;
  margin: 10px 0;
  background: #fbfdfb;
}
.boat-head {
  display: flex;
  gap: 8px;
  align-items: center;
  flex-wrap: wrap;
}
.boat-fields, .return-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(150px, 1fr));
  gap: 8px;
  margin: 10px 0;
}
.boat-fields label, .return-grid label {
  display: grid;
  gap: 4px;
  font-size: 12px;
  color: var(--muted);
}
.boat-fields input, .return-grid input, .return-grid select, textarea {
  font: inherit;
  border: 1px solid #9eafa4;
  border-radius: 6px;
  padding: 8px;
  width: 100%;
}
.check {
  display: flex !important;
  align-items: center;
  gap: 6px;
  font-size: 13px;
  color: var(--ink);
}
.check input {
  width: auto;
}
.boxes {
  border-top: 1px dashed var(--border);
  padding-top: 8px;
}
.boxes-head {
  display: flex;
  justify-content: space-between;
  align-items: center;
  font-size: 13px;
  color: var(--muted);
}
.box-row {
  display: flex;
  gap: 8px;
  align-items: center;
  flex-wrap: wrap;
  padding: 6px 0;
  border-bottom: 1px solid #eef2ef;
}
.box-id {
  width: 90px !important;
}
.box-count {
  width: 80px !important;
}
.issues {
  margin: 8px 0;
  padding-left: 18px;
  color: #a33a1c;
  font-size: 13px;
}
.boat-foot {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}
.pill {
  border-radius: 999px;
  padding: 2px 10px;
  font-size: 12px;
  background: #eef2f7;
}
.pill.ready {
  background: #dff0e2;
  color: #14532d;
}
.pill.notReady {
  background: #fde7d6;
  color: #8a3b12;
}
.preview, .stock-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(180px, 1fr));
  gap: 8px;
  margin: 10px 0;
}
.preview div, .stock-grid div {
  border: 1px solid var(--border);
  border-radius: 8px;
  padding: 8px 10px;
  font-size: 13px;
}
.preview span, .stock-grid span {
  display: block;
  color: var(--muted);
  font-size: 12px;
}
.preview strong, .stock-grid strong {
  display: block;
  margin-top: 2px;
}
.preview strong.bad {
  color: #a33a1c;
}
textarea {
  min-height: 90px;
}
.event-table {
  width: 100%;
  border-collapse: collapse;
  margin-top: 10px;
  font-size: 12px;
  display: block;
  overflow-x: auto;
}
.event-table th, .event-table td {
  border-bottom: 1px solid var(--border);
  padding: 6px 8px;
  text-align: left;
  white-space: nowrap;
}
.btn.small {
  min-height: 32px;
  padding: 2px 10px;
  font-size: 12px;
}
.link.danger {
  color: #a33a1c;
}
@media (max-width: 640px) {
  .boat-fields, .return-grid {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
  .event-table {
    font-size: 11px;
  }
}
</style>
