import { NextRequest } from 'next/server'
import { revalidatePath } from 'next/cache'
import {
  addChangeRecord,
  updateChangeRecord,
  deleteChangeRecord,
  deleteChangePhoto,
} from '@/lib/changes'
import {
  addIncomingDefect,
  updateIncomingDefect,
  deleteIncomingDefect,
  removeInspectionIncoming,
  upsertInspectionIncoming,
} from '@/lib/incoming-defects'
import {
  addOutsourceBlockMembers,
  appendComponent,
  assignJobToStage,
  assignToStage,
  closeReturn,
  setReturnDueDate,
  createDailyFocusItem,
  createExpense,
  createExpenses,
  createNote,
  updateNote,
  deleteNote,
  raisePartDrawingChange,
  clearPartDrawingChange,
  createHandover,
  createOutsourceBlockAt,
  createProcurement,
  createProcurementProduct,
  findDuplicateProcurement,
  createReturn,
  createVendor,
  deleteDailyFocusItem,
  deleteExpense,
  deleteHandover,
  deleteProcurement,
  deleteProcurementProduct,
  dismissProcurementNeed,
  getProcurementNeeds,
  getActiveUsers,
  getStageDoneBy,
  deleteComponent,
  deleteOutsourceBlock,
  deletePartPhoto,
  removeOutsourceBlockMember,
  finishJobStage,
  finishStage,
  getCachedMutationResponse,
  getJob,
  createJob,
  confirmJob,
  deleteJob,
  getMasterRowsByIds,
  insertComponentAfter,
  recordMutationResponse,
  markJobAsDraft,
  prepareShipping,
  deleteShipment,
  updateShipmentNote,
  updateShipmentPartQty,
  setBlockMembersReturnedQty,
  setBlockMemberUnitPrice,
  setBlockMemberQty,
  setComponentImage,
  setJobPin,
  setJobStagePin,
  setInspectionVerdict,
  setInspectionVerdictDetail,
  setOutsourceBlockStages,
  setJobIsProduct,
  setJobPaused,
  setJobType,
  setMemberReturnedQty,
  setPartRoute,
  setStageDoneQty,
  syncAutoShipments,
  revokeStageFinish,
  setStageFinishBy,
  startJobStage,
  startStage,
  undoJobStage,
  undoStage,
  undoStageStart,
  updateComponent,
  updateCustomer,
  updateDailyFocusItem,
  updateExpense,
  updateHandover,
  getProcurementStatus,
  updateProcurement,
  updateProcurementProduct,
  updateJob,
  setJobStagePlan,
  updateOutsourceBlock,
  stampBlockWechatSent,
  updateShipmentFinance,
  updateVendor,
  upsertCustomerByName,
  upsertInspectionReport,
  createCaiwuRow,
  updateCaiwuRow,
  deleteCaiwuRow,
  createPoLine,
  updatePoLine,
  deletePoLine,
  createMoneyEvent,
  voidMoneyEvent,
  setJobBillable,
  type BlockPatch,
  type CaiwuPatch,
  type ComponentPatch,
  type CreateReturnInput,
  type CustomerPatch,
  type AddBlockMemberInput,
  type DailyFocusPatch,
  type NewCaiwuInput,
  type ExpensePatch,
  type HandoverPatch,
  type JobPatch,
  type NewBlockInput,
  type NewDailyFocusInput,
  type NewExpenseInput,
  type NewHandoverInput,
  type NewMoneyEventInput,
  type NewProcurementInput,
  type NewProcurementProductInput,
  type PoLinePatch,
  resolvePartId,
  type ProcurementPatch,
  type ProcurementProductPatch,
  type ShipmentFinancePatch,
  type VendorPatch,
  getFinanceRows,
  getCustomerStatementLines,
  getOutsourceBlockRows,
  getVendors,
} from '@/lib/db'
import {
  canApproveProcurement,
  canDeleteProcurement,
  canApplyLoan,
  canManageTools,
  canEditHrArchive,
  canUploadHrArchive,
  canEditPartRoute,
  canApproveLoan,
  canFilePayRequest,
  canReviewPayRequest,
  canFinalApprovePayRequest,
  isPayReviewer,
  canSettleAccounts,
  canConfirmDuizhang,
  canClickStage,
  canCreatePartRow,
  canDeleteHrRecord,
  canEditDorm,
  canEditAttendance,
  canEditHrRecord,
  canDeletePartRow,
  canManageOutsource,
  canTransferOutsource,
  canCancelTransferOutsource,
  canEditShipment,
  canSeeExpenses,
  canSeeOrderLedger,
  canEditQuality,
  canEditQualityOwner,
  ownerOnlyEdit,
  canEditWarehouse,
  canRenameUploadedJob,
  canRunReturnRework,
  canUploadDrawing,
  canWriteCommSheet,
  canWriteNcProgram,
  canWriteReturnCause,
  canWriteReturnPlan,
  canUndoFinishedStage,
  canFixReport,
  stageScopeFor,
  canSeeFactoryPulse,
  canEditPlan,
  canEditCanteen,
  canSeeMoney,
  canSeeOutsourceMoney,
  canUseNotes,
  currentUser,
  canSeeAllHr,
  hrDeptOf,
  requireCommerce,
  requireHrUser,
  requireOutsourceManager,
  requirePartRouteEditor,
  requireReturnsDesk,
  requireUser,
  type AuthUser,
} from '@/lib/auth'
import {
  addComplaint,
  deleteComplaint,
  deleteComplaintPhoto,
  updateComplaint,
} from '@/lib/complaints'
import { setDefectAction } from '@/lib/defect-actions'
import { writeReturnFlow } from '@/lib/return-flow-store'
import { addToolIssue, deleteToolIssue, settleToolIssues } from '@/lib/tool'
import { getReworkJobs, saveReworkJob, setReworkRate } from '@/lib/rework-job'
import { putInTrash, takeFromTrash } from '@/lib/procurement-trash'
import {
  createArchivePerson,
  deleteArchivePerson,
  setArchiveLeft,
  updateArchivePerson,
} from '@/lib/hr-archive'
import {
  addNcProgram,
  deleteNcProgram,
  updateNcProgram,
} from '@/lib/nc-program-store'
import { deleteDrawingFile } from '@/lib/drawing-file'
import { deleteCommPhoto, saveCommSheet } from '@/lib/comm-sheet-store'
import { isCommTopic, type CommSheet } from '@/lib/comm-sheet'
import { reuseKey } from '@/lib/nc-program'
import type { ReturnFlowEntry } from '@/lib/return-flow'
import {
  addImprovement,
  deleteImprovement,
  updateImprovement,
} from '@/lib/improvements'
import {
  addStockMove,
  addStockMoves,
  deleteStockMove,
  updateStockMove,
  type NewStockMove,
} from '@/lib/warehouse'
import {
  addWorkShare,
  normalizeShares,
  setPersonSplit,
  setWorkSplit,
  updatePersonShare,
  workSplitKey,
  type PersonPart,
  type WorkShare,
} from '@/lib/work-split'
import { setValueEdit } from '@/lib/report-value'
import { setGroupMembers } from '@/lib/report-group'
import { removeActivity, rememberActivity, renameActivity } from '@/lib/outsource-activity'
import { addPickerName, hidePickerName, renamePickerName, restorePickerName } from '@/lib/people-picker'
import { deleteBalloonSheet, updateBalloonSheet } from '@/lib/balloon-store'
import { addRushRecord, deleteRushRecord, updateRushRecord } from '@/lib/rush-fee'
import { sheetVerdict, type BalloonSheetPatch } from '@/lib/balloon'
import {
  addProcessDefect,
  deleteProcessDefect,
  updateProcessDefect,
} from '@/lib/process-defects'
import {
  addScrapRecord,
  deleteScrapRecord,
  removeInspectionScrap,
  updateScrapRecord,
  upsertInspectionScrap,
} from '@/lib/scrap'
import { setJobPickup } from '@/lib/pickup'
import { setJobConfirm } from '@/lib/pending-confirm'
import { clearTransfers, getTransfer, setTransfer } from '@/lib/outsource-transfer'
import { importOrderLedger, type OrderImportItem } from '@/lib/order-import'
import { addSemiStock, deleteSemiStock, updateSemiStock, type SemiStockInput } from '@/lib/semi-stock'
import { deleteQualityFile, deleteQualityFilePhoto, updateQualityFile } from '@/lib/quality-files'
import {
  isRateList,
  isScalarRateKey,
  setQuoteRateItem,
  setQuoteScalar,
} from '@/lib/quote-store'
import { isValidRate } from '@/lib/quote'
import {
  addDormEntry,
  deleteDormEntry,
  updateDormEntry,
} from '@/lib/dorm'
import {
  addHrRecord,
  addHrRecords,
  deleteHrBatch,
  findLatestHrBatch,
  getAttendanceSummary,
  restoreAttendanceSummary,
  saveAttendanceSummary,
  setHrPersonDept,
  deleteHrRecord as deleteHrRecordRow,
  isValidHrInput,
  isValidHrPatch,
  updateHrRecord,
} from '@/lib/hr'
import {
  deleteHrNote,
  deleteHrNotesForRecord,
  moveHrNotes,
} from '@/lib/hr-note-file'
import {
  allDepartments,
  isPayrollMonth,
  isValidDeptName,
  isRuleKey,
  isValidAdjust,
  isValidDeptHours,
  isValidMonthlyCny,
  isValidPayrollMoney,
  isValidRuleValue,
  PAYROLL_MONEY_KEYS,
  monthLabel as payrollMonthLabel,
  payrollTotal,
  NO_DEPARTMENT,
  type PayrollLine,
} from '@/lib/payroll'
import {
  clearPayrollPaid,
  deleteSalaryChange,
  loadPayroll,
  markPayrollPaid,
  recordSalaryChange,
  renamePayrollPerson,
  setPayrollBase,
  addPayrollDept,
  getPayrollRules,
  importPayrollBase,
  removePayrollDept,
  setPayrollDept,
  setPayrollDeptHours,
  setPayrollDeptSaturdayHours,
  setPayrollHousing,
  setPayrollLine,
  setPayrollRule,
  setPayrollAttendanceLinked,
  setSalaryChangeReason,
} from '@/lib/payroll-store'
import { shanghaiDay, today } from '@/lib/today'
import {
  buildCustomerDuizhang,
  buildVendorDuizhang,
  isMonth,
  monthBounds,
  pickCustomerLines,
  keepCustomerLines,
} from '@/lib/duizhang'
import { getNoReconcile, LINE_MARK, setNoReconcile } from '@/lib/no-reconcile'
import { getPunchHours, restorePunchHours, savePunchHours, setDailyHours } from '@/lib/hr-daily'
import { addToImportUndo, dropImportUndo, getImportUndo, isBatchId, latestImportUndo } from '@/lib/hr-import-undo'
import { isSprayStep, setSpraySteps, type SprayStep } from '@/lib/spray-steps'
import {
  addLoanRepayment,
  applyPayrollLoanDeductions,
  revertPayrollLoanDeductions,
  createLoan,
  decideLoan,
  setLoanNote,
  deleteLoanRepayment,
  deleteLoanSlip,
  getLoan,
  payOutLoan,
  reopenLoan,
  undoPayOutLoan,
  withdrawLoan,
} from '@/lib/loan'
import {
  approvePayRequest,
  createPayRequest,
  createReconPayRequest,
  deletePayRequest,
  fillPayRequest,
  getPayRequest,
  getPayRequests,
  reconBlockIds,
  rejectPayRequest,
  reviewPayRequest,
  setPayStatement,
  submitPayRequest,
} from '@/lib/pay-request'
import { cleanStatement, payItemAmount, payStage, PAY_DEPTS, type PayDept } from '@/lib/pay-request-shared'
import { setVendorStatement } from '@/lib/vendor-statement'
import { addCanteenRow, deleteCanteenRow, isCanteenPatch, updateCanteenRow } from '@/lib/canteen'
import {
  addPayablePayment,
  getPayables,
  vendorSettledFrom,
  createManualPayable,
  deletePayablePayment,
  voidPayable,
} from '@/lib/payable'
import {
  addReceivablePayment,
  createReceivable,
  createManualReceivable,
  deleteReceivablePayment,
  restoreReceivable,
  voidReceivable,
} from '@/lib/receivable'
import { logStageAction } from '@/lib/access-log'
import type { JobType, PlanKey, Stage, Verdict } from '@/lib/data'
import { rowStageCounts } from '@/lib/master'
import { finishStepOf, isCaiwuSheet, isStageOutsourced, isStageUntouched, JOB_TYPES, partRoute, PICK_WORKER_STAGES, STAGES, stageOfStep, stepsOf, VERDICTS } from '@/lib/data'
import { isExpenseCategory } from '@/lib/expenses'
import { isDimRow, type InspectionReportPatch } from '@/lib/inspection-report'
import { removeInspectionPhotoObject } from '@/lib/inspection-photo'
import { deleteContractFile } from '@/lib/contract-file'
import { deleteExpenseVoucher } from '@/lib/voucher-file'
import { accountHrDept, filerDeptOf, hrMembership, monthAndPrev } from '@/lib/hr-dept'
import { markWritten } from '@/lib/shared-read'
import { addPlanRow, deletePlanRow, isPlanStage, updatePlanRow, type PlanPatch } from '@/lib/plan'
import {
  addCommOrderRows,
  addCommTripRow,
  deleteCommOrderImage,
  deleteCommOrderRow,
  deleteCommTripImage,
  deleteCommTripRow,
  isCommOrderImageField,
  isCommOrderTextField,
  isCommTripImageField,
  isCommTripTextField,
  setCommOrderDueDate,
  updateCommOrderRow,
  updateCommTripRow,
  COMM_TRIP_TEXT_FIELDS,
} from '@/lib/comm-order'

// Single JSON dispatcher for mutating writes. Every existing inline-edit
// surface (job/component fields, stage cells, routing chips, outsource block
// edits, returns, shipping prep) used to call a Next.js server action. The
// action's response wire format inlines the current page's RSC payload so
// React can re-render in place — that fat sustained HTTP/2 stream is what the
// GFW kills on mainland → HK links, surfacing as the "this page couldn't
// load" overlay. This route writes the same data via the same `lib/db`
// functions but returns ~30 bytes of JSON, matching the survivability of the
// existing /api/job-status poller. Clients update local state optimistically;
// `force-dynamic` pages re-render with fresh data on the next navigation.
//
// We still call `revalidatePath` here (page-scoped, never `'layout'`) so other
// browsers' router caches pick up the change on next navigation. The CRITICAL
// difference vs server actions: this response itself contains no RSC.

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

type Ok<T = undefined> = T extends undefined
  ? { ok: true }
  : { ok: true; data: T }

type Err = { ok: false; error: string }

function ok<T>(data?: T): Ok<T> {
  return (data === undefined ? { ok: true } : { ok: true, data }) as Ok<T>
}

function err(message: string, status = 400): Response {
  return Response.json({ ok: false, error: message } satisfies Err, { status })
}

// Post-write read-back for the job-level stage actions. The write has already
// committed by the time this runs, so a read failure must NOT fail the
// request — return undefined and the client synthesizes the transition
// optimistically instead.
async function freshStageCounts(
  jobId: string,
  stage: Stage,
): Promise<
  { counts: { inProgress: number; pending: number; done: number } } | undefined
> {
  try {
    const [row] = await getMasterRowsByIds([jobId])
    if (!row) return undefined
    return { counts: rowStageCounts(row, stage) }
  } catch {
    return undefined
  }
}

// In-memory idempotency cache. Clients (lib/mutate.ts) attach a UUID
// requestId to every POST. If the same requestId arrives twice within the
// TTL window — which happens when the response of the first attempt was
// killed mid-flight by the mainland↔HK link and the client retried — we
// serve the cached response instead of re-running the write. Without this,
// non-idempotent kinds (appendComponent, createOutsourceBlock, createReturn)
// would double-apply on retry. Single pm2 worker so a Map is sufficient;
// if we ever scale workers, this becomes Redis or a Postgres table.
type CachedResponse = {
  body: unknown
  status: number
  expiresAt: number
}
const IDEMPOTENCY_TTL_MS = 60_000
const IDEMPOTENCY_MAX_ENTRIES = 2000
const idempotencyCache = new Map<string, CachedResponse>()

function evictExpired(now: number) {
  for (const [k, v] of idempotencyCache) {
    if (v.expiresAt < now) idempotencyCache.delete(k)
  }
  // Map iteration order is insertion order; trim the oldest.
  if (idempotencyCache.size > IDEMPOTENCY_MAX_ENTRIES) {
    const overflow = idempotencyCache.size - IDEMPOTENCY_MAX_ENTRIES
    let i = 0
    for (const k of idempotencyCache.keys()) {
      if (i++ >= overflow) break
      idempotencyCache.delete(k)
    }
  }
}

// Wraps a Response such that we can both (a) return it to the original
// caller and (b) cache its body/status for a future retry. Response bodies
// can only be read once, so we capture body+status BEFORE constructing the
// outgoing Response.
async function cacheAndSend(
  requestId: string | null,
  body: unknown,
  status: number,
): Promise<Response> {
  if (requestId) {
    const now = Date.now()
    idempotencyCache.set(requestId, {
      body,
      status,
      expiresAt: now + IDEMPOTENCY_TTL_MS,
    })
    evictExpired(now)
    // Persist to the cross-worker store so a retry on another cluster worker
    // replays instead of re-applying. Fire-and-forget: awaiting would add a
    // round-trip to the response the client is waiting on, and a lost record
    // only weakens dedupe (never corrupts the write that already committed).
    void recordMutationResponse(requestId, status, body)
  }
  return Response.json(body, { status })
}

// 计划一行能改的那几格 —— 字符串的就是字符串, 人员是 [{name, side?}]。不认
// 识的形状整个退回 (null)。
function planPatchOf(r: Record<string, unknown>): PlanPatch | null {
  const out: PlanPatch = {}
  for (const k of ['date', 'jobNo', 'seq', 'machine', 'due', 'owner', 'eta', 'doneAt', 'note', 'reason'] as const) {
    if (r[k] === undefined) continue
    if (!isString(r[k])) return null
    out[k] = r[k] as string
  }
  if (r.workers !== undefined) {
    if (!Array.isArray(r.workers)) return null
    out.workers = r.workers as PlanPatch['workers']
  }
  return out
}

// 个人报工 (操机、喷漆选的人) —— 连同零件信息一起记, 报工统计页直接列。
// clear = 分工框里清空了, 这一条个人记录跟着去掉。
async function recordPersonOutput(
  jobId: string,
  // 一道工序, 或者喷漆里的一小步 ('底漆' / '面漆') —— 个人报工按它分开记。
  stage: Stage | SprayStep,
  by: string,
  items: { componentId: string; shares: WorkShare[] }[],
  clear = false,
): Promise<void> {
  const job = await getJob(jobId)
  const nowIso = new Date().toISOString()
  for (const it of items) {
    if (it.shares.length === 0 && !clear) continue
    const partId = await resolvePartId(jobId, it.componentId)
    if (!partId) continue
    const c = job?.components.find((x) => x.id === it.componentId)
    const part: PersonPart | undefined =
      job && c
        ? { jobId, jobNo: job.jobNo, customer: job.customer, name: c.name, qty: c.qty }
        : undefined
    await setPersonSplit(partId, stage, it.shares, part, by, nowIso)
  }
  revalidatePath('/report')
}

// 出货那一格动了 (点出货 / 填出货数 / 撤销) —— 出货单跟着对齐, 点过出货的就
// 进对账 (lib/db syncAutoShipments)。对不齐不拦这一下点击, 下回对账页还会补。
async function syncShipments(jobId: string, stage: Stage, actor: string): Promise<void> {
  if (stepsOf(stage)) return syncSteps(jobId, stage, actor)
  if (stage !== '出货') return
  try {
    await syncAutoShipments(jobId, actor)
    revalidatePath('/duizhang')
  } catch (e) {
    console.error('[syncAutoShipments]', jobId, e)
  }
}

// 喷漆 / 操机那一格动了 (完成 / 撤销, 单个零件或整单) —— 两小步跟着对齐:
// 这一道完成了, 两步都算做完 (没点过前一步的补上); 退回去了, 后一步跟着撤
// (前一步留着, 那是真做过的)。见 lib/spray-steps。
async function syncSteps(jobId: string, stage: Stage, actor: string): Promise<void> {
  const pair = stepsOf(stage)
  if (!pair) return
  const [first, last] = pair
  try {
    const job = await getJob(jobId)
    if (!job) return
    const done: { jobId: string; componentId: string; step: SprayStep }[] = []
    const undone: { jobId: string; componentId: string; step: SprayStep }[] = []
    for (const c of job.components) {
      const st = c.stages[stage]
      if (!st) continue
      if (st.status === 'done') {
        done.push({ jobId, componentId: c.id, step: first }, { jobId, componentId: c.id, step: last })
      } else {
        undone.push({ jobId, componentId: c.id, step: last })
      }
    }
    await setSpraySteps(done, { by: actor, at: new Date().toISOString() })
    await setSpraySteps(undone, null)
    // 退回去了 —— 后一步那一份个人报工也撤掉。
    const undoneIds = undone.map((x) => x.componentId)
    if (undoneIds.length > 0)
      await recordPersonOutput(
        jobId,
        last,
        actor,
        undoneIds.map((componentId) => ({ componentId, shares: [] })),
        true,
      )
  } catch (e) {
    console.error('[syncSteps]', jobId, e)
  }
}

function isString(x: unknown): x is string {
  return typeof x === 'string'
}

function isStage(x: unknown): x is Stage {
  // Derive from the canonical STAGES list rather than a parallel literal — the
  // 喷漆丝印 → 喷漆/丝印 split (migration 0040) showed how a hand-copied stage
  // list silently drifts out of sync with lib/data.ts.
  return isString(x) && (STAGES as readonly string[]).includes(x)
}

// stage_plan keys: any 工段 plus the job-level 外协 slot (see PlanKey).
function isPlanKey(x: unknown): x is PlanKey {
  return isStage(x) || x === '外协'
}

function isVerdict(x: unknown): x is Verdict {
  // Same derive-don't-copy rule as isStage.
  return isString(x) && (VERDICTS as readonly string[]).includes(x)
}

function isValidHandoverItems(x: unknown): x is NewHandoverInput['items'] {
  if (!Array.isArray(x)) return false
  return x.every((it) => {
    if (typeof it !== 'object' || it === null) return false
    const o = it as Record<string, unknown>
    for (const f of ['orderNo', 'jobId', 'matter', 'owner', 'note']) {
      if (o[f] !== undefined && o[f] !== null && typeof o[f] !== 'string')
        return false
    }
    return true
  })
}

function isValidHandoverInput(x: unknown): x is NewHandoverInput {
  if (typeof x !== 'object' || x === null) return false
  const o = x as Record<string, unknown>
  if (!isString(o.giver) || o.giver.trim().length === 0) return false
  if (!isString(o.date) || o.date.trim().length === 0) return false
  for (const f of ['department', 'reason', 'receiver']) {
    if (o[f] !== undefined && o[f] !== null && typeof o[f] !== 'string')
      return false
  }
  return isValidHandoverItems(o.items)
}

function isOptNumber(x: unknown): boolean {
  return x === undefined || x === null || typeof x === 'number'
}
function isOptString(x: unknown): boolean {
  return x === undefined || x === null || typeof x === 'string'
}

function isValidProcurementInput(x: unknown): x is NewProcurementInput {
  if (typeof x !== 'object' || x === null) return false
  const o = x as Record<string, unknown>
  if (!isString(o.item) || o.item.trim().length === 0) return false
  if (!isString(o.orderDate) || o.orderDate.trim().length === 0) return false
  if (!isOptNumber(o.qty) || !isOptNumber(o.unitPriceCny)) return false
  if (!isOptString(o.supplier) || !isOptString(o.notes)) return false
  if (!isOptString(o.expectedDate)) return false
  if (!isOptString(o.productId) || !isOptString(o.link)) return false
  if (!isOptString(o.jobId) || !isOptString(o.jobNo)) return false
  if (!isOptString(o.picker) || !isOptString(o.reqDate)) return false
  if (!isOptString(o.requester)) return false
  if (
    o.status !== undefined &&
    o.status !== 'requested' &&
    o.status !== 'approved' &&
    o.status !== 'pending' &&
    o.status !== 'ordered'
  )
    return false
  return true
}

const PROCUREMENT_PATCH_STATUSES = [
  'requested',
  'approved',
  'ordered',
  'arrived',
  'done',
  'rejected',
  // pre-0089 clients still in flight mid-deploy
  'pending',
]

function isValidProcurementPatch(x: unknown): x is ProcurementPatch {
  if (typeof x !== 'object' || x === null) return false
  const o = x as Record<string, unknown>
  if (o.item !== undefined && (!isString(o.item) || o.item.trim().length === 0))
    return false
  if (
    o.orderDate !== undefined &&
    (!isString(o.orderDate) || o.orderDate.trim().length === 0)
  )
    return false
  if (
    !isOptNumber(o.qty) ||
    !isOptNumber(o.unitPriceCny) ||
    !isOptNumber(o.pickQty)
  )
    return false
  for (const f of [
    'productId',
    'supplier',
    'expectedDate',
    'arrivedDate',
    'notes',
    'link',
    'jobId',
    'jobNo',
    'inspectNote',
    'picker',
    'requester',
    'rejectNote',
  ]) {
    if (!isOptString(o[f])) return false
  }
  if (
    o.status !== undefined &&
    !PROCUREMENT_PATCH_STATUSES.includes(o.status as string)
  )
    return false
  if (
    o.inspectResult !== undefined &&
    o.inspectResult !== null &&
    o.inspectResult !== 'ok' &&
    o.inspectResult !== 'defect'
  )
    return false
  return true
}

function isValidProcurementProductInput(
  x: unknown,
): x is NewProcurementProductInput {
  if (typeof x !== 'object' || x === null) return false
  const o = x as Record<string, unknown>
  if (!isString(o.name) || o.name.trim().length === 0) return false
  if (!isOptNumber(o.unitPriceCny)) return false
  for (const f of ['category', 'supplier', 'link', 'notes']) {
    if (!isOptString(o[f])) return false
  }
  return true
}

function isValidProcurementProductPatch(
  x: unknown,
): x is ProcurementProductPatch {
  if (typeof x !== 'object' || x === null) return false
  const o = x as Record<string, unknown>
  if (o.name !== undefined && (!isString(o.name) || o.name.trim().length === 0))
    return false
  if (!isOptNumber(o.unitPriceCny)) return false
  for (const f of ['category', 'supplier', 'link', 'notes']) {
    if (!isOptString(o[f])) return false
  }
  return true
}

function isValidExpenseInput(x: unknown): x is NewExpenseInput {
  if (typeof x !== 'object' || x === null) return false
  const o = x as Record<string, unknown>
  if (!isString(o.expenseDate) || !/^\d{4}-\d{2}-\d{2}$/.test(o.expenseDate))
    return false
  if (!isExpenseCategory(o.category)) return false
  if (typeof o.amountCny !== 'number' || !Number.isFinite(o.amountCny) || o.amountCny < 0)
    return false
  if (!isOptString(o.payee) || !isOptString(o.note)) return false
  return true
}

function isValidExpensePatch(x: unknown): x is ExpensePatch {
  if (typeof x !== 'object' || x === null) return false
  const o = x as Record<string, unknown>
  if (
    o.expenseDate !== undefined &&
    (!isString(o.expenseDate) || !/^\d{4}-\d{2}-\d{2}$/.test(o.expenseDate))
  )
    return false
  if (o.category !== undefined && !isExpenseCategory(o.category)) return false
  if (
    o.amountCny !== undefined &&
    (typeof o.amountCny !== 'number' ||
      !Number.isFinite(o.amountCny) ||
      o.amountCny < 0)
  )
    return false
  if (!isOptString(o.payee) || !isOptString(o.note)) return false
  return true
}

function isValidDailyFocusInput(x: unknown): x is NewDailyFocusInput {
  if (typeof x !== 'object' || x === null) return false
  const o = x as Record<string, unknown>
  if (!isString(o.day) || !/^\d{4}-\d{2}-\d{2}$/.test(o.day)) return false
  if (!isString(o.jobNoText)) return false
  if (!isOptString(o.jobId) || !isOptNumber(o.position)) return false
  for (const f of ['productText', 'dueText', 'feedback']) {
    if (!isOptString(o[f])) return false
  }
  // A row must carry SOMETHING — 单号 may be blank (note-only Excel lines)
  // but a fully empty row is a no-op the client should never send.
  const hasContent =
    o.jobNoText.trim().length > 0 ||
    ['productText', 'dueText', 'feedback'].some(
      (f) => typeof o[f] === 'string' && (o[f] as string).trim().length > 0,
    )
  return hasContent
}

function isValidDailyFocusPatch(x: unknown): x is DailyFocusPatch {
  if (typeof x !== 'object' || x === null) return false
  const o = x as Record<string, unknown>
  if (o.jobNoText !== undefined && !isString(o.jobNoText)) return false
  if (!isOptNumber(o.position)) return false
  for (const f of ['jobId', 'productText', 'dueText', 'feedback']) {
    if (!isOptString(o[f])) return false
  }
  return true
}

// The free-text cell fields a caiwu row carries beyond 工号 / job link. Kept in
// sync with CAIWU_FIELD_COLS in lib/db.ts.
const CAIWU_CELL_FIELDS = [
  'customer',
  'contact',
  'date',
  'orderNo',
  'qty',
  'billable',
  'amount',
  'tax',
  'amountIncl',
  'invoiceNo',
  'log',
] as const

function isValidCaiwuInput(x: unknown): x is NewCaiwuInput {
  if (typeof x !== 'object' || x === null) return false
  const o = x as Record<string, unknown>
  if (!isCaiwuSheet(o.sheet)) return false
  if (o.jobNoText !== undefined && !isString(o.jobNoText)) return false
  if (!isOptString(o.jobId) || !isOptNumber(o.position)) return false
  for (const f of CAIWU_CELL_FIELDS) if (!isOptString(o[f])) return false
  // A row must carry SOMETHING — an empty row is a no-op the client never sends.
  const hasContent =
    (typeof o.jobNoText === 'string' && o.jobNoText.trim().length > 0) ||
    Boolean(o.jobId) ||
    CAIWU_CELL_FIELDS.some(
      (f) => typeof o[f] === 'string' && (o[f] as string).trim().length > 0,
    )
  return hasContent
}

function isValidCaiwuPatch(x: unknown): x is CaiwuPatch {
  if (typeof x !== 'object' || x === null) return false
  const o = x as Record<string, unknown>
  if (o.jobNoText !== undefined && !isString(o.jobNoText)) return false
  if (!isOptNumber(o.position) || !isOptString(o.jobId)) return false
  for (const f of CAIWU_CELL_FIELDS) if (!isOptString(o[f])) return false
  return true
}

type Body = Record<string, unknown> & { kind?: unknown }

export async function POST(request: NextRequest): Promise<Response> {
  const user = await currentUser()
  if (!user) return err('unauthorized', 401)

  let body: Body
  try {
    body = (await request.json()) as Body
  } catch {
    return err('invalid json', 400)
  }
  const kind = body.kind
  if (!isString(kind)) return err('missing kind', 400)

  const requestId =
    typeof body.requestId === 'string' ? (body.requestId as string) : null

  // Idempotency: a client retry after a killed response carries the same
  // requestId; replay the cached reply instead of double-applying the write.
  // In-memory Map is the same-worker fast path; under pm2 cluster a retry can
  // hit a different worker, so we also consult the durable mutation_log store
  // (no-op if migration 0058 isn't applied yet).
  if (requestId) {
    const cached = idempotencyCache.get(requestId)
    if (cached && cached.expiresAt > Date.now()) {
      return Response.json(cached.body, { status: cached.status })
    }
    const durable = await getCachedMutationResponse(requestId)
    if (durable) {
      // Warm the local Map so subsequent same-worker retries skip the DB.
      idempotencyCache.set(requestId, {
        body: durable.body,
        status: durable.status,
        expiresAt: Date.now() + IDEMPOTENCY_TTL_MS,
      })
      return Response.json(durable.body, { status: durable.status })
    }
  }

  let response: Response
  try {
    response = await dispatch(kind, body)
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e)
    console.error('[mutate]', kind, message)
    return cacheAndSend(
      requestId,
      { ok: false, error: message } satisfies Err,
      500,
    )
  } finally {
    // 写完了 —— 看板顶上那几个共用的数下次重算 (lib/shared-read)。
    markWritten()
  }

  // dispatch() returns its result via Response.json(). Read it back so we
  // can cache body+status alongside the requestId, then reconstruct a fresh
  // Response. Cheap round-trip; the bodies are ~30 bytes.
  const status = response.status
  let parsedBody: unknown
  try {
    parsedBody = await response.json()
  } catch {
    // Shouldn't happen for any current dispatch case, but if it does we
    // fall through with no caching — the client will see the raw status.
    return Response.json({ ok: false, error: `HTTP ${status}` }, { status })
  }
  // Telemetry: where do 报工 taps physically happen — board cell, station
  // queue, or inside the job page? And how often does the clerk generate
  // the 微信 paste? Referer carries the answer. Successful calls only;
  // runs in after(), can never touch the response.
  if (status === 200 && LOGGED_KINDS.has(kind)) {
    logStageAction({
      userName: user.name,
      role: user.role,
      defaultStage: user.defaultStage,
      kind,
      stage: typeof body.stage === 'string' ? body.stage : undefined,
      referer: request.headers.get('referer'),
    })
  }
  return cacheAndSend(requestId, parsedBody, status)
}

// The 报工 tap family (the clicks whose LOCATION the owner asked about)
// plus the 微信-copy stamp (every copy re-fires it, so counting rows counts
// paste generations). Text edits, plan dates, outsource lifecycle etc. are
// deliberately not logged: they'd swamp the signal.
const LOGGED_KINDS = new Set([
  'startStage',
  'finishStage',
  'undoStage',
  'setStageDoneQty',
  'startJobStage',
  'finishJobStage',
  'undoJobStage',
  'fixReportFinish',
  'setBlockWechatSent',
])

// 报工人 — 这一下工是谁报的。
//
// 车间半数账号是共用的 (塑料操机001、打磨喷漆、批量组001…): 两个人分开报同
// 一张单的不同零件, 报出来是同一个名字, 报工统计自然分不开。账号管的是"能不
// 能报这道工序" (requireOwnStage 照旧查账号), 管不了"是谁在报" —— 所以名字
// 单独跟着请求走 (app/_reporter, 存在那台机器上)。
//
// 只有报工那几个动作用它: ▶ / ✓ / 完成数量 / 判定。别的一律记账号名。没设、
// 或者设成空的, 就退回账号名, 跟以前一模一样。
function reportActor(u: AuthUser, body: Record<string, unknown>): string {
  const raw = body.actorName
  if (typeof raw !== 'string') return u.name
  const name = raw.trim().slice(0, 24)
  return name || u.name
}

// Page-scoped revalidate helpers — never use `'layout'`. Each helper
// invalidates only the surface that genuinely changed so the next nav from
// any other browser reads fresh data, without inflating the response of
// THIS request (which is plain JSON anyway).
function revalidateJob(jobId: string) {
  revalidatePath('/')
  revalidatePath(`/jobs/${jobId}`)
  revalidatePath(`/import/${jobId}`)
}

function revalidateStage(jobId: string, stage: Stage) {
  revalidatePath('/')
  revalidatePath(`/jobs/${jobId}`)
  revalidatePath(`/station/${encodeURIComponent(stage)}`)
  revalidatePath(`/station/${encodeURIComponent(stage)}/${jobId}`)
}

function revalidateExternal(jobId?: string) {
  revalidatePath('/')
  revalidatePath('/station/outsource')
  if (jobId) revalidatePath(`/jobs/${jobId}`)
}

// 外协单开了 (或者加进了零件) —— 这几个零件的「转外协」就算处理掉了。同一张
// 单上还有别的零件等着外发, 待外协再点亮 (开外协单那一步会把它清掉)。
// 外协单里有机加工 (操机 / 车铣) —— 这几个零件车间里还没开工的 编程 / 操机 /
// 车铣 一并关掉, 跟「转外协」一个规矩 (于海伟 2026-11-11: 点过外协的单, 编程、
// 操机自动关掉, 别再挂在车间队列里)。只做表面处理的外协单 (氧化、喷砂…) 不动
// 机加工。已经开工、做了一半的不关 —— 报工记录不能跟着删; 外协单自己盖着的那
// 几道也不动。关不掉不拦外协单。
const IN_HOUSE_MACHINING: Stage[] = ['编程', '操机', '车铣']
async function closeInHouseMachining(
  jobId: string,
  componentIds: string[],
  blockStages: readonly Stage[],
): Promise<void> {
  if (!blockStages.some((s) => s === '操机' || s === '车铣')) return
  try {
    const job = await getJob(jobId)
    if (!job) return
    for (const id of componentIds) {
      const c = job.components.find((x) => x.id === id)
      if (!c) continue
      const route = partRoute(c)
      const off = IN_HOUSE_MACHINING.filter(
        (s) => route.includes(s) && isStageUntouched(c, s) && !isStageOutsourced(c, s),
      )
      if (off.length === 0) continue
      await setPartRoute(jobId, id, route.filter((s) => !off.includes(s)), { force: false })
    }
  } catch {
    // 关工序是顺手的事, 外协单已经开好了。
  }
}

async function settleTransfers(componentIds: string[]): Promise<void> {
  try {
    const left = await clearTransfers(componentIds)
    for (const [jobId, n] of left) if (n > 0) await updateJob(jobId, { needsOutsource: true })
  } catch {
    // 记录读写不上不拦外协单 —— 最多待外协多挂一会儿。
  }
}

// Auth gates mirror the server-action versions in app/actions.ts exactly.
// Per-person stage scope (lib/auth STAGE_SCOPE_BY_USER_ID) — replaces the
// old default_stage rule, which exempted every commerce account and the
// ~15 floor accounts seed-parked at 工程. The 无权 prefix in the message is
// load-bearing: the client (app/_stage_scope.tsx) keys the denial dialog
// off it when a stale client slips a request through.
async function requireOwnStage(stage: Stage): Promise<AuthUser> {
  const u = await requireUser()
  if (!canClickStage(u, stage)) {
    throw new Error(`无权操作 ${stage} 工段`)
  }
  return u
}

async function dispatch(
  kind: string,
  body: Body,
): Promise<Response> {
  switch (kind) {
    // === Job-level edits ===
    case 'updateJob': {
      const jobId = body.jobId
      const patch = body.patch
      if (!isString(jobId) || typeof patch !== 'object' || patch === null)
        return err('bad updateJob args')
      const u = await requirePartRouteEditor()
      // 已上传工单的工号 — 名单制 (老板 + 于海伟)。别的字段照旧。
      await updateJob(jobId, patch as JobPatch, {
        allowJobNoRename: canRenameUploadedJob(u),
      })
      revalidateJob(jobId)
      return Response.json(ok())
    }

    // 计划交期 (排产) — set/clear ONE 工段's planned finish date. Single-stage on
    // purpose: the server merges it into the holistic map atomically, so the
    // client never ships (and can never clobber) the whole map.
    case 'setStagePlan': {
      const jobId = body.jobId
      const stage = body.stage
      const value = body.value
      if (!isString(jobId) || !isPlanKey(stage))
        return err('bad setStagePlan args')
      if (value !== null && value !== undefined && !isString(value))
        return err('bad stage plan value')
      // Only accept YYYY-MM-DD or YYYY-MM-DDTHH:mm so a stray/garbage string
      // can never land in the plan map. Empty/null clears (handled below).
      if (
        isString(value) &&
        value !== '' &&
        !/^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2})?$/.test(value)
      )
        return err('bad stage plan date')
      await requirePartRouteEditor()
      await setJobStagePlan(jobId, stage, isString(value) ? value : null)
      revalidateJob(jobId)
      return Response.json(ok())
    }

    case 'updateJobNotes': {
      const jobId = body.jobId
      const notes = body.notes
      if (!isString(jobId)) return err('bad updateJobNotes args')
      if (notes !== null && !isString(notes)) return err('bad notes')
      await requireUser()
      await updateJob(jobId, { notes: notes as string | null })
      revalidateJob(jobId)
      return Response.json(ok())
    }

    // 外协预警 (待外协) — 工程 raises the heads-up that this job needs
    // outsourcing, before any vendor block exists. needs=true stamps the flag
    // + note + who/when; needs=false clears it. 商务 reads it as a pending
    // action on the master grid; createOutsourceBlockAt clears it on its own
    // once the block is made. Auth: the outsource managers (商务 + 工程 head).
    case 'setJobOutsourceFlag': {
      const jobId = body.jobId
      const needs = body.needs
      const note = body.note
      if (!isString(jobId) || typeof needs !== 'boolean')
        return err('bad setJobOutsourceFlag args')
      if (note !== undefined && note !== null && !isString(note))
        return err('bad note')
      const u = await requireOutsourceManager()
      const patch: JobPatch = needs
        ? {
            needsOutsource: true,
            // null (note explicitly emptied) clears it; undefined (note not
            // sent) leaves the existing note untouched.
            outsourceNote:
              note === undefined ? undefined : (note as string | null),
            outsourceFlaggedBy: u.name,
            outsourceFlaggedAt: new Date().toISOString(),
          }
        : {
            needsOutsource: false,
            outsourceNote: null,
            outsourceFlaggedBy: null,
            outsourceFlaggedAt: null,
          }
      await updateJob(jobId, patch)
      revalidateJob(jobId)
      revalidatePath('/station/outsource')
      return Response.json(ok())
    }

    // 零件图纸变更 — per-part drawing revisions (一次/二次/三次). The customer
    // revised drawings on a part mid-production; anyone cutting to the old
    // sheet is making scrap. Same auth as 外协 / 退货 (商务 + 工程 head). Raising
    // adds revision N+1 and lights the derived job headline; clearing a part
    // drops it when no other part is still open. There is no whole-job alarm.
    case 'raisePartDrawingChange': {
      const jobId = body.jobId
      const partId = body.partId
      const note = body.note
      const imageUrl = body.imageUrl
      if (!isString(jobId) || !isString(partId))
        return err('bad raisePartDrawingChange args')
      if (note !== undefined && note !== null && !isString(note))
        return err('bad note')
      if (imageUrl !== undefined && imageUrl !== null && !isString(imageUrl))
        return err('bad imageUrl')
      const u = await requireOutsourceManager()
      const revision = await raisePartDrawingChange({
        componentId: partId,
        jobId,
        note: typeof note === 'string' ? note : undefined,
        imageUrl: typeof imageUrl === 'string' ? imageUrl : undefined,
        raisedBy: u.name,
      })
      revalidateJob(jobId)
      return Response.json(ok({ revision }))
    }

    case 'clearPartDrawingChange': {
      const jobId = body.jobId
      const partId = body.partId
      if (!isString(jobId) || !isString(partId))
        return err('bad clearPartDrawingChange args')
      const u = await requireOutsourceManager()
      await clearPartDrawingChange({ componentId: partId, jobId, clearedBy: u.name })
      revalidateJob(jobId)
      return Response.json(ok())
    }

    // === Component-level edits ===
    case 'updateComponent': {
      const jobId = body.jobId
      const componentId = body.componentId
      const patch = body.patch
      if (
        !isString(jobId) ||
        !isString(componentId) ||
        typeof patch !== 'object' ||
        patch === null
      )
        return err('bad updateComponent args')
      await requirePartRouteEditor()
      await updateComponent(jobId, componentId, patch as ComponentPatch)
      revalidateJob(jobId)
      return Response.json(ok())
    }

    case 'setComponentImage': {
      const jobId = body.jobId
      const componentId = body.componentId
      const imageUrl = body.imageUrl
      if (!isString(jobId) || !isString(componentId))
        return err('bad setComponentImage args')
      if (imageUrl !== null && !isString(imageUrl))
        return err('bad imageUrl')
      await requirePartRouteEditor()
      await setComponentImage(jobId, componentId, imageUrl as string | null)
      revalidateJob(jobId)
      return Response.json(ok())
    }

    case 'appendComponent': {
      const jobId = body.jobId
      if (!isString(jobId)) return err('bad appendComponent args')
      // 加行 is narrower than editing a field — see canCreatePartRow.
      const creator = await requireUser()
      if (!canCreatePartRow(creator))
        return err('无权添加零件 (仅商务/工程可操作)', 403)
      const id = await appendComponent(jobId)
      revalidateJob(jobId)
      return Response.json(ok({ id }))
    }

    // 零件 row inserted from the + on a row's separator line. Same write as
    // appendComponent, placed after `afterComponentId` instead of at the end.
    case 'insertComponentAfter': {
      const jobId = body.jobId
      const afterComponentId = body.afterComponentId
      if (!isString(jobId) || !isString(afterComponentId))
        return err('bad insertComponentAfter args')
      const inserter = await requireUser()
      if (!canCreatePartRow(inserter))
        return err('无权添加零件 (仅商务/工程可操作)', 403)
      // seqLabel comes back so the client can paint the new row's # (a
      // sub-number of the row above, 1.1) without an RSC refresh.
      const created = await insertComponentAfter(jobId, afterComponentId)
      revalidateJob(jobId)
      return Response.json(ok({ id: created?.id, seqLabel: created?.seqLabel }))
    }

    case 'deleteComponent': {
      const jobId = body.jobId
      const componentId = body.componentId
      if (!isString(jobId) || !isString(componentId))
        return err('bad deleteComponent args')
      // Named people only — see canDeletePartRow. The client shows a 权限
      // popover instead of firing this, so a 403 here means a stale tab or a
      // hand-rolled request.
      const deleter = await requireUser()
      if (!canDeletePartRow(deleter)) return err('无权删除零件', 403)
      await deleteComponent(jobId, componentId)
      revalidateJob(jobId)
      return Response.json(ok())
    }

    case 'setPartRoute': {
      const jobId = body.jobId
      const componentId = body.componentId
      const stages = body.stages
      const force = body.force === true
      if (
        !isString(jobId) ||
        !isString(componentId) ||
        !Array.isArray(stages) ||
        !stages.every(isStage)
      )
        return err('bad setPartRoute args')
      await requirePartRouteEditor()
      const result = await setPartRoute(jobId, componentId, stages as Stage[], {
        force,
      })
      if (result.ok) revalidateJob(jobId)
      return Response.json(ok(result))
    }

    // === Stage cell actions (per-component) ===
    case 'startStage': {
      const jobId = body.jobId
      const componentId = body.componentId
      const stage = body.stage
      if (!isString(jobId) || !isString(componentId) || !isStage(stage))
        return err('bad startStage args')
      const u = await requireOwnStage(stage)
      await startStage(jobId, componentId, stage, reportActor(u, body))
      revalidateStage(jobId, stage)
      return Response.json(ok())
    }

    case 'finishStage': {
      const jobId = body.jobId
      const componentId = body.componentId
      const stage = body.stage
      if (!isString(jobId) || !isString(componentId) || !isStage(stage))
        return err('bad finishStage args')
      const u = await requireOwnStage(stage)
      await finishStage(jobId, componentId, stage, reportActor(u, body))
      await syncShipments(jobId, stage, reportActor(u, body))
      // 操机、车铣、喷漆报工时当场选的人 (app/_who_did) —— 另记一份个人报工,
      // 账号那边的统计照旧记在按的账号上。
      const people = normalizeShares(body.people)
      if (people.length > 0) {
        // 喷漆点完成就是面漆做完 —— 个人报工记在后一
        // 步上 (前一步另记, 见 setSprayStep), 两步常是不同人做的, 统计要分开。
        await recordPersonOutput(jobId, finishStepOf(stage), u.name, [
          { componentId, shares: people },
        ])
      }
      revalidateStage(jobId, stage)
      return Response.json(ok())
    }

    // 撤销「已完成」— 名单制 (canUndoFinishedStage)。完成时间和经手人是工资、
    // 交期、产能都在读的数, 一个人默默退掉三天前的完成没人会发现。
    //
    // 检验 / 质量 不在此列: 那两道的 ✓ 是判定 (OK), 撤判定属于质量流程, 检验
    // 员判错了必须当场能改。
    case 'undoStage': {
      const jobId = body.jobId
      const componentId = body.componentId
      const stage = body.stage
      if (!isString(jobId) || !isString(componentId) || !isStage(stage))
        return err('bad undoStage args')
      const u = await requireOwnStage(stage)
      const isVerdictStage = stage === '检验' || stage === '质量'
      if (!isVerdictStage && !canUndoFinishedStage(u)) {
        // 自己报错了自己撤 —— 报工按错一格是当天最常见的事, 让人去找于海伟才
        // 是真的会让错误留在账上 (没人为一格去麻烦老板, 于是就这么错着)。
        //
        // 只限自己那一格: 完成时间和经手人是工资、交期、产能都在读的数, 别人
        // 报的那一格要动, 还是得找于海伟。共用账号上认的是报工人姓名 (车间半
        // 数账号是共用的, 账号名认不出人)。
        const doneBy = await getStageDoneBy(jobId, componentId, stage)
        const me = reportActor(u, body)
        if (!doneBy) {
          return err('这一道没有经手人记录，撤销要找 于海伟', 403)
        }
        if (doneBy !== me) {
          return err(`这一道是 ${doneBy} 报的，只能撤自己报的`, 403)
        }
      }
      await undoStage(jobId, componentId, stage)
      await syncShipments(jobId, stage, u.name)
      // 完成撤掉了, 按 ✓ 时选的人那一份也撤掉 —— 以前不撤, 个人报工比账号多出
      // 一截 (于海伟 2026-12-05)。喷漆的两小步由 syncSteps 管。
      if (PICK_WORKER_STAGES.includes(stage) && !stepsOf(stage)) {
        await recordPersonOutput(jobId, stage, u.name, [{ componentId, shares: [] }], true)
      }
      revalidateStage(jobId, stage)
      return Response.json(ok())
    }

    // ▶ 点错了 — 从「进行中」退回「未开始」。谁能点这道就能撤这道: 点错是当
    // 场发现的, 而这道本来就还没做完, 撤掉什么记录都不损失。
    case 'undoStageStart': {
      const jobId = body.jobId
      const componentId = body.componentId
      const stage = body.stage
      if (!isString(jobId) || !isString(componentId) || !isStage(stage))
        return err('bad undoStageStart args')
      await requireOwnStage(stage)
      const r = await undoStageStart(jobId, componentId, stage)
      if (r === 'has_qty') return err('已经报了数量，先把数量清零再撤')
      revalidateStage(jobId, stage)
      return Response.json(ok())
    }

    case 'setStageDoneQty': {
      const jobId = body.jobId
      const componentId = body.componentId
      const stage = body.stage
      const qty = body.qty
      if (
        !isString(jobId) ||
        !isString(componentId) ||
        !isStage(stage) ||
        typeof qty !== 'number'
      )
        return err('bad setStageDoneQty args')
      const u = await requireOwnStage(stage)
      const who = reportActor(u, body)
      const moved = await setStageDoneQty(jobId, componentId, stage, qty, who)
      await syncShipments(jobId, stage, u.name)
      // 报了几件就记在谁头上 —— 工序没做完的时候没有完成事件, 这几件在报工
      // 统计里本来看不见; 两个班做同一个产品, 前一个班就这么消失了。
      // 见 lib/work-split 的 addWorkShare。
      if (moved) {
        await addWorkShare(
          moved.partId,
          stage,
          who,
          moved.delta,
          new Date().toISOString(),
        )
      }
      revalidateStage(jobId, stage)
      return Response.json(ok())
    }

    // 检验 verdict — the inspector's four buttons (重做/返修/外修/OK). OK
    // finishes the stage like a normal ✓; the rest hold the part at 检验
    // with a red tag. Clicking a verdict IS the inspection — no prior ▶.
    // 判定这一道可以是 检验 (过程检) 或 质量 (出货前的成品检) — 同一套判定和
    // 不良原因, 差别只在挂在哪一道上。报工范围也按那一道查, 质量站的人不会因
    // 此拿到检验站的权限。
    case 'setInspectionVerdict': {
      const jobId = body.jobId
      const componentId = body.componentId
      const verdict = body.verdict
      const stage = body.stage === '质量' ? '质量' : '检验'
      if (!isString(jobId) || !isString(componentId) || !isVerdict(verdict))
        return err('bad setInspectionVerdict args')
      const u = await requireOwnStage(stage)
      await setInspectionVerdict(
        jobId,
        componentId,
        verdict,
        reportActor(u, body),
        stage,
      )
      // 不是重做了 —— 原来判重做时自动记的那条报废跟着撤掉。
      if (verdict !== '重做') {
        await removeInspectionScrap({ jobId, componentId, stage })
        revalidatePath('/quality')
      }
      revalidateStage(jobId, stage)
      return Response.json(ok())
    }

    // 自制件判「重做」(于海伟 2026-11-03) —— 确认时报废登记里自动记一条: 工单
    // 号、零件名 + 不良原因、整行件数、自制加工、责任人。同一个零件同一道只一
    // 条, 再判就更新。scrap: false (改成外协) 撤掉那一条。门跟判定同一道。
    case 'setInspectionScrap': {
      const jobId = body.jobId
      const componentId = body.componentId
      if (!isString(jobId) || !isString(componentId) || typeof body.scrap !== 'boolean')
        return err('bad setInspectionScrap args')
      for (const k of ['reason', 'owner'] as const) {
        const v = body[k]
        if (v !== undefined && v !== null && !isString(v)) return err('bad setInspectionScrap args')
      }
      const sStage = body.stage === '质量' ? '质量' : '检验'
      const u = await requireOwnStage(sStage)
      const link = { jobId, componentId, stage: sStage }
      if (!body.scrap) {
        await removeInspectionScrap(link)
      } else {
        const job = await getJob(jobId)
        const part = job?.components.find((c) => c.id === componentId)
        if (!job || !part) return err('找不到这个零件', 404)
        await upsertInspectionScrap(
          link,
          {
            date: today(),
            jobNo: job.jobNo,
            item: part.name,
            qty: part.qty,
            reason: isString(body.reason) ? body.reason : undefined,
            owner: isString(body.owner) ? body.owner : undefined,
          },
          u.name,
          new Date().toISOString(),
        )
      }
      revalidatePath('/quality')
      return Response.json(ok())
    }

    // 不良原因 / 责任人 on the 检验 verdict — commits on blur from the
    // inspection modal, independent of the verdict click.
    // 检验判不良时选的「自制 / 外协」(老板 2026-10-04)。
    //
    // 外协 —— 这件是外协做坏的, 是供应商的事: 在来料异常里落一笔 (同一个零件
    // 同一道只一笔, 再判就更新), 带上外协单号、供应商、品名、数量、不良原因;
    // 责任人有就带上, 没有就空着后补。供应商没填, 按这个零件最近一张外协单的那
    // 一家。
    // 自制 —— 撤掉检验转过来的那一笔 (判错了来源)。
    //
    // 门跟判定同一道 (requireOwnStage): 能判这一道的人才能定这一道是谁的责任。
    case 'setInspectionSource': {
      const jobId = body.jobId
      const componentId = body.componentId
      const source = body.source
      if (!isString(jobId) || !isString(componentId) || (source !== 'self' && source !== 'outsource'))
        return err('bad setInspectionSource args')
      for (const k of ['supplier', 'reason', 'owner', 'verdict'] as const) {
        const v = body[k]
        if (v !== undefined && v !== null && !isString(v)) return err('bad setInspectionSource args')
      }
      const sStage = body.stage === '质量' ? '质量' : '检验'
      const u = await requireOwnStage(sStage)
      const link = { jobId, componentId, stage: sStage }
      if (source === 'self') {
        await removeInspectionIncoming(link)
      } else {
        const job = await getJob(jobId)
        const part = job?.components.find((c) => c.id === componentId)
        if (!job || !part) return err('找不到这个零件', 404)
        // 最近送出去的那一张外协单 —— 供应商和单号从它上面来。
        const block = [...(part.outsourceBlocks ?? [])].sort((a, b) =>
          (b.sentDate ?? '').localeCompare(a.sentDate ?? ''),
        )[0]
        let supplier = isString(body.supplier) ? body.supplier.trim() : ''
        if (!supplier && block) {
          const vendors = await getVendors()
          supplier = vendors.find((v) => v.id === block.vendorId)?.name ?? ''
        }
        await upsertInspectionIncoming(
          link,
          {
            date: today(),
            docNo: block?.docNo || job.jobNo,
            supplier,
            item: part.name,
            qty: part.qty,
            reason: isString(body.reason) ? body.reason : undefined,
            handling: isString(body.verdict) ? `${sStage}判${body.verdict}` : '',
            owner: isString(body.owner) ? body.owner : undefined,
          },
          u.name,
          new Date().toISOString(),
        )
      }
      revalidateStage(jobId, sStage)
      revalidatePath('/quality')
      return Response.json(ok())
    }

    case 'setInspectionVerdictDetail': {
      const jobId = body.jobId
      const componentId = body.componentId
      const reason = body.reason
      const owner = body.owner
      const note = body.note
      if (!isString(jobId) || !isString(componentId)) {
        return err('bad setInspectionVerdictDetail args')
      }
      if (reason !== undefined && reason !== null && !isString(reason))
        return err('bad reason')
      if (owner !== undefined && owner !== null && !isString(owner))
        return err('bad owner')
      if (note !== undefined && note !== null && !isString(note))
        return err('bad note')
      const dStage = body.stage === '质量' ? '质量' : '检验'
      await requireOwnStage(dStage)
      await setInspectionVerdictDetail(
        jobId,
        componentId,
        {
          reason: reason as string | null | undefined,
          owner: owner as string | null | undefined,
          note: note as string | null | undefined,
        },
        dStage,
      )
      revalidateStage(jobId, dStage)
      return Response.json(ok())
    }

    // 质量异常表上改责任人 (于海伟 2026-11-02) —— 判定时记下的那个责任人, 回头
    // 在质量页上补 / 改。能改责任的那一档 (canEditQualityOwner: 工程、于海伟、
    // 质量两位、程江华 / 戴棵 / 潘健 / 范小唱), 或者本来就报这一道的人。只动责
    // 任人, 判定和原因不碰。
    case 'setDefectOwner': {
      const jobId = body.jobId
      const componentId = body.componentId
      const owner = body.owner
      if (!isString(jobId) || !isString(componentId) || !isString(owner))
        return err('bad setDefectOwner args')
      const dStage = body.stage === '质量' ? '质量' : '检验'
      const u = await requireUser()
      if (!canEditQualityOwner(u) && !canClickStage(u, dStage))
        return err('改责任人要找工程、于海伟或质量', 403)
      await setInspectionVerdictDetail(jobId, componentId, { owner }, dStage)
      revalidateStage(jobId, dStage)
      revalidatePath('/quality')
      return Response.json(ok())
    }

    // 检验照片 removal. Upload goes through /api/upload-inspection-photo
    // (multipart); deletion is a normal JSON mutation. Row first (source of
    // truth), then best-effort storage object removal.
    case 'deletePartPhoto': {
      const jobId = body.jobId
      const photoId = body.photoId
      if (!isString(jobId) || !isString(photoId))
        return err('bad deletePartPhoto args')
      await requireOwnStage('检验')
      const url = await deletePartPhoto(jobId, photoId)
      if (url) await removeInspectionPhotoObject(url)
      revalidatePath(`/jobs/${jobId}`)
      return Response.json(ok())
    }

    // 合同 removal. Upload goes through /api/upload-contract (multipart);
    // deletion is a normal JSON mutation. Commerce-only (the 财务 surface).
    case 'deleteContract': {
      const jobId = body.jobId
      const contractId = body.contractId
      if (!isString(jobId) || !isString(contractId))
        return err('bad deleteContract args')
      await requireCommerce()
      await deleteContractFile(jobId, contractId)
      revalidatePath(`/jobs/${jobId}`)
      return Response.json(ok())
    }

    // 凭证 removal. Upload goes through /api/upload-voucher (multipart);
    // deletion is a normal JSON mutation. Gated to the 支出 surface (boss +
    // finance users), same as the expense ledger.
    case 'deleteVoucher': {
      const expenseId = body.expenseId
      const voucherId = body.voucherId
      if (!isString(expenseId) || !isString(voucherId))
        return err('bad deleteVoucher args')
      const u = await requireUser()
      if (!canSeeExpenses(u)) return err('forbidden', 403)
      await deleteExpenseVoucher(expenseId, voucherId)
      revalidatePath('/finance')
      return Response.json(ok())
    }

    // === Job-level stage actions (entire job at once) ===
    // Each returns the job's fresh {inProgress, pending, done} for the acted
    // stage. The master board fetches its rows ONCE per navigation (see
    // _master_loaders.tsx) — without this echo the cell's finish-vs-start
    // decision keeps reading the mount-time counts, so ▶ then ⏸ in the same
    // session re-issued startJobStage forever instead of finishing.
    case 'startJobStage': {
      const jobId = body.jobId
      const stage = body.stage
      if (!isString(jobId) || !isStage(stage))
        return err('bad startJobStage args')
      const u = await requireOwnStage(stage)
      await startJobStage(jobId, stage, reportActor(u, body))
      revalidateStage(jobId, stage)
      return Response.json(ok(await freshStageCounts(jobId, stage)))
    }

    case 'finishJobStage': {
      const jobId = body.jobId
      const stage = body.stage
      if (!isString(jobId) || !isStage(stage))
        return err('bad finishJobStage args')
      const u = await requireOwnStage(stage)
      // 整单报工时当场选的人 —— 这一下完成的那几件 (先记下哪些零件正在做),
      // 每件平分给这几个人, 记在个人报工里。
      const workers = Array.isArray(body.workers)
        ? [...new Set((body.workers as unknown[]).filter(isString).map((n) => n.trim()).filter(Boolean))]
        : []
      let finishing: { componentId: string; shares: WorkShare[] }[] = []
      if (workers.length > 0) {
        const before = await getJob(jobId)
        finishing = (before?.components ?? [])
          .filter((c) => c.stages[stage]?.status === 'in_progress')
          .map((c) => {
            const each = Math.round((c.qty / workers.length) * 100) / 100
            return { componentId: c.id, shares: workers.map((name) => ({ name, qty: each })) }
          })
      }
      await finishJobStage(jobId, stage, reportActor(u, body))
      await syncShipments(jobId, stage, u.name)
      if (finishing.length > 0)
        await recordPersonOutput(jobId, finishStepOf(stage), u.name, finishing)
      revalidateStage(jobId, stage)
      return Response.json(ok(await freshStageCounts(jobId, stage)))
    }

    case 'undoJobStage': {
      const jobId = body.jobId
      const stage = body.stage
      if (!isString(jobId) || !isStage(stage))
        return err('bad undoJobStage args')
      const u = await requireOwnStage(stage)
      // 整单撤销 —— 撤掉的是做完的那几件, 它们按 ✓ 时选的人那一份也撤掉 (同上)。
      const undone =
        PICK_WORKER_STAGES.includes(stage) && !stepsOf(stage)
          ? ((await getJob(jobId))?.components ?? [])
              .filter((c) => c.stages[stage]?.status === 'done')
              .map((c) => ({ componentId: c.id, shares: [] as WorkShare[] }))
          : []
      await undoJobStage(jobId, stage)
      await syncShipments(jobId, stage, u.name)
      if (undone.length > 0) await recordPersonOutput(jobId, stage, u.name, undone, true)
      revalidateStage(jobId, stage)
      return Response.json(ok(await freshStageCounts(jobId, stage)))
    }

    case 'assignToStage': {
      const jobId = body.jobId
      const componentId = body.componentId
      const fromStage = body.fromStage
      const toStage = body.toStage
      if (
        !isString(jobId) ||
        !isString(componentId) ||
        !isStage(fromStage) ||
        !isStage(toStage)
      )
        return err('bad assignToStage args')
      const u = await requireOwnStage(fromStage)
      await assignToStage(jobId, componentId, fromStage, toStage, u.name)
      revalidatePath('/')
      revalidatePath(`/jobs/${jobId}`)
      revalidatePath(`/station/${encodeURIComponent(fromStage)}`)
      revalidatePath(`/station/${encodeURIComponent(toStage)}`)
      return Response.json(ok())
    }

    case 'assignJobToStage': {
      const jobId = body.jobId
      const fromStage = body.fromStage
      const toStage = body.toStage
      if (!isString(jobId) || !isStage(fromStage) || !isStage(toStage))
        return err('bad assignJobToStage args')
      const u = await requireOwnStage(fromStage)
      await assignJobToStage(jobId, fromStage, toStage, u.name)
      revalidatePath('/')
      revalidatePath(`/jobs/${jobId}`)
      revalidatePath(`/station/${encodeURIComponent(fromStage)}`)
      revalidatePath(`/station/${encodeURIComponent(fromStage)}/${jobId}`)
      revalidatePath(`/station/${encodeURIComponent(toStage)}`)
      return Response.json(ok())
    }

    // === Pin / unpin (boss's daily 排产 surface) ===
    case 'pinJob': {
      // Row-level master-grid pin (商务/工程's OWN priority sort). Distinct
      // from pinJobStage (per-station floor pin) — different surface,
      // different intent, shared auth.
      const jobId = body.jobId
      const pinned = body.pinned
      if (!isString(jobId) || typeof pinned !== 'boolean')
        return err('bad pinJob args')
      const u = await requireUser()
      if (!canManageOutsource(u)) {
        return err('无权置顶 (仅商务/工程可操作)', 403)
      }
      await setJobPin(jobId, pinned, u.name)
      revalidatePath('/')
      return Response.json(ok())
    }

    // Sets the global classification (短期/中期/长期/加急) on a job. 'rush'
    // is the global pin replacement — it floats the row to the top in every
    // view. Auth mirrors the old pinJob: 商务 + 工程 head only.
    case 'setJobType': {
      const jobId = body.jobId
      const jobType = body.jobType
      if (!isString(jobId)) return err('bad setJobType args')
      if (
        jobType !== null &&
        (!isString(jobType) || !JOB_TYPES.includes(jobType as JobType))
      ) {
        return err('bad setJobType args')
      }
      const u = await requireUser()
      if (!canManageOutsource(u)) {
        return err('无权设置工单类别 (仅商务/工程可操作)', 403)
      }
      await setJobType(jobId, jobType as JobType | null, u.name)
      // Every list-rendering surface re-sorts off jobType — master grid
      // plus every station workbench. Page-scoped only, per the file's
      // "never use 'layout'" rule.
      revalidatePath('/')
      revalidatePath(`/jobs/${jobId}`)
      for (const s of STAGES) {
        revalidatePath(`/station/${encodeURIComponent(s)}`)
      }
      return Response.json(ok())
    }

    // Independent 产品 tag. Same auth as setJobType (商务 + 工程 head).
    case 'setJobIsProduct': {
      const jobId = body.jobId
      const isProduct = body.isProduct
      if (!isString(jobId) || typeof isProduct !== 'boolean')
        return err('bad setJobIsProduct args')
      const u = await requireUser()
      if (!canManageOutsource(u)) {
        return err('无权设置工单类别 (仅商务/工程可操作)', 403)
      }
      await setJobIsProduct(jobId, isProduct)
      revalidatePath('/')
      revalidatePath(`/jobs/${jobId}`)
      for (const s of STAGES) {
        revalidatePath(`/station/${encodeURIComponent(s)}`)
      }
      return Response.json(ok())
    }

    // 暂停 (on-hold) toggle. Independent of setJobType — a job can be 加急 AND
    // 暂停. Unlike setJobType this is OPEN TO ANYONE LOGGED IN: any station can
    // flag a blocker, not just 商务/工程. Reason is optional free text.
    case 'setJobPaused': {
      const jobId = body.jobId
      const paused = body.paused
      const reason = body.reason
      if (!isString(jobId) || typeof paused !== 'boolean')
        return err('bad setJobPaused args')
      if (reason != null && !isString(reason))
        return err('bad setJobPaused args')
      const u = await requireUser()
      await setJobPaused(
        jobId,
        paused,
        (reason as string | undefined) ?? null,
        u.name,
      )
      revalidatePath('/')
      revalidatePath(`/jobs/${jobId}`)
      for (const s of STAGES) {
        revalidatePath(`/station/${encodeURIComponent(s)}`)
      }
      return Response.json(ok())
    }

    // 待提货 (lib/pickup) —— 跟类别同一档: 商务 / 工程。
    // 转外协 (零件那一行, lib/outsource-transfer) —— 这个零件还没开工的 编程 /
    // 操机 / 车铣 关掉, 这张单进待外协; 商务开了外协单就自己消掉。
    case 'transferPartOutsource':
    case 'cancelPartOutsource': {
      const jobId = body.jobId
      const componentId = body.componentId
      if (!isString(jobId) || !isString(componentId)) return err(`bad ${kind} args`)
      const u = await requireUser()
      const cancel = kind === 'cancelPartOutsource'
      if (cancel ? !canCancelTransferOutsource(u) : !canTransferOutsource(u))
        return err(cancel ? '转外协点错了找于海伟或老板取消' : '转外协由工程、商务来点', 403)
      const job = await getJob(jobId)
      const c = job?.components.find((x) => x.id === componentId)
      if (!job || !c) return err('找不到这个零件')
      const mark = await getTransfer(jobId, componentId)
      const route = partRoute(c)
      if (cancel) {
        if (!mark) return Response.json(ok())
        // 关掉的那几道原样还回去 (已经外协了的那道不动)。
        const back = mark.removed.filter((s) => !route.includes(s))
        if (back.length > 0) {
          const r = await setPartRoute(jobId, componentId, STAGES.filter((s) => route.includes(s) || back.includes(s)), { force: false })
          if (!r.ok) return err('工序还不回去，刷新再试')
        }
        const left = await clearTransfers([componentId])
        if ((left.get(jobId) ?? 0) === 0)
          await updateJob(jobId, { needsOutsource: false, outsourceFlaggedBy: null, outsourceFlaggedAt: null })
      } else {
        if (mark) return Response.json(ok({ closed: mark.removed, kept: [] as Stage[] }))
        // 只关还没开工的 —— 做了一半、做完了的报工记录不能跟着删。
        const onRoute = (['编程', '操机', '车铣'] as Stage[]).filter((s) => route.includes(s))
        let removed = onRoute.filter((s) => isStageUntouched(c, s) && !isStageOutsourced(c, s))
        // 关工序是顺手的事, 关不掉也照样转外协 (于海伟 2026-11-07: 有几个零件
        // 怎么点都转不出去) —— 标记挂上、进待外协, 关不掉的那几道照实说。
        if (removed.length > 0) {
          try {
            const r = await setPartRoute(jobId, componentId, route.filter((s) => !removed.includes(s)), { force: false })
            if (!r.ok) removed = []
          } catch {
            removed = []
          }
        }
        const at = new Date().toISOString()
        await setTransfer(componentId, { jobId, removed, at, by: u.name })
        await updateJob(jobId, {
          needsOutsource: true,
          ...(job.outsourceNote ? null : { outsourceNote: `${c.name} 转外协` }),
          outsourceFlaggedBy: u.name,
          outsourceFlaggedAt: at,
        })
        revalidateExternal(jobId)
        return Response.json(ok({ closed: removed, kept: onRoute.filter((s) => !removed.includes(s)) }))
      }
      revalidateExternal(jobId)
      return Response.json(ok())
    }

    // 待确认 (lib/pending-confirm) —— 跟待提货同一档 (商务 / 工程)。
    case 'setJobConfirm': {
      const jobId = body.jobId
      if (!isString(jobId) || typeof body.confirm !== 'boolean') return err('bad setJobConfirm args')
      const u = await requireUser()
      if (!canManageOutsource(u)) return err('无权设置待确认 (仅商务/工程可操作)', 403)
      await setJobConfirm(jobId, body.confirm, u.name)
      revalidatePath('/')
      revalidatePath(`/jobs/${jobId}`)
      return Response.json(ok())
    }

    case 'setJobPickup': {
      const jobId = body.jobId
      if (!isString(jobId) || typeof body.pickup !== 'boolean') return err('bad setJobPickup args')
      const u = await requireUser()
      if (!canManageOutsource(u)) return err('无权设置待提货 (仅商务/工程可操作)', 403)
      await setJobPickup(jobId, body.pickup, u.name)
      revalidatePath('/')
      revalidatePath(`/jobs/${jobId}`)
      return Response.json(ok())
    }

    // 半成品库存 (lib/semi-stock) —— 登录的人都能录、能改、能删。
    case 'addSemiStock':
    case 'updateSemiStock': {
      const input = body.input
      if (typeof input !== 'object' || input === null) return err(`bad ${kind} args`)
      const i = input as Record<string, unknown>
      for (const k of ['jobNo', 'name', 'status', 'note'] as const)
        if (i[k] !== undefined && !isString(i[k])) return err(`bad ${kind} args`)
      if (i.qty !== undefined && typeof i.qty !== 'number') return err('数量不对')
      const u = await requireUser()
      if (kind === 'addSemiStock') {
        if (!isString(i.jobNo) || !i.jobNo.trim()) return err('先填工单号')
        await addSemiStock(i as SemiStockInput, u.name, new Date().toISOString())
      } else {
        if (!isString(body.itemId)) return err('bad updateSemiStock args')
        await updateSemiStock(body.itemId, i as SemiStockInput)
      }
      return Response.json(ok())
    }

    case 'deleteSemiStock': {
      if (!isString(body.itemId)) return err('bad deleteSemiStock args')
      await requireUser()
      await deleteSemiStock(body.itemId)
      return Response.json(ok())
    }

    case 'pinJobStage': {
      const jobId = body.jobId
      const stage = body.stage
      const pinned = body.pinned
      if (!isString(jobId) || !isStage(stage) || typeof pinned !== 'boolean')
        return err('bad pinJobStage args')
      const u = await requireUser()
      // Only managerial scopes pin: commerce (boss) + 工程 head. Workers
      // see pins but never set them — pinning IS the management surface.
      if (!canManageOutsource(u)) {
        return err('无权置顶 (仅商务/工程可操作)', 403)
      }
      await setJobStagePin(jobId, stage, pinned, u.name)
      revalidatePath('/')
      revalidatePath(`/station/${encodeURIComponent(stage)}`)
      return Response.json(ok())
    }

    // === 出货 ===
    // 补开出货单 —— 生产表上出货已经打勾、没开出货单的单 (对账页上点)。开出
    // 货的人或管钱的人都能点; 一张单一张出货单, 日期用当时点出货那天。
    // 无需对账 —— 对账单上勾了哪几个工单号, 标掉 (on) 或恢复 (off)。管钱那一档。
    case 'setNoReconcile': {
      const nos = body.jobNos
      if (!Array.isArray(nos) || nos.length === 0 || !nos.every(isString))
        return err('先勾上要标的单')
      const u = await requireUser()
      if (!canSettleAccounts(u)) return err('标无需对账要找于海伟或财务', 403)
      // 工单号, 或者 line: 开头的单独一行。
      const clean = [...new Set((nos as string[]).map((n) => n.trim()).filter(Boolean))].slice(0, 500)
      await setNoReconcile(clean, body.on !== false, u.name, new Date().toISOString())
      revalidatePath('/duizhang')
      return Response.json(ok())
    }

    case 'backfillShipments': {
      const ids = body.jobIds
      if (!Array.isArray(ids) || ids.length === 0 || !ids.every(isString))
        return err('bad backfillShipments args')
      const u = await requireUser()
      if (!canClickStage(u, '出货') && !canSettleAccounts(u))
        return err('补开出货单要找出货或财务', 403)
      const docs: string[] = []
      for (const id of [...new Set(ids as string[])].slice(0, 200)) {
        const r = await syncAutoShipments(id, u.name)
        if (r.docNo) {
          docs.push(r.docNo as string)
          revalidateStage(id, '出货')
        }
      }
      revalidatePath('/duizhang')
      revalidatePath('/finance')
      return Response.json(ok({ docs }))
    }

    case 'prepareShipping': {
      const jobId = body.jobId
      const selections = body.selections
      if (
        !isString(jobId) ||
        !Array.isArray(selections) ||
        !selections.every(
          (s) =>
            typeof s === 'object' &&
            s !== null &&
            isString((s as { componentId: unknown }).componentId) &&
            typeof (s as { qty: unknown }).qty === 'number',
        )
      )
        return err('bad prepareShipping args')
      const u = await requireOwnStage('出货')
      // returnId — 这一张是返工后的补发。额度按那张退货单退回的件数放开
      // (原数量早已发满), 开完顺手在流转单上签一笔"已再出货"。
      const returnId = isString(body.returnId) ? body.returnId : undefined
      const result = await prepareShipping(
        jobId,
        selections as { componentId: string; qty: number }[],
        u.name,
        returnId ? { returnId } : undefined,
      )
      // 这张单接过去的数, 从别人点出货时系统记的那几张上拿掉。
      await syncShipments(jobId, '出货', u.name)
      if (returnId) {
        await writeReturnFlow(
          returnId,
          { kind: 'ship', shipmentId: result.shipmentId },
          u.name,
          new Date().toISOString(),
        )
        revalidatePath('/returns')
      }
      revalidateStage(jobId, '出货')
      revalidatePath(`/jobs/${jobId}/print/shipping`)
      revalidatePath(`/jobs/${jobId}/print/shipping/pdf`)
      return Response.json(ok(result))
    }

    // === Customer / vendor directory ===
    case 'updateCustomer': {
      const customerId = body.customerId
      const patch = body.patch
      if (!isString(customerId) || typeof patch !== 'object' || patch === null)
        return err('bad updateCustomer args')
      await requireCommerce()
      await updateCustomer(customerId, patch as CustomerPatch)
      revalidatePath('/')
      return Response.json(ok())
    }

    case 'setJobCustomerField': {
      const jobId = body.jobId
      const field = body.field
      const value = body.value
      if (
        !isString(jobId) ||
        !isString(field) ||
        !['contact', 'address', 'phone'].includes(field)
      )
        return err('bad setJobCustomerField args')
      if (value !== null && !isString(value)) return err('bad value')
      await requireCommerce()
      const job = await getJob(jobId)
      if (!job) return err('job not found', 404)
      const customerName = job.customer?.trim()
      if (!customerName) return Response.json(ok())
      let customerId = job.customerId
      if (!customerId) {
        const c = await upsertCustomerByName(customerName)
        if (!c) return err('customer upsert failed', 500)
        await updateJob(jobId, { customerId: c.id })
        customerId = c.id
      }
      const patch: CustomerPatch =
        field === 'contact'
          ? { contact: value as string | null }
          : field === 'address'
            ? { address: value as string | null }
            : { phone: value as string | null }
      await updateCustomer(customerId, patch)
      revalidatePath('/')
      return Response.json(ok())
    }

    case 'pickCustomerForJob': {
      const jobId = body.jobId
      const name = body.name
      if (!isString(jobId) || !isString(name))
        return err('bad pickCustomerForJob args')
      await requirePartRouteEditor()
      const trimmed = name.trim()
      if (!trimmed) {
        await updateJob(jobId, { customer: '', customerId: null })
        revalidateJob(jobId)
        return Response.json(ok({ customer: null }))
      }
      const customer = await upsertCustomerByName(trimmed)
      if (!customer) return err('customer upsert failed', 500)
      await updateJob(jobId, {
        customer: customer.name,
        customerId: customer.id,
      })
      revalidateJob(jobId)
      return Response.json(ok({ customer }))
    }

    case 'createVendor': {
      const name = body.name
      const notes = body.notes
      const address = body.address
      if (!isString(name)) return err('bad createVendor args')
      if (notes !== undefined && !isString(notes)) return err('bad notes')
      if (address !== undefined && !isString(address)) return err('bad address')
      await requireOutsourceManager()
      const vendor = await createVendor({
        name,
        notes: notes as string | undefined,
        address: address as string | undefined,
      })
      revalidateExternal()
      return Response.json(ok({ vendor }))
    }

    case 'updateVendor': {
      const vendorId = body.vendorId
      const patch = body.patch
      if (!isString(vendorId) || typeof patch !== 'object' || patch === null)
        return err('bad updateVendor args')
      await requireOutsourceManager()
      await updateVendor(vendorId, patch as VendorPatch)
      revalidateExternal()
      // 'layout' scope here is fine: this response itself is plain JSON with
      // no RSC stream, so the scope only affects the server-side data cache —
      // which we want broad so every printed 外协单 picks up the new vendor
      // name / address on next render. The wire payload mainland clients
      // receive stays small regardless of what we revalidate.
      revalidatePath('/print/outsource', 'layout')
      return Response.json(ok())
    }

    // === 外协 blocks ===
    // 质量 · 气泡图 (lib/balloon) —— 改: 有账号就能改 (跟质量其它表记一条同
    // 一档); 删整张: 质量改删那一档 (canEditQuality)。
    case 'updateBalloonSheet': {
      const id = body.id
      const patch = body.patch
      if (!isString(id) || typeof patch !== 'object' || patch === null)
        return err('bad updateBalloonSheet args')
      await requireUser()
      const sheet = await updateBalloonSheet(id, patch as BalloonSheetPatch, sheetVerdict)
      revalidatePath('/quality')
      return Response.json(ok({ sheet }))
    }
    case 'deleteBalloonSheet': {
      const id = body.id
      if (!isString(id)) return err('bad deleteBalloonSheet args')
      const u = await requireUser()
      if (!canEditQuality(u)) return err('删气泡图找工程或商务于海伟', 403)
      await deleteBalloonSheet(id)
      revalidatePath('/quality')
      return Response.json(ok())
    }

    // 「谁做的」名单 —— 改名 / 去掉 (lib/people-picker)。只动这张选人名单。
    case 'renamePickerName':
    case 'hidePickerName':
    case 'restorePickerName':
    case 'addPickerName': {
      const name = body.name
      if (!isString(name) || !name.trim()) return err(`bad ${kind} args`)
      const u = await requireUser()
      if (u.role !== 'commerce' && stageScopeFor(u) !== 'all')
        return err('名单由商务、工程来改', 403)
      if (kind === 'renamePickerName') {
        const to = body.to
        if (!isString(to) || !to.trim()) return err('名字不能空')
        await renamePickerName(name, to)
      } else if (kind === 'hidePickerName') {
        await hidePickerName(name)
      } else if (kind === 'restorePickerName') {
        await restorePickerName(name)
      } else {
        await addPickerName(name)
      }
      revalidatePath('/hr')
      return Response.json(ok())
    }

    // 外协「做什么」里自己加的工序 —— 改名 / 删 (lib/outsource-activity)。
    case 'renameOutsourceActivity':
    case 'removeOutsourceActivity': {
      const name = body.name
      if (!isString(name) || !name.trim()) return err(`bad ${kind} args`)
      await requireOutsourceManager()
      if (kind === 'renameOutsourceActivity') {
        const to = body.to
        if (!isString(to) || !to.trim()) return err('工序名不能空')
        await renameActivity(name, to)
      } else {
        await removeActivity(name)
      }
      revalidatePath('/jobs/[id]', 'page')
      return Response.json(ok())
    }

    case 'createOutsourceBlock': {
      const jobId = body.jobId
      const componentIds = body.componentIds
      const input = body.input
      if (
        !isString(jobId) ||
        !Array.isArray(componentIds) ||
        !componentIds.every(isString) ||
        typeof input !== 'object' ||
        input === null
      )
        return err('bad createOutsourceBlock args')
      await requireOutsourceManager()
      const result = await createOutsourceBlockAt(
        jobId,
        componentIds as string[],
        input as NewBlockInput,
      )
      if (result.ok) {
        // 自己打的新工序 (翻砂…) 记下来, 以后下拉里就有 (lib/outsource-activity)。
        const act = (input as NewBlockInput).activity
        if (act) await rememberActivity(act).catch(() => undefined)
        await settleTransfers(componentIds as string[])
        await closeInHouseMachining(
          jobId,
          componentIds as string[],
          (input as NewBlockInput).stages ?? [],
        )
        revalidateExternal(jobId)
      }
      return Response.json(ok({ result }))
    }

    // Edit a block's covered stage set in place — no delete-and-recreate.
    case 'setOutsourceBlockStages': {
      const blockId = body.blockId
      const stages = body.stages
      const jobId = body.jobId
      if (
        !isString(blockId) ||
        !Array.isArray(stages) ||
        !stages.every((s: unknown) => isString(s) && (STAGES as readonly string[]).includes(s))
      )
        return err('bad setOutsourceBlockStages args')
      await requireOutsourceManager()
      const result = await setOutsourceBlockStages(
        blockId,
        stages as Stage[],
        body.force === true,
      )
      if (result.ok) {
        if (isString(jobId)) {
          // 外协单改成带机加工了 —— 单上这几个零件车间里的编程/操机一样关掉。
          const job = await getJob(jobId).catch(() => null)
          const members = (job?.components ?? [])
            .filter((c) => (c.outsourceBlocks ?? []).some((b) => b.id === blockId))
            .map((c) => c.id)
          if (members.length > 0)
            await closeInHouseMachining(jobId, members, stages as Stage[])
          revalidateExternal(jobId)
        }
        revalidatePath(`/print/outsource/${blockId}`)
      }
      return Response.json(ok({ result }))
    }

    // Add parts to an existing block (the "forgot one part" fix).
    case 'addOutsourceBlockMembers': {
      const blockId = body.blockId
      const items = body.items
      const jobId = body.jobId
      const validItem = (x: unknown): boolean => {
        if (typeof x !== 'object' || x === null) return false
        const o = x as Record<string, unknown>
        if (!isString(o.componentId)) return false
        if (!isOptNumber(o.qty) || !isOptNumber(o.unitPriceCny)) return false
        return true
      }
      if (
        !isString(blockId) ||
        !Array.isArray(items) ||
        items.length === 0 ||
        !items.every(validItem)
      )
        return err('bad addOutsourceBlockMembers args')
      await requireOutsourceManager()
      const result = await addOutsourceBlockMembers(
        blockId,
        items as AddBlockMemberInput[],
        body.force === true,
      )
      if (result.ok) {
        const ids = (items as AddBlockMemberInput[]).map((x) => x.componentId)
        await settleTransfers(ids)
        if (isString(jobId)) {
          // 补进来的零件 —— 这张外协单盖的是哪几道, 从工单上读回来。
          const job = await getJob(jobId).catch(() => null)
          const block = job?.components
            .flatMap((c) => c.outsourceBlocks ?? [])
            .find((b) => b.id === blockId)
          if (block) await closeInHouseMachining(jobId, ids, block.stages)
          revalidateExternal(jobId)
        }
        revalidatePath(`/print/outsource/${blockId}`)
      }
      return Response.json(ok({ result }))
    }

    case 'updateOutsourceBlock': {
      const blockId = body.blockId
      const patch = body.patch
      const jobId = body.jobId
      if (!isString(blockId) || typeof patch !== 'object' || patch === null)
        return err('bad updateOutsourceBlock args')
      if (jobId !== undefined && !isString(jobId)) return err('bad jobId')
      const outsourceUser = await requireOutsourceManager()
      // 外协价钱只有商务、财务能改 (lib/auth canSeeOutsourceMoney)。
      if ('amountCny' in patch && !canSeeOutsourceMoney(outsourceUser))
        return err('外协价钱只有商务、财务能改', 403)
      await updateOutsourceBlock(blockId, patch as BlockPatch)
      revalidateExternal(jobId as string | undefined)
      revalidatePath(`/print/outsource/${blockId}`)
      return Response.json(ok())
    }

    case 'setBlockWechatSent': {
      const blockId = body.blockId
      const jobId = body.jobId
      if (!isString(blockId)) return err('bad setBlockWechatSent args')
      if (jobId !== undefined && !isString(jobId)) return err('bad jobId')
      await requireOutsourceManager()
      await stampBlockWechatSent(blockId)
      revalidateExternal(jobId as string | undefined)
      return Response.json(ok())
    }

    case 'deleteOutsourceBlock': {
      const blockId = body.blockId
      const jobId = body.jobId
      if (!isString(blockId)) return err('bad deleteOutsourceBlock args')
      if (jobId !== undefined && !isString(jobId)) return err('bad jobId')
      await requireOutsourceManager()
      await deleteOutsourceBlock(blockId)
      revalidateExternal(jobId as string | undefined)
      return Response.json(ok())
    }

    case 'removeOutsourceBlockMember': {
      const blockId = body.blockId
      const componentId = body.componentId
      const jobId = body.jobId
      if (!isString(blockId) || !isString(componentId))
        return err('bad removeOutsourceBlockMember args')
      if (jobId !== undefined && !isString(jobId)) return err('bad jobId')
      await requireOutsourceManager()
      await removeOutsourceBlockMember(blockId, componentId)
      revalidateExternal(jobId as string | undefined)
      revalidatePath(`/print/outsource/${blockId}`)
      revalidatePath(`/print/outsource/${blockId}/pdf`)
      revalidatePath(`/print/outsource/${blockId}/pdf/raw`)
      return Response.json(ok())
    }

    case 'pickVendorForBlock': {
      const blockId = body.blockId
      const name = body.name
      if (!isString(blockId) || !isString(name))
        return err('bad pickVendorForBlock args')
      await requireOutsourceManager()
      const trimmed = name.trim()
      if (!trimmed) return Response.json(ok({ vendor: null }))
      const vendor = await createVendor({ name: trimmed })
      if (!vendor) return err('vendor upsert failed', 500)
      await updateOutsourceBlock(blockId, { vendorId: vendor.id })
      revalidateExternal()
      revalidatePath('/print/outsource', 'layout')
      return Response.json(ok({ vendor }))
    }

    case 'setMemberReturnedQty': {
      const blockId = body.blockId
      const componentId = body.componentId
      const qty = body.qty
      const date = body.date
      const jobId = body.jobId
      if (
        !isString(blockId) ||
        !isString(componentId) ||
        typeof qty !== 'number'
      )
        return err('bad setMemberReturnedQty args')
      if (date !== null && !isString(date)) return err('bad date')
      if (jobId !== undefined && !isString(jobId)) return err('bad jobId')
      await requireOutsourceManager()
      await setMemberReturnedQty(
        blockId,
        componentId,
        qty,
        date as string | null,
      )
      revalidateExternal(jobId as string | undefined)
      return Response.json(ok())
    }

    case 'setBlockMembersReturnedQty': {
      const blockId = body.blockId
      const items = body.items
      const date = body.date
      const jobId = body.jobId
      if (
        !isString(blockId) ||
        !Array.isArray(items) ||
        !items.every(
          (it) =>
            typeof it === 'object' &&
            it !== null &&
            isString((it as { componentId: unknown }).componentId) &&
            typeof (it as { qty: unknown }).qty === 'number',
        ) ||
        !isString(date)
      )
        return err('bad setBlockMembersReturnedQty args')
      if (jobId !== undefined && !isString(jobId)) return err('bad jobId')
      await requireOutsourceManager()
      await setBlockMembersReturnedQty(
        blockId,
        items as { componentId: string; qty: number }[],
        date,
      )
      revalidateExternal(jobId as string | undefined)
      return Response.json(ok())
    }

    case 'setBlockMemberUnitPrice': {
      const blockId = body.blockId
      const componentId = body.componentId
      const unitPriceCny = body.unitPriceCny
      const jobId = body.jobId
      if (!isString(blockId) || !isString(componentId))
        return err('bad setBlockMemberUnitPrice args')
      if (unitPriceCny !== null && typeof unitPriceCny !== 'number')
        return err('bad unitPriceCny')
      if (jobId !== undefined && !isString(jobId)) return err('bad jobId')
      if (!canSeeOutsourceMoney(await requireOutsourceManager()))
        return err('外协价钱只有商务、财务能改', 403)
      await setBlockMemberUnitPrice(
        blockId,
        componentId,
        unitPriceCny as number | null,
      )
      revalidateExternal(jobId as string | undefined)
      revalidatePath(`/print/outsource/${blockId}`)
      revalidatePath(`/print/outsource/${blockId}/pdf`)
      revalidatePath(`/print/outsource/${blockId}/pdf/raw`)
      return Response.json(ok())
    }

    case 'setBlockMemberQty': {
      const blockId = body.blockId
      const componentId = body.componentId
      const qty = body.qty
      const jobId = body.jobId
      if (!isString(blockId) || !isString(componentId))
        return err('bad setBlockMemberQty args')
      if (qty !== null && typeof qty !== 'number') return err('bad qty')
      if (jobId !== undefined && !isString(jobId)) return err('bad jobId')
      await requireOutsourceManager()
      await setBlockMemberQty(blockId, componentId, qty as number | null)
      revalidateExternal(jobId as string | undefined)
      revalidatePath(`/print/outsource/${blockId}`)
      revalidatePath(`/print/outsource/${blockId}/pdf`)
      revalidatePath(`/print/outsource/${blockId}/pdf/raw`)
      return Response.json(ok())
    }

    // === 退货 ===
    case 'createReturn': {
      const input = body.input
      if (typeof input !== 'object' || input === null)
        return err('bad createReturn args')
      const u = await requirePartRouteEditor()
      const result = await createReturn({
        ...(input as Omit<CreateReturnInput, 'byUserId'>),
        byUserId: u.id,
      })
      revalidatePath('/')
      const inputJobId = (input as { jobId?: unknown }).jobId
      if (isString(inputJobId)) revalidatePath(`/jobs/${inputJobId}`)
      revalidatePath('/returns')
      return Response.json(ok(result))
    }

    // 工程部沟通确认单 — 跟客户谈定的技术细节。工程/商务填, 全厂可读。
    case 'saveCommSheet': {
      const jobId = body.jobId
      const patch = body.patch
      if (!isString(jobId) || typeof patch !== 'object' || patch === null)
        return err('bad saveCommSheet args')
      const u = await requireUser()
      if (!canWriteCommSheet(u)) return err('沟通确认单由工程或商务填')
      const p = patch as Record<string, unknown>
      let topic: Parameters<typeof saveCommSheet>[1]['topic']
      if (p.topic !== undefined) {
        const t = p.topic as Record<string, unknown>
        if (
          !isCommTopic(t.key) ||
          (t.field !== 'ask' && t.field !== 'ours' && t.field !== 'agreed') ||
          !isString(t.text)
        )
          return err('bad saveCommSheet args')
        topic = { key: t.key, field: t.field, text: t.text }
      }
      const saved: CommSheet = await saveCommSheet(
        jobId,
        {
          projectName: isString(p.projectName) ? p.projectName : undefined,
          customerContact: isString(p.customerContact)
            ? p.customerContact
            : undefined,
          ourContact: isString(p.ourContact) ? p.ourContact : undefined,
          talkedAt: isString(p.talkedAt) ? p.talkedAt : undefined,
          stage: isString(p.stage) ? p.stage : undefined,
          topic,
        },
        u.name,
        new Date().toISOString(),
      )
      revalidatePath(`/jobs/${jobId}`)
      return Response.json(ok(saved))
    }

    case 'deleteCommPhoto': {
      const jobId = body.jobId
      const topic = body.topic
      const photoId = body.photoId
      if (!isString(jobId) || !isCommTopic(topic) || !isString(photoId))
        return err('bad deleteCommPhoto args')
      const u = await requireUser()
      if (!canWriteCommSheet(u)) return err('沟通确认单由工程或商务改')
      const saved = await deleteCommPhoto(jobId, topic, photoId)
      revalidatePath(`/jobs/${jobId}`)
      return Response.json(ok(saved))
    }

    // === 编程 ===
    //
    // 程序单 — 一个零件在机台上要调哪几个程序。操机在机台前照着这一行调程
    // 序、备刀、装夹, 所以每一条都签名: 撞了刀找谁, 不用问第二个人。
    case 'addNcProgram': {
      const input = body.input
      if (typeof input !== 'object' || input === null)
        return err('bad addNcProgram args')
      const i = input as Record<string, unknown>
      if (!isString(i.jobId) || !isString(i.componentId))
        return err('bad addNcProgram args')
      if (!isString(i.no) || !i.no.trim()) return err('先填程序号')
      const u = await requireUser()
      if (!canWriteNcProgram(u)) return err('程序单由编程填')
      const row = await addNcProgram(
        {
          jobId: i.jobId,
          componentId: i.componentId,
          // 认"同一个件"的钥匙 — 料号优先, 没料号用零件名。半年后这个件再来,
          // 靠它把上回的程序找回来。
          partKey: reuseKey({
            name: isString(i.partName) ? i.partName : undefined,
            partNo: isString(i.partNo) ? i.partNo : undefined,
          }),
          no: i.no,
          machine: isString(i.machine) ? i.machine : undefined,
          fixture: isString(i.fixture) ? i.fixture : undefined,
          tools: isString(i.tools) ? i.tools : undefined,
          minutes: typeof i.minutes === 'number' ? i.minutes : undefined,
          note: isString(i.note) ? i.note : undefined,
        },
        u.name,
        new Date().toISOString(),
      )
      revalidatePath(`/jobs/${i.jobId}`)
      return Response.json(ok(row))
    }

    case 'updateNcProgram': {
      const programId = body.programId
      const patch = body.patch
      if (!isString(programId) || typeof patch !== 'object' || patch === null)
        return err('bad updateNcProgram args')
      const u = await requireUser()
      if (!canWriteNcProgram(u)) return err('程序单由编程填')
      const p = patch as Record<string, unknown>
      await updateNcProgram(programId, {
        no: isString(p.no) ? p.no : undefined,
        machine: isString(p.machine) ? p.machine : undefined,
        fixture: isString(p.fixture) ? p.fixture : undefined,
        tools: isString(p.tools) ? p.tools : undefined,
        minutes: typeof p.minutes === 'number' ? p.minutes : undefined,
        note: isString(p.note) ? p.note : undefined,
      })
      if (isString(body.jobId)) revalidatePath(`/jobs/${body.jobId}`)
      return Response.json(ok())
    }

    case 'deleteNcProgram': {
      const programId = body.programId
      if (!isString(programId)) return err('bad deleteNcProgram args')
      const u = await requireUser()
      if (!canWriteNcProgram(u)) return err('程序单由编程填')
      await deleteNcProgram(programId)
      if (isString(body.jobId)) revalidatePath(`/jobs/${body.jobId}`)
      return Response.json(ok())
    }

    case 'deleteDrawing': {
      const jobId = body.jobId
      const drawingId = body.drawingId
      if (!isString(jobId) || !isString(drawingId))
        return err('bad deleteDrawing args')
      const u = await requireUser()
      if (!canUploadDrawing(u)) return err('无权删图纸')
      await deleteDrawingFile(jobId, drawingId)
      revalidatePath(`/jobs/${jobId}`)
      return Response.json(ok())
    }

    // 退货流转单 — 处理方案 (工程) · 原因调查 (质量) · 下发返工 · 返工入库 ·
    // 再出货。每一格只有该签的人能签; 签名和日期由服务端盖, 前端传不进来。
    case 'setReturnFlow': {
      const returnId = body.returnId
      const entry = body.entry
      if (!isString(returnId) || typeof entry !== 'object' || entry === null)
        return err('bad setReturnFlow args')
      const e = entry as Record<string, unknown>
      const u = await requireReturnsDesk()
      let payload: ReturnFlowEntry
      switch (e.kind) {
        case 'plan':
          if (!canWriteReturnPlan(u)) return err('处理方案由工程填')
          if (!isString(e.text)) return err('bad setReturnFlow args')
          payload = { kind: 'plan', text: e.text }
          break
        case 'cause':
          if (!canWriteReturnCause(u)) return err('原因调查由质量填')
          if (!isString(e.text)) return err('bad setReturnFlow args')
          payload = { kind: 'cause', text: e.text }
          break
        case 'release':
          if (!canRunReturnRework(u)) return err('无权下发返工')
          payload = { kind: 'release' }
          break
        case 'stock':
          if (!canRunReturnRework(u)) return err('无权确认入库')
          payload = {
            kind: 'stock',
            qty: typeof e.qty === 'number' ? e.qty : undefined,
          }
          break
        default:
          return err('bad setReturnFlow args')
      }
      const saved = await writeReturnFlow(
        returnId,
        payload,
        u.name,
        new Date().toISOString(),
      )
      revalidatePath('/returns')
      return Response.json(ok(saved))
    }

    case 'setReturnDueDate': {
      const returnId = body.returnId
      const dueDate = body.dueDate
      if (!isString(returnId) || !isString(dueDate))
        return err('bad setReturnDueDate args')
      await requirePartRouteEditor()
      await setReturnDueDate(returnId, dueDate)
      revalidatePath('/')
      if (isString(body.jobId)) revalidatePath(`/jobs/${body.jobId}`)
      revalidatePath('/returns')
      return Response.json(ok())
    }

    case 'closeReturn': {
      const returnId = body.returnId
      if (!isString(returnId)) return err('bad closeReturn args')
      await requirePartRouteEditor()
      await closeReturn(returnId)
      revalidatePath('/')
      revalidatePath('/returns')
      return Response.json(ok())
    }

    // === Import recovery ===
    case 'manualFillJob': {
      const jobId = body.jobId
      if (!isString(jobId)) return err('bad manualFillJob args')
      await requirePartRouteEditor()
      await markJobAsDraft(jobId)
      revalidateJob(jobId)
      return Response.json(ok())
    }

    // === 财务 / 应收账款 (开票 + 回款) ===
    // 出货单开错了 — 改数量 / 整单删。和"制作出货单"同一批人 (商务 + 出货
    // 站): 单子是在装车口打错的, 拿着货的人当场就看出来了。
    case 'updateShipmentNote': {
      const { jobId, shipmentId, componentId, note } = body
      if (!isString(jobId) || !isString(shipmentId) || !isString(componentId) ||
          typeof note !== 'string' || note.length > 2000) return err('请检查备注，最多2000字')
      if (!canEditShipment(await requireUser())) return err('无权修改出货单', 403)
      await updateShipmentNote(jobId, shipmentId, componentId, note)
      revalidatePath('/')
      return Response.json(ok())
    }

    case 'updateShipmentPartQty': {
      const shipmentId = body.shipmentId
      const componentId = body.componentId
      const qty = body.qty
      if (!isString(shipmentId) || !isString(componentId))
        return err('bad updateShipmentPartQty args')
      if (typeof qty !== 'number' || !Number.isFinite(qty) || qty < 0)
        return err('数量不对')
      const u = await requireUser()
      if (!canEditShipment(u)) return err('无权修改出货单', 403)
      try {
        await updateShipmentPartQty(shipmentId, componentId, qty, u.name)
      } catch (e) {
        return err(e instanceof Error ? e.message : '改不上')
      }
      revalidatePath('/')
      return Response.json(ok())
    }

    case 'deleteShipment': {
      const shipmentId = body.shipmentId
      if (!isString(shipmentId)) return err('bad deleteShipment args')
      const u = await requireUser()
      if (!canEditShipment(u)) return err('无权删除出货单', 403)
      await deleteShipment(shipmentId, u.name)
      revalidatePath('/')
      return Response.json(ok())
    }

    case 'updateShipmentFinance': {
      const shipmentId = body.shipmentId
      const patch = body.patch
      if (
        !isString(shipmentId) ||
        typeof patch !== 'object' ||
        patch === null
      )
        return err('bad updateShipmentFinance args')
      // Validate each field is string|null (text) or number|null (money/date
      // are stored as text/numeric — dates arrive as YYYY-MM-DD strings).
      const p = patch as Record<string, unknown>
      const textFields = [
        'contact',
        'pendingFlag',
        'invoiceNo',
        'invoiceDate',
        'paymentDate',
      ]
      const numFields = ['saleAmountCny', 'invoiceAmountCny', 'paymentAmountCny']
      for (const f of textFields) {
        if (f in p && p[f] !== null && !isString(p[f]))
          return err(`bad ${f}`)
      }
      for (const f of numFields) {
        if (f in p && p[f] !== null && typeof p[f] !== 'number')
          return err(`bad ${f}`)
      }
      const u = await requireCommerce()
      await updateShipmentFinance(
        shipmentId,
        patch as ShipmentFinancePatch,
        u.name,
      )
      revalidatePath('/finance')
      return Response.json(ok())
    }

    // === 财务 / 分期账 (po_lines + money_events, migration 0075) ===
    case 'createPoLine': {
      const jobId = body.jobId
      if (!isString(jobId)) return err('bad createPoLine args')
      let init: { poNo?: string; materialNo?: string; amountCny?: number } | undefined
      if (body.init !== undefined) {
        if (typeof body.init !== 'object' || body.init === null)
          return err('bad createPoLine init')
        const i = body.init as Record<string, unknown>
        if ('poNo' in i && !isString(i.poNo)) return err('bad poNo')
        if ('materialNo' in i && !isString(i.materialNo)) return err('bad materialNo')
        if (
          'amountCny' in i &&
          (typeof i.amountCny !== 'number' ||
            !Number.isFinite(i.amountCny) ||
            i.amountCny < 0)
        )
          return err('bad amountCny')
        init = {
          ...(i.poNo !== undefined ? { poNo: i.poNo as string } : {}),
          ...(i.materialNo !== undefined ? { materialNo: i.materialNo as string } : {}),
          ...(i.amountCny !== undefined ? { amountCny: i.amountCny as number } : {}),
        }
      }
      const u = await requireCommerce()
      const id = await createPoLine(jobId, u.name, init)
      revalidatePath('/finance')
      return Response.json(ok({ id }))
    }

    case 'updatePoLine': {
      const lineId = body.lineId
      const patch = body.patch
      if (!isString(lineId) || typeof patch !== 'object' || patch === null)
        return err('bad updatePoLine args')
      const p = patch as Record<string, unknown>
      if ('poNo' in p && !isString(p.poNo)) return err('bad poNo')
      if ('materialNo' in p && p.materialNo !== null && !isString(p.materialNo))
        return err('bad materialNo')
      if (
        'amountCny' in p &&
        (typeof p.amountCny !== 'number' ||
          !Number.isFinite(p.amountCny) ||
          p.amountCny < 0)
      )
        return err('bad amountCny')
      await requireCommerce()
      await updatePoLine(lineId, patch as PoLinePatch)
      revalidatePath('/finance')
      return Response.json(ok())
    }

    case 'deletePoLine': {
      const lineId = body.lineId
      if (!isString(lineId)) return err('bad deletePoLine args')
      await requireCommerce()
      await deletePoLine(lineId)
      revalidatePath('/finance')
      return Response.json(ok())
    }

    case 'createMoneyEvent': {
      const input = body.input
      if (typeof input !== 'object' || input === null)
        return err('bad createMoneyEvent args')
      const i = input as Record<string, unknown>
      if (!isString(i.poLineId)) return err('bad poLineId')
      if (i.kind !== 'invoice' && i.kind !== 'payment') return err('bad kind')
      if (
        typeof i.amountCny !== 'number' ||
        !Number.isFinite(i.amountCny) ||
        i.amountCny <= 0
      )
        return err('bad amountCny')
      if (!isString(i.eventDate) || !/^\d{4}-\d{2}-\d{2}$/.test(i.eventDate))
        return err('bad eventDate')
      if ('invoiceNo' in i && !isString(i.invoiceNo)) return err('bad invoiceNo')
      if ('note' in i && !isString(i.note)) return err('bad note')
      const u = await requireCommerce()
      const id = await createMoneyEvent(input as NewMoneyEventInput, u.name)
      revalidatePath('/finance')
      return Response.json(ok({ id }))
    }

    case 'voidMoneyEvent': {
      const eventId = body.eventId
      if (!isString(eventId)) return err('bad voidMoneyEvent args')
      const u = await requireCommerce()
      const id = await voidMoneyEvent(eventId, u.name)
      revalidatePath('/finance')
      return Response.json(ok({ id }))
    }

    // 订单账导入 (lib/order-import) —— 系统外对账、开票、收款的表导回来, 按
    // 工号对上订单。开票收款跟记账同一档 (商务)。
    case 'importOrderLedger': {
      const items = body.items
      if (!Array.isArray(items) || items.length === 0) return err('表上没有能导的行')
      if (items.length > 3000) return err('一次最多 3000 行')
      const ymd = (v: unknown) => (isString(v) && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : undefined)
      const money = (v: unknown) =>
        typeof v === 'number' && Number.isFinite(v) && v >= 0 && v < 1e10 ? v : undefined
      const clean: OrderImportItem[] = []
      for (const raw of items as unknown[]) {
        if (typeof raw !== 'object' || raw === null) return err('bad importOrderLedger args')
        const i = raw as Record<string, unknown>
        if (!isString(i.jobNo) || !i.jobNo.trim()) continue
        clean.push({
          jobNo: i.jobNo.trim(),
          settle: i.settle === 'reconciled' || i.settle === 'paid' ? i.settle : undefined,
          settleNo: isString(i.settleNo) ? i.settleNo.trim().slice(0, 60) || undefined : undefined,
          invoiceCny: money(i.invoiceCny),
          invoiceDate: ymd(i.invoiceDate),
          invoiceNo: isString(i.invoiceNo) ? i.invoiceNo.trim().slice(0, 120) || undefined : undefined,
          paymentCny: money(i.paymentCny),
          paymentDate: ymd(i.paymentDate),
          orderCny: money(i.orderCny),
        })
      }
      const u = await requireCommerce()
      const result = await importOrderLedger(clean, u.name, today())
      revalidatePath('/finance')
      return Response.json(ok(result))
    }

    case 'setJobBillable': {
      const jobId = body.jobId
      const billable = body.billable
      if (!isString(jobId) || typeof billable !== 'boolean')
        return err('bad setJobBillable args')
      await requireCommerce()
      await setJobBillable(jobId, billable)
      revalidatePath('/finance')
      return Response.json(ok())
    }

    // === 工作交接单 (handover sheets) ===
    case 'createHandover': {
      const input = body.input
      if (!isValidHandoverInput(input))
        return err('bad createHandover args')
      const u = await requireUser()
      const id = await createHandover(input, u.name)
      revalidatePath('/handover')
      return Response.json(ok({ id }))
    }

    case 'updateHandover': {
      const handoverId = body.handoverId
      const patch = body.patch
      if (!isString(handoverId) || typeof patch !== 'object' || patch === null)
        return err('bad updateHandover args')
      // items, when present, must be a well-formed array.
      const items = (patch as { items?: unknown }).items
      if (items !== undefined && !isValidHandoverItems(items))
        return err('bad updateHandover items')
      await requireUser()
      await updateHandover(handoverId, patch as HandoverPatch)
      revalidatePath('/handover')
      return Response.json(ok())
    }

    case 'deleteHandover': {
      const handoverId = body.handoverId
      if (!isString(handoverId)) return err('bad deleteHandover args')
      await requireUser()
      await deleteHandover(handoverId)
      revalidatePath('/handover')
      return Response.json(ok())
    }

    // === 采购 (procurement ledger) — anyone signed in can write; only
    // approvers (商务 + 采购站) clear/reject requests ===
    case 'createProcurement': {
      const input = body.input
      if (!isValidProcurementInput(input))
        return err('bad createProcurement args')
      const u = await requireUser()
      // Every request is born 待审批 — approvers included; there is no
      // 免审批 path, whatever the client claims.
      input.status = 'requested'
      // 同一工单同一规格材料只请购一次 —— 撞上了先把已有那条报回去, 由人决
      // 定是重复还是真要补料 (带 force 再来一次就照办)。
      if (body.force !== true && input.jobId) {
        const dup = await findDuplicateProcurement(
          input.jobId,
          input.item,
          input.productId,
        )
        if (dup) return Response.json(ok({ duplicate: dup }))
      }
      const id = await createProcurement(input, u.name)
      revalidatePath('/procurement')
      return Response.json(ok({ id }))
    }

    case 'updateProcurement': {
      const procurementId = body.procurementId
      const patch = body.patch
      if (!isString(procurementId) || !isValidProcurementPatch(patch))
        return err('bad updateProcurement args')
      const u = await requireUser()
      // pre-0089 clients still say 'pending' for 待下单
      if ((patch.status as string) === 'pending') patch.status = 'approved'
      const isApproval =
        patch.status === 'approved' || patch.status === 'rejected'
      if (isApproval && !canApproveProcurement(u))
        return err('只有审批人可以批准或驳回')
      // 待审批 那一档的改 —— 单子还没批之前, 内容只有 商务于海伟 动得了
      // (老板永远算一个)。批出去以后是另一回事: 供应商、单价、到货日是下单
      // 的人边办边填的, 那一档照旧开着。
      //
      // 批准 / 驳回 本身放行 —— 那是 canApproveProcurement 那一档 (商务 +
      // 采购站), 不该被这条挡住。但只放行审批这一下: 允许一起带的字段就
      // status 和 rejectNote 两样, 不然借着批准夹带改数量就又绕回来了。
      if (!canDeleteProcurement(u)) {
        const current = await getProcurementStatus(procurementId)
        if (current === 'requested') {
          const touched = Object.entries(patch)
            .filter(([, v]) => v !== undefined)
            .map(([k]) => k)
          const approvalOnly =
            isApproval &&
            touched.every((k) => k === 'status' || k === 'rejectNote')
          if (!approvalOnly) {
            return err('待审批的单子要改找于海伟', 403)
          }
        }
      }
      await updateProcurement(procurementId, patch, u.name)
      revalidatePath('/procurement')
      return Response.json(ok())
    }

    // 删一条请购/采购 — 名单制, 只有 商务于海伟 (老板永远算一个)。记和改
    // 照旧全厂开着, 见 lib/auth 采购·删 那一段。
    case 'deleteProcurement': {
      const procurementId = body.procurementId
      if (!isString(procurementId)) return err('bad deleteProcurement args')
      const u = await requireUser()
      if (!canDeleteProcurement(u)) return err('删采购要找于海伟', 403)
      // 不真删 —— 先进回收站, 删错了能恢复 (lib/procurement-trash)。
      await putInTrash({ kind: 'procurement', id: procurementId, by: u.name, at: new Date().toISOString() })
      revalidatePath('/procurement')
      return Response.json(ok())
    }

    // 采购 · 回收站 —— 恢复 (回到原来那一栏) / 彻底删除。
    case 'restoreProcurementTrash':
    case 'purgeProcurementTrash': {
      const kind = body.trashKind
      const id = body.id
      if ((kind !== 'procurement' && kind !== 'need') || !isString(id))
        return err(`bad ${body.kind} args`)
      const u = await requireUser()
      if (!canDeleteProcurement(u)) return err('回收站找于海伟', 403)
      const entry = await takeFromTrash(kind, id)
      if (!entry) return err('回收站里已经没有这一条了，刷新看看')
      try {
        if (body.kind === 'purgeProcurementTrash') {
          if (entry.kind === 'procurement') await deleteProcurement(entry.id)
        } else if (entry.kind === 'need') {
          // 把采购那一道重新点回这个零件的路线上 —— 需求自己就回来了。
          const job = await getJob(entry.jobId)
          const componentId = entry.id.startsWith(`${entry.jobId}:`)
            ? entry.id.slice(entry.jobId.length + 1)
            : entry.id
          const c = job?.components.find((x) => x.id === componentId)
          if (!job || !c) throw new Error('这个零件已经不在了，恢复不了')
          const stages = STAGES.filter((st) => st === '采购' || !!c.stages[st])
          const r = await setPartRoute(job.id, c.id, stages)
          if (!r.ok) throw new Error('采购那一道点不回去')
          revalidateJob(job.id)
        }
      } catch (e) {
        await putInTrash(entry).catch(() => undefined)
        return err(e instanceof Error ? e.message : '办不了')
      }
      revalidatePath('/procurement')
      return Response.json(ok())
    }

    // 删一条需求 —— 采购页上那个「删除」。它同时也是一次改路线 (采购从这个
    // 零件上摘掉), 但在这一页上它就是个删, 所以跟着采购·删那一档走。工程要
    // 撤掉自己点错的采购, 去零件的工序选择器里关。
    case 'dismissProcurementNeed': {
      const partId = body.partId
      const jobId = body.jobId
      if (!isString(partId) || !isString(jobId))
        return err('bad dismissProcurementNeed args')
      const u = await requireUser()
      if (!canDeleteProcurement(u)) return err('删需求要找于海伟', 403)
      const need = (await getProcurementNeeds().catch(() => [])).find((n) => n.partId === partId)
      const result = await dismissProcurementNeed(partId)
      // 删掉的需求进回收站 —— 记下是哪个零件, 恢复时把采购那一道点回去。
      if (result.ok)
        await putInTrash({
          kind: 'need',
          id: partId,
          jobId,
          jobNo: need?.jobNo ?? '',
          part: need?.part ?? '',
          material: need?.material,
          qty: need?.qty,
          by: u.name,
          at: new Date().toISOString(),
        }).catch(() => undefined)
      revalidatePath('/procurement')
      if (result.ok) revalidateJob(jobId)
      return Response.json(ok(result))
    }

    // === 人事 — 请假 / 迟到 / 旷工 / 违纪 / 重大质量异常. Office-side only;
    // the month a record belongs to is the month it happened in. ===
    case 'addHrRecord': {
      const input = body.input
      if (!isValidHrInput(input)) return err('bad addHrRecord args')
      const u = await requireHrUser()
      // 部门 comes from the person being filed on — their own 工段 is the team
      // this line belongs to. Somebody with no login (roster-only name) falls
      // back to the filer's 部门, which is the only team he could be on.
      const roster = await getActiveUsers()
      const target = roster.find((x) => x.name === input.name.trim())
      // 录入的人的部门 —— 他自己选的 (lib/hr-dept), 没选过就是账号的工段。
      const filerDept = await filerDeptOf(u)
      let dept = target ? accountHrDept(target) : filerDept
      // A filer without the whole-factory view may only file on his own 部门 —
      // otherwise he could write a line he then isn't allowed to read. 算不算
      // 他部门的人, 账号 / 工资名单 / 考勤上改过的部门任一处对上就行
      // (lib/hr-dept hrMembership), 跟下拉给的名单同一个口径。
      if (!canSeeAllHr(u)) {
        const isMine = await hrMembership(monthAndPrev(input.date))
        if (!isMine(input.name.trim(), filerDept))
          return err(`${input.name.trim()} 不是${filerDept}的人`, 403)
        dept = filerDept
      }
      const row = await addHrRecord(
        input,
        u.name,
        dept,
        new Date().toISOString(),
      )
      revalidatePath('/hr')
      return Response.json(ok({ record: row }))
    }

    // 考勤表导入 —— 一次记一批。人已经在预览里过过一眼了 (见
    // /api/hr-import), 这里只管落库, 校验和单条那一档完全一样: 每一条都要
    // 过 isValidHrInput, 部门照样由被记的那个人决定, 不能跨部门记。
    // 撤销考勤导入 (lib/hr-import-undo)。带 batchId: 那一回覆盖掉的旧数原样还
    // 回去、新加的人事记录删掉。不带 (早先没留底的那一回): 只能删掉这个人最
    // 近一回整批导入的人事记录 —— peek 先说清楚要删什么, 再点才删。
    case 'undoAttendanceImport': {
      const u = await requireUser()
      if (!canEditAttendance(u) && !canEditHrRecord(u)) return err('撤销导入要找人事', 403)
      // peek: 最近一回能撤的是哪一回、撤掉什么 —— 留了底的优先。
      if (body.peek === true) {
        const last = await latestImportUndo(u.name)
        if (last) {
          const people = (o: Record<string, Record<string, unknown>>) =>
            new Set(Object.values(o).flatMap((x) => Object.keys(x))).size
          return Response.json(
            ok({
              batchId: last.batchId,
              at: last.undo.at,
              summary: people(last.undo.summary),
              punch: people(last.undo.punch),
              records: last.undo.records.length > 0,
            }),
          )
        }
      }
      if (isBatchId(body.batchId)) {
        const undo = await getImportUndo(body.batchId)
        if (!undo) return err('这次导入已经撤销过了')
        if ((Object.keys(undo.summary).length > 0 || undo.records.length > 0) && !canEditHrRecord(u))
          return err('撤销导入要找人事', 403)
        for (const [m, prev] of Object.entries(undo.summary)) await restoreAttendanceSummary(m, prev)
        for (const [m, prev] of Object.entries(undo.punch)) await restorePunchHours(m, prev)
        let removed = 0
        for (const b of undo.records) removed += await deleteHrBatch(b)
        await dropImportUndo(body.batchId)
        revalidatePath('/hr')
        revalidatePath('/finance')
        return Response.json(ok({ removed }))
      }
      if (!canEditHrRecord(u)) return err('撤销导入要找人事', 403)
      const t = today()
      // 这个月、上个月、上上个月 (考勤都是月初导上个月的)。
      const months = [0, 1, 2].map((k) => {
        const d = new Date(Date.UTC(Number(t.slice(0, 4)), Number(t.slice(5, 7)) - 1 - k, 1))
        return d.toISOString().slice(0, 7)
      })
      const batch = await findLatestHrBatch(u.name, months)
      // 早先没留底的只认这两天的 —— 再早的多半不是"刚才那一回"。
      if (!batch || Date.now() - Date.parse(batch.createdAt) > 2 * 86_400_000)
        return err('没找到你最近能撤销的导入')
      if (body.peek === true) return Response.json(ok({ createdAt: batch.createdAt, at: batch.createdAt, recordCount: batch.count }))
      if (body.createdAt !== batch.createdAt) return err('最近一次导入变了，刷新再试')
      const removed = await deleteHrBatch(batch)
      revalidatePath('/hr')
      revalidatePath('/finance')
      return Response.json(ok({ removed }))
    }

    case 'addHrRecords': {
      const inputs = body.inputs
      if (!Array.isArray(inputs) || inputs.length === 0)
        return err('bad addHrRecords args')
      if (inputs.length > 2000) return err('一次最多 2000 条')
      if (!inputs.every(isValidHrInput)) return err('有记录填得不全')
      const u = await requireHrUser()
      if (!canEditHrRecord(u)) return err('无权导入考勤表', 403)
      const roster = await getActiveUsers()
      const mine = await filerDeptOf(u)
      const seeAll = canSeeAllHr(u)
      const deptOf = (name: string) => {
        if (!seeAll) return mine
        const target = roster.find((x) => x.name === name)
        return target ? accountHrDept(target) : mine
      }
      if (!seeAll) {
        const months = [...new Set(inputs.flatMap((i) => monthAndPrev(i.date)))]
        const isMine = await hrMembership(months)
        const outsider = inputs.find((i) => !isMine(i.name.trim(), mine))
        if (outsider) return err(`${outsider.name.trim()} 不是${mine}的人`, 403)
      }
      const nowIso = new Date().toISOString()
      const count = await addHrRecords(inputs, u.name, deptOf, nowIso)
      // 考勤导入带着 batchId —— 记下这一批, 撤销时删得掉 (lib/hr-import-undo)。
      if (isBatchId(body.batchId))
        await addToImportUndo(body.batchId, u.name, {
          records: [
            {
              createdAt: nowIso,
              by: u.name,
              months: [...new Set((inputs as { date: string }[]).map((i) => i.date.slice(0, 7)))],
            },
          ],
        })
      revalidatePath('/hr')
      revalidatePath('/finance')
      return Response.json(ok({ count }))
    }

    // 考勤汇总导入 —— 打卡机月报那一张: 一人一行, 出勤天数 / 出勤小时 /
    // 平时加班 / 周末加班。覆盖式写入, 同一张表导两遍不会翻倍。
    // 考勤表上手填某人某天实际上班几小时 (lib/hr-daily)。空 = 清掉, 回到系
    // 统算的数。改人事记录那一档加上人事 (canEditAttendance)。
    // 导入的打卡明细 —— 每人每天打卡上了几小时 (lib/hr-daily)。导过的人这
    // 个月整行换成这一份。
    case 'savePunchHours': {
      const month = body.month
      const rows = body.rows
      if (!isPayrollMonth(month) || !Array.isArray(rows) || rows.length === 0)
        return err('bad savePunchHours args')
      if (rows.length > 20000) return err('一次太多了')
      const clean: {
        name: string
        day: number
        hours?: number
        in?: string
        out?: string
        dept?: string
      }[] = []
      const hhmm = (v: unknown) => (isString(v) && /^\d{2}:\d{2}$/.test(v) ? v : undefined)
      for (const r of rows as Record<string, unknown>[]) {
        if (!r || !isString(r.name) || typeof r.day !== 'number') return err('有一行填得不全')
        if (!(r.day >= 1 && r.day <= 31)) continue
        const tin = hhmm(r.in)
        const tout = hhmm(r.out)
        const dept = isString(r.dept) ? r.dept.trim().slice(0, 20) : undefined
        if (tin && tout) {
          clean.push({ name: r.name, day: Math.floor(r.day), in: tin, out: tout, dept })
          continue
        }
        const h = typeof r.hours === 'number' && r.hours >= 0 && r.hours <= 24 ? r.hours : 0
        clean.push({ name: r.name, day: Math.floor(r.day), hours: h, dept })
      }
      const u = await requireUser()
      if (!canEditAttendance(u)) return err('导入考勤要找人事', 403)
      // 考勤导入带着 batchId —— 覆盖之前把这几个人的旧打卡存一份, 好撤销。
      if (isBatchId(body.batchId)) {
        const before = await getPunchHours(month)
        const names = [...new Set(clean.map((r) => r.name.trim()).filter(Boolean))]
        await addToImportUndo(body.batchId, u.name, {
          punch: { [month]: Object.fromEntries(names.map((n) => [n, before[n] ?? null])) },
        })
      }
      const count = await savePunchHours(month, clean)
      revalidatePath('/hr')
      return Response.json(ok({ count }))
    }

    case 'setDailyHours': {
      const { month, name, day } = body
      if (!isPayrollMonth(month) || !isString(name) || !name.trim())
        return err('bad setDailyHours args')
      if (typeof day !== 'number' || !Number.isInteger(day) || day < 1 || day > 31)
        return err('bad setDailyHours args')
      const hours = body.hours
      if (hours !== null && (typeof hours !== 'number' || !Number.isFinite(hours) || hours < 0 || hours > 24))
        return err('上班时长要填 0 到 24 之间的数')
      const u = await requireUser()
      if (!canEditAttendance(u)) return err('改考勤要找人事', 403)
      await setDailyHours(month, name.trim(), day, hours as number | null)
      revalidatePath('/hr')
      return Response.json(ok())
    }

    // 前一步 (喷漆的「底漆」) —— 点一下记上 (done), 再点撤掉。
    // 后一步不走这里: 点完就是这一道完成, 走 finishStage (那边把两步都记上)。
    case 'setSprayStep': {
      const { jobId, componentId, step } = body
      if (!isString(jobId) || !isString(componentId) || !isSprayStep(step))
        return err('bad setSprayStep args')
      const u = await requireOwnStage(stageOfStep(step)!)
      // 底漆是谁做的 (app/_who_did 里选的) —— 记在步骤上, 也记一份个人报工
      // (「底漆」), 报工统计里跟面漆分开。撤掉就一起撤。
      const people = normalizeShares(body.people)
      const done = body.done !== false
      await setSpraySteps(
        [{ jobId, componentId, step }],
        done
          ? { by: people.map((p) => p.name).join('、') || reportActor(u, body), at: new Date().toISOString() }
          : null,
      )
      if (!done || people.length > 0)
        await recordPersonOutput(jobId, step, u.name, [{ componentId, shares: done ? people : [] }], !done)
      return Response.json(ok())
    }

    case 'saveAttendanceSummary': {
      const month = body.month
      const rows = body.rows
      if (!isPayrollMonth(month)) return err('月份不对')
      if (!Array.isArray(rows) || rows.length === 0)
        return err('bad saveAttendanceSummary args')
      if (rows.length > 2000) return err('一次最多 2000 行')
      const clean: {
        name: string
        workedDays?: number
        workedHours?: number
        otWeekdayHours: number
        otWeekendHours: number
      }[] = []
      const h = (v: unknown): number | undefined =>
        typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= 999
          ? v
          : undefined
      for (const r of rows) {
        if (typeof r !== 'object' || r === null) return err('有一行填得不全')
        const o = r as Record<string, unknown>
        if (!isString(o.name) || !o.name.trim()) return err('有一行没有姓名')
        clean.push({
          name: o.name.trim(),
          workedDays: h(o.workedDays),
          workedHours: h(o.workedHours),
          otWeekdayHours: h(o.otWeekdayHours) ?? 0,
          otWeekendHours: h(o.otWeekendHours) ?? 0,
        })
      }
      const u = await requireHrUser()
      if (!canEditHrRecord(u)) return err('无权导入考勤表', 403)
      if (isBatchId(body.batchId)) {
        const before = await getAttendanceSummary(month)
        await addToImportUndo(body.batchId, u.name, {
          summary: { [month]: Object.fromEntries(clean.map((r) => [r.name, before[r.name] ?? null])) },
        })
      }
      const n = await saveAttendanceSummary(month, clean)
      revalidatePath('/hr')
      revalidatePath('/finance')
      return Response.json(ok({ count: n }))
    }

    // 改一个人的部门 —— 当期他名下的记录一起改。只有看得到全厂的人能改:
    // 部门是这张表的分界线, 让只看本部门的人改它, 等于给了他一把"把记录挪
    // 出自己视野"的钥匙。
    case 'setHrPersonDept': {
      const name = body.name
      const period = body.period
      const dept = body.dept
      if (!isString(name) || !name.trim()) return err('bad setHrPersonDept args')
      if (!isString(period) || !/^\d{4}(-\d{2})?$/.test(period))
        return err('bad setHrPersonDept args')
      if (!isValidDeptName(dept)) return err('部门名要 1-8 个字')
      const u = await requireHrUser()
      if (!canSeeAllHr(u)) return err('只有看得到全厂的人能改部门', 403)
      const n = await setHrPersonDept(name.trim(), period, dept.trim())
      revalidatePath('/hr')
      revalidatePath('/finance')
      return Response.json(ok({ count: n }))
    }

    // 改一条人事记录 — 类型 / 时长 / 说明。日期不能改: 它决定这条线归哪个月,
    // 改日期等于把它搬到另一个文件里, 那种情况删了重记更干净。
    case 'updateHrRecord': {
      const month = body.month
      const recordId = body.recordId
      const patch = body.patch
      if (!isString(month) || !isString(recordId))
        return err('bad updateHrRecord args')
      if (!isValidHrPatch(patch)) return err('bad updateHrRecord args')
      const u = await requireHrUser()
      if (!canEditHrRecord(u)) return err('无权修改人事记录', 403)
      // 换人 —— 部门跟着新的那个人走, 跟「记一笔」同一个口径: 有账号的按他
      // 自己的工段盖; 名单上没账号的 (临时工), 原来那条线在哪个部门就还在
      // 哪个部门。不看全厂的人只能换到自己部门的人头上, 不然改完这条线就
      // 从他眼前消失了。
      let dept: string | undefined
      if (patch.name !== undefined) {
        const roster = await getActiveUsers()
        const target = roster.find((x) => x.name === patch.name!.trim())
        if (target) dept = accountHrDept(target)
        const filerDept = await filerDeptOf(u)
        if (dept && !canSeeAllHr(u)) {
          const isMine = await hrMembership(monthAndPrev(month))
          if (!isMine(patch.name.trim(), filerDept))
            return err(`${patch.name.trim()} 不是${filerDept}的人`, 403)
          dept = filerDept
        }
      }
      let movedTo: string | null
      try {
        movedTo = await updateHrRecord(month, recordId, patch, { dept })
      } catch (e) {
        return err(e instanceof Error ? e.message : '改不上')
      }
      // 日子改到了别的月份 —— 假条跟着这条线一起搬。
      if (movedTo && movedTo !== month) {
        await moveHrNotes(month, movedTo, recordId)
      }
      revalidatePath('/hr')
      return Response.json(ok({ month: movedTo ?? month }))
    }

    case 'deleteHrRecord': {
      const month = body.month
      const recordId = body.recordId
      if (!isString(month) || !isString(recordId))
        return err('bad deleteHrRecord args')
      // Named people only — the client hides 删 for everyone else, so a 403
      // here means a stale tab or a hand-rolled request.
      const u = await requireHrUser()
      if (!canDeleteHrRecord(u)) return err('无权删除人事记录', 403)
      await deleteHrRecordRow(month, recordId)
      // 挂在这条线上的假条跟着走 —— 线没了, 那张纸也没人找得到了。
      await deleteHrNotesForRecord(month, recordId)
      revalidatePath('/hr')
      return Response.json(ok())
    }

    // 请假条 removal. 传走 /api/upload-hr-note (multipart), 删是普通的 JSON
    // mutation。传是全厂那一档 (谁收到假条谁拍), 删收到 人事改删 那一档 ——
    // 跟「填过的格子谁能动」是同一个信任。
    case 'deleteHrNote': {
      const month = body.month
      const recordId = body.recordId
      const noteId = body.noteId
      if (!isString(month) || !isString(recordId) || !isString(noteId))
        return err('bad deleteHrNote args')
      const u = await requireHrUser()
      if (!canDeleteHrRecord(u)) return err('删假条要找于海伟', 403)
      await deleteHrNote(month, recordId, noteId)
      revalidatePath('/hr')
      return Response.json(ok())
    }

    // === 应收单 — 对账单审批 → 应收单 → 回款 (lib/receivable) ===
    //
    // 审批只收 客户 + 月份, 金额由服务端按对账页同一条路现算 —— 屏幕上那张纸
    // 是多少, 应收单就是多少, 不收前端报上来的数。四个动作都是管钱那一档
    // (canSettleAccounts)。
    case 'approveDuizhang': {
      const customer = body.customer
      const period = body.period
      if (!isString(customer) || !customer.trim() || !isString(period) || !isMonth(period))
        return err('bad approveDuizhang args')
      const u = await requireUser()
      if (!canConfirmDuizhang(u)) return err('审批对账单要找商务或财务', 403)
      const party = customer.trim()
      const { from, to } = monthBounds(period)
      const [rows, detail] = await Promise.all([
        getFinanceRows(),
        getCustomerStatementLines(party, from, to, shanghaiDay),
      ])
      // 按单号勾着审 (jobNos) —— 只认勾上的那几个交货单号, 金额照样服务端现算。
      const picked = Array.isArray(body.jobNos)
        ? [...new Set((body.jobNos as unknown[]).filter(isString).map((n) => n.trim()).filter(Boolean))]
        : null
      if (picked && picked.length === 0) return err('先勾上这回要审的单号')
      // 单独去掉不对账的那几行 (拆件之类), 跟对账页上看到的一样。
      const marks = await getNoReconcile().catch(() => ({}) as Record<string, unknown>)
      const full = keepCustomerLines(
        buildCustomerDuizhang(rows, party, from, to, shanghaiDay, detail),
        (l) => !(`${LINE_MARK}${l.key}` in marks),
      )
      const want = picked ? new Set(picked) : null
      const sheet = want ? pickCustomerLines(full, (no) => want.has(no)) : full
      if (want && new Set(sheet.lines.map((l) => l.docNo)).size !== want.size)
        return err('勾的单号里有这个月没出货的 —— 刷新再选')
      if (sheet.lines.length === 0) return err('这个月没有出货, 没有可审的')
      if (sheet.unpricedCount > 0)
        return err(`还有 ${sheet.unpricedCount} 行没定价 —— 先把单价补上再审批`)
      try {
        const r = await createReceivable({
          customer: party,
          period,
          amountCny: sheet.totalAmountCny,
          lineCount: sheet.lines.length,
          totalQty: sheet.totalQty,
          ...(picked ? { jobNos: picked } : null),
          approvedBy: u.name,
          nowIso: new Date().toISOString(),
          todayYmd: today(),
        })
        revalidatePath('/duizhang')
        revalidatePath('/finance')
        return Response.json(ok({ id: r.id, no: r.no }))
      } catch (e) {
        return err(e instanceof Error ? e.message : '审批不上')
      }
    }

    // === 应付单 — 外协对账单确认 → 应付单 → 付款 (lib/payable) ===
    //
    // 跟应收对称, 多一样: 外协是勾着对的 —— 对账单上勾了哪几张外协单, 这一
    // 回就认哪几张 (blockIds), 没勾的留到下回。金额由服务端按这几张单现算,
    // 不收前端的数; 已经对过账的、还没回厂的、不是这一家的, 一张都认不进来。
    //
    // 付款可以挂一张凭证 —— 凭证先经 /api/payable-proof 存好 (顺便让机器读一
    // 遍), 这里只收它的地址, 而且只收我们自己桶里的地址。
    case 'confirmVendorDuizhang': {
      const vendor = body.vendor
      const period = body.period
      const ids = body.blockIds
      if (!isString(vendor) || !vendor.trim() || !isString(period) || !isMonth(period))
        return err('bad confirmVendorDuizhang args')
      if (!Array.isArray(ids) || ids.length === 0 || !ids.every(isString))
        return err('先勾上这回要对的外协单')
      const u = await requireUser()
      if (!canConfirmDuizhang(u)) return err('确认外协对账单要找商务或财务', 403)
      const party = vendor.trim()
      const { from, to } = monthBounds(period)
      const [blocks, vendors, payables, requests] = await Promise.all([
        getOutsourceBlockRows(),
        getVendors(),
        getPayables(),
        getPayRequests(),
      ])
      const want = new Set(ids as string[])
      const sheet = buildVendorDuizhang(
        blocks,
        vendors,
        party,
        from,
        to,
        vendorSettledFrom(payables, party, reconBlockIds(requests, party)),
        want,
      )
      const got = new Set(sheet.lines.map((l) => l.groupId))
      if (sheet.count !== want.size || [...want].some((id) => !got.has(id)))
        return err('勾的单里有已经对过账、或者还没回厂的 —— 刷新再选')
      // 没定价的单也能勾着认下 (于海伟 2026-10-23) —— 金额在填付款那一步补。
      // 确认不再直接落应付单: 生成一张待填付款的申请, 填好提交 → 审核 → 老板
      // 批, 才落进财务应付 (于海伟 2026-10-23)。清单一张外协单一行。
      const items: { name: string; qty?: number; amountCny: number }[] = []
      const seen = new Set<string>()
      for (const l of sheet.lines) {
        const g = l.groupId ?? l.key
        if (seen.has(g)) continue
        seen.add(g)
        const mine = sheet.lines.filter((x) => (x.groupId ?? x.key) === g)
        const names = [...new Set(mine.map((x) => x.title))].join('、')
        items.push({
          name: [l.docNo, l.detail, names].filter(Boolean).join(' · '),
          qty: mine.reduce((t, x) => t + x.qty, 0),
          amountCny: l.groupAmountCny ?? 0,
        })
      }
      // 对账单明细 —— 就是这次勾着认下的那几行, 跟打印出去的对账单一样。
      const statement = cleanStatement(
        [
          ['回厂日期', '外协单号', '工序', '零件', '料号', '数量', '单价', '金额'],
          ...sheet.lines.map((l, i) => {
            const first = i === 0 || sheet.lines[i - 1].groupId !== l.groupId
            return [
              l.date,
              first ? l.docNo : '',
              l.detail,
              l.title,
              l.partNo ?? '',
              String(l.qty),
              typeof l.unitPriceCny === 'number' ? String(l.unitPriceCny) : '',
              typeof l.amountCny === 'number'
                ? String(l.amountCny)
                : first && typeof l.groupAmountCny === 'number'
                  ? String(l.groupAmountCny)
                  : first
                    ? '没定价'
                    : '',
            ]
          }),
        ],
        `${party} ${period} 外协对账单`,
      )
      try {
        const r = await createReconPayRequest(
          {
            statement,
            recon: {
              vendor: party,
              period,
              blockIds: [...want],
              lineCount: sheet.lines.length,
              totalQty: sheet.totalQty,
            },
            items,
          },
          u.name,
          new Date().toISOString(),
          today(),
        )
        revalidatePath('/duizhang')
        revalidatePath('/pay')
        return Response.json(ok({ id: r.id, no: r.no }))
      } catch (e) {
        return err(e instanceof Error ? e.message : '确认不上')
      }
    }

    // 对账单明细 —— 导进来、换一张、去掉 (statement: null)。
    // === 财务 · 食堂 (lib/canteen) — 于海伟记 (canEditCanteen)。 ===
    case 'addCanteenRow': {
      if (!isCanteenPatch(body.input)) return err('bad addCanteenRow args')
      const u = await requireUser()
      if (!canEditCanteen(u)) return err('食堂账由于海伟来记', 403)
      try {
        const row = await addCanteenRow(body.input, u.name)
        revalidatePath('/finance')
        return Response.json(ok({ id: row.id }))
      } catch (e) {
        return err(e instanceof Error ? e.message : '记不上')
      }
    }

    case 'updateCanteenRow': {
      if (!isString(body.id) || !isCanteenPatch(body.patch)) return err('bad updateCanteenRow args')
      const u = await requireUser()
      if (!canEditCanteen(u)) return err('食堂账由于海伟来改', 403)
      await updateCanteenRow(body.id, body.patch, u.name)
      revalidatePath('/finance')
      return Response.json(ok())
    }

    case 'deleteCanteenRow': {
      if (!isString(body.id)) return err('bad deleteCanteenRow args')
      const u = await requireUser()
      if (!canEditCanteen(u)) return err('食堂账由于海伟来删', 403)
      await deleteCanteenRow(body.id)
      revalidatePath('/finance')
      return Response.json(ok())
    }

    // 外协的手工对账单 (lib/vendor-statement) —— 供应商自己做的那张, 导进来摆
    // 在外协对账页上对着看。跟确认同一档人能导、能换、能去掉。
    case 'setVendorStatement': {
      const { vendor, period } = body
      if (!isString(vendor) || !vendor.trim() || !isString(period) || !isMonth(period))
        return err('bad setVendorStatement args')
      const raw = body.statement as Record<string, unknown> | null | undefined
      const statement = raw ? cleanStatement(raw.rows, raw.filename) : undefined
      if (raw && !statement) return err('表格里是空的')
      const u = await requireUser()
      if (!canConfirmDuizhang(u)) return err('手工对账单由商务或财务来导', 403)
      await setVendorStatement(vendor, period, statement, u.name)
      revalidatePath('/duizhang')
      return Response.json(ok())
    }

    case 'setPayStatement': {
      const id = body.payRequestId
      if (!isString(id)) return err('bad setPayStatement args')
      const raw = body.statement as Record<string, unknown> | null | undefined
      const statement = raw ? cleanStatement(raw.rows, raw.filename) : undefined
      if (raw && !statement) return err('表格里是空的')
      const u = await requireUser()
      const r = await getPayRequest(id)
      if (!r) return err('找不到这张付款申请', 404)
      if (r.appliedBy !== u.name && !isPayReviewer(u) && !canSettleAccounts(u))
        return err('只有填的人、审批的人或财务能改', 403)
      try {
        await setPayStatement(id, statement)
      } catch (e) {
        return err(e instanceof Error ? e.message : '存不上')
      }
      revalidatePath('/pay')
      revalidatePath('/hr')
      return Response.json(ok())
    }

    // 对账来的付款申请 —— 待填付款那一步: 收款账户、说明、补金额; 填好提交审核。
    case 'fillPayRequest':
    case 'submitPayRequest': {
      const id = body.payRequestId
      if (!isString(id)) return err(`bad ${body.kind} args`)
      const u = await requireUser()
      const r = await getPayRequest(id)
      if (!r) return err('找不到这张付款申请', 404)
      if (r.appliedBy !== u.name && !isPayReviewer(u) && !canSettleAccounts(u))
        return err('只有确认对账的人、审批的人或财务能填', 403)
      try {
        if (body.kind === 'submitPayRequest') await submitPayRequest(id, new Date().toISOString())
        else {
          const amounts = body.amounts
          if (amounts !== undefined && (!Array.isArray(amounts) || !amounts.every((n) => typeof n === 'number' && Number.isFinite(n))))
            return err('金额要填数字')
          await fillPayRequest(id, {
            payeeAccount: isString(body.payeeAccount) ? body.payeeAccount : undefined,
            note: isString(body.note) ? body.note : undefined,
            amounts: amounts as number[] | undefined,
          })
        }
      } catch (e) {
        return err(e instanceof Error ? e.message : '存不上')
      }
      revalidatePath('/pay')
      revalidatePath('/duizhang')
      return Response.json(ok())
    }

    // 补录 —— 系统上线以前的老账, 没有对账单可审, 财务手动落一张应收 / 应付。
    // 不跟对账单挂钩; 凭证 (老对账单 / 发票照片) 先经 /api/payable-proof 存好,
    // 这里只收我们自己桶里的地址。
    case 'addManualSettle': {
      const { which, party, period, amountCny, dueDate } = body
      if (which !== 'receivable' && which !== 'payable') return err('bad addManualSettle args')
      if (!isString(party) || !party.trim()) return err(which === 'receivable' ? '先填客户' : '先填供应商')
      if (!isString(period) || !isMonth(period)) return err('月份不对')
      if (
        typeof amountCny !== 'number' ||
        !Number.isFinite(amountCny) ||
        amountCny <= 0 ||
        amountCny > 100_000_000
      )
        return err('金额要填一个正数')
      if (!isString(dueDate) || !/^\d{4}-\d{2}-\d{2}$/.test(dueDate)) return err('约定日期不对')
      const u = await requireUser()
      if (!canSettleAccounts(u)) return err('补录要找于海伟或财务', 403)
      const note = isString(body.note) ? body.note.trim().slice(0, 200) : ''
      let proof: { url: string; filename: string; contentType?: string } | undefined
      const pr = body.proof as Record<string, unknown> | undefined
      if (pr && typeof pr === 'object' && isString(pr.url)) {
        if (!pr.url.startsWith('/api/img/finance/payables/proofs/')) return err('凭证地址不对')
        proof = {
          url: pr.url,
          filename: isString(pr.filename) ? pr.filename.slice(0, 120) : '凭证',
          contentType: isString(pr.contentType) ? pr.contentType : undefined,
        }
      }
      const input = {
        period,
        amountCny,
        dueDate,
        manual: { note: note || undefined, proof },
        by: u.name,
        nowIso: new Date().toISOString(),
      }
      const r =
        which === 'receivable'
          ? await createManualReceivable({ customer: party.trim(), ...input })
          : await createManualPayable({ vendor: party.trim(), ...input })
      revalidatePath('/finance')
      return Response.json(ok({ id: r.id, no: r.no }))
    }

    case 'addPayablePayment': {
      const id = body.payableId
      const input = body.input as Record<string, unknown> | undefined
      if (!isString(id) || typeof input !== 'object' || input === null)
        return err('bad addPayablePayment args')
      if (!isString(input.date) || !/^\d{4}-\d{2}-\d{2}$/.test(input.date))
        return err('付款日期不对')
      if (
        typeof input.amountCny !== 'number' ||
        !Number.isFinite(input.amountCny) ||
        input.amountCny <= 0 ||
        input.amountCny > 100_000_000
      )
        return err('付款金额要填一个正数')
      if (input.note !== undefined && !isString(input.note))
        return err('bad addPayablePayment args')
      let proof: { url: string; filename: string; contentType?: string } | undefined
      if (input.proof !== undefined && input.proof !== null) {
        const pr = input.proof as Record<string, unknown>
        if (
          typeof pr !== 'object' ||
          !isString(pr.url) ||
          !pr.url.startsWith('/api/img/finance/payables/proofs/')
        )
          return err('凭证地址不对')
        proof = {
          url: pr.url,
          filename: isString(pr.filename) ? pr.filename.slice(0, 120) : '付款凭证',
          contentType: isString(pr.contentType) ? pr.contentType : undefined,
        }
      }
      const u = await requireUser()
      if (!canSettleAccounts(u)) return err('记付款要找于海伟或财务', 403)
      try {
        await addPayablePayment(
          id,
          {
            date: input.date,
            amountCny: input.amountCny,
            note: isString(input.note) ? input.note : undefined,
            proof,
          },
          u.name,
          new Date().toISOString(),
        )
      } catch (e) {
        return err(e instanceof Error ? e.message : '记不上')
      }
      revalidatePath('/finance')
      revalidatePath('/duizhang')
      return Response.json(ok())
    }

    case 'deletePayablePayment': {
      const id = body.payableId
      const paymentId = body.paymentId
      if (!isString(id) || !isString(paymentId)) return err('bad deletePayablePayment args')
      const u = await requireUser()
      if (!canSettleAccounts(u)) return err('删付款要找于海伟或财务', 403)
      await deletePayablePayment(id, paymentId)
      revalidatePath('/finance')
      revalidatePath('/duizhang')
      return Response.json(ok())
    }

    case 'voidPayable': {
      const id = body.payableId
      if (!isString(id)) return err('bad voidPayable args')
      const u = await requireUser()
      if (!canSettleAccounts(u)) return err('作废应付单要找于海伟或财务', 403)
      try {
        await voidPayable(id, u.name, new Date().toISOString())
      } catch (e) {
        return err(e instanceof Error ? e.message : '作废不了')
      }
      revalidatePath('/finance')
      revalidatePath('/duizhang')
      return Response.json(ok())
    }

    // === 员工借款 — 申请 → 审批 → 放款 → 还款 (lib/loan) ===
    //
    // 人事录申请 (canApplyLoan), 审批是第二双眼睛: 不能批自己录的
    // (canApproveLoan); 批下来转到财务放款、还款 (canSettleAccounts)。每一步的
    // 先后 (没批不能放、没放不能还) 在 lib/loan 里守。
    case 'createLoan': {
      const input = body.input as Record<string, unknown> | undefined
      if (typeof input !== 'object' || input === null) return err('bad createLoan args')
      if (!isString(input.name) || !input.name.trim()) return err('先填借款人')
      if (
        typeof input.amountCny !== 'number' ||
        !Number.isFinite(input.amountCny) ||
        input.amountCny <= 0 ||
        input.amountCny > 10_000_000
      )
        return err('借款金额要填一个正数')
      if (!isString(input.reason) || !input.reason.trim()) return err('写一句借款事由')
      if (
        input.monthlyCny !== undefined &&
        (typeof input.monthlyCny !== 'number' || !Number.isFinite(input.monthlyCny) || input.monthlyCny < 0)
      )
        return err('每月扣回要填数字')
      const u = await requireUser()
      if (!canApplyLoan(u)) return err('借款申请由人事来填', 403)
      const loan = await createLoan(
        {
          name: input.name,
          amountCny: input.amountCny,
          reason: input.reason,
          monthlyCny: typeof input.monthlyCny === 'number' ? input.monthlyCny : undefined,
        },
        u.name,
        new Date().toISOString(),
      )
      revalidatePath('/hr')
      return Response.json(ok({ id: loan.id, no: loan.no }))
    }

    // 付款申请 —— 人事 / 商务填, 商务审核, 老板批, 批了落应付 (lib/pay-request)。
    case 'createPayRequest': {
      const input = body.input as Record<string, unknown> | undefined
      if (typeof input !== 'object' || input === null) return err('bad createPayRequest args')
      const dept = input.dept as PayDept
      if (!(PAY_DEPTS as readonly string[]).includes(dept)) return err('bad createPayRequest args')
      if (!isString(input.payee) || !input.payee.trim()) return err('先填收款方')
      if (!isString(input.category) || !input.category.trim()) return err('选一个付款类别')
      if (!isString(input.subject) || !input.subject.trim()) return err('写一句付款事项')
      if (input.payeeAccount !== undefined && !isString(input.payeeAccount))
        return err('bad createPayRequest args')
      if (input.note !== undefined && !isString(input.note)) return err('bad createPayRequest args')
      const rawItems = Array.isArray(input.items) ? (input.items as Record<string, unknown>[]) : []
      const num = (v: unknown) =>
        typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= 100_000_000 ? v : undefined
      const items = rawItems
        .filter((i) => i && isString(i.name) && i.name.trim())
        .map((i) => {
          const qty = num(i.qty)
          const unitPriceCny = num(i.unitPriceCny)
          return {
            name: (i.name as string).trim(),
            qty,
            unitPriceCny,
            amountCny: payItemAmount({ qty, unitPriceCny, amountCny: num(i.amountCny) }),
          }
        })
      if (items.length === 0) return err('付款清单至少填一项')
      if (!items.some((i) => i.amountCny > 0)) return err('付款清单要有金额')
      const u = await requireUser()
      if (!canFilePayRequest(u, dept))
        return err(dept === '人事' ? '人事的付款申请由人事来填' : '商务的付款申请由商务来填', 403)
      const row = await createPayRequest(
        {
          dept,
          payee: input.payee,
          payeeAccount: isString(input.payeeAccount) ? input.payeeAccount : undefined,
          category: input.category,
          subject: input.subject,
          note: isString(input.note) ? input.note : undefined,
          items,
          statement:
            typeof input.statement === 'object' && input.statement !== null
              ? cleanStatement(
                  (input.statement as Record<string, unknown>).rows,
                  (input.statement as Record<string, unknown>).filename,
                )
              : undefined,
        },
        u.name,
        new Date().toISOString(),
        today(),
      )
      revalidatePath('/pay')
      revalidatePath('/hr')
      return Response.json(ok({ id: row.id, no: row.no }))
    }

    case 'decidePayRequest': {
      const id = body.payRequestId
      const decision = body.decision
      const note = body.note
      if (!isString(id) || (decision !== 'approve' && decision !== 'reject'))
        return err('bad decidePayRequest args')
      if (note !== undefined && note !== null && !isString(note))
        return err('bad decidePayRequest args')
      const u = await requireUser()
      const r = await getPayRequest(id)
      if (!r) return err('找不到这张付款申请', 404)
      const st = payStage(r)
      const boss = canFinalApprovePayRequest(u)
      const reviewer = canReviewPayRequest(u, r.appliedBy)
      let result: { payableNo?: string } = {}
      try {
        if (st === 'review') {
          if (!reviewer)
            return err(
              isPayReviewer(u) ? '自己填的申请要让另一个人来审' : '审核付款要找黄优兰香或于海伟',
              403,
            )
          if (decision === 'reject')
            await rejectPayRequest(id, u.name, isString(note) ? note : undefined, new Date().toISOString())
          else if (boss)
            result = await approvePayRequest(id, u.name, new Date().toISOString(), today())
          else await reviewPayRequest(id, u.name, new Date().toISOString())
        } else if (st === 'boss') {
          if (!boss) return err('这一步等老板批', 403)
          if (decision === 'reject')
            await rejectPayRequest(id, u.name, isString(note) ? note : undefined, new Date().toISOString())
          else result = await approvePayRequest(id, u.name, new Date().toISOString(), today())
        } else if (st === 'fill') {
          return err('这张还没填好付款、提交审核')
        } else {
          return err('这张申请已经有结果了')
        }
      } catch (e) {
        return err(e instanceof Error ? e.message : '审批不上')
      }
      revalidatePath('/pay')
      revalidatePath('/hr')
      revalidatePath('/finance')
      return Response.json(ok(result))
    }

    // 删一张还没批下来的 —— 填的人自己、或者审批的人。
    case 'deletePayRequest': {
      const id = body.payRequestId
      if (!isString(id)) return err('bad deletePayRequest args')
      const u = await requireUser()
      const r = await getPayRequest(id)
      if (!r) return Response.json(ok())
      if (r.appliedBy !== u.name && !isPayReviewer(u))
        return err('只有填的人或审批的人能删', 403)
      try {
        await deletePayRequest(id)
      } catch (e) {
        return err(e instanceof Error ? e.message : '删不了')
      }
      revalidatePath('/pay')
      revalidatePath('/hr')
      return Response.json(ok())
    }

    // 制程返工单 —— 从一张工单里挑出做坏的零件, 开成一张单独的工单: 只为车间
    // 报工和个人产值, 每件按返工报工单价算; 不带金额、不走出货, 不进对账和
    // 财务 (lib/rework-job, 于海伟 2026-10-27)。
    case 'createReworkJob': {
      const sourceJobId = body.sourceJobId
      const parts = body.parts
      if (!isString(sourceJobId) || !Array.isArray(parts) || parts.length === 0)
        return err('先勾要返工的零件')
      type Pick = { componentId: string; qty: number; stages: Stage[]; rate?: number }
      const picks: Pick[] = []
      for (const x of parts as Record<string, unknown>[]) {
        if (!x || !isString(x.componentId)) return err('bad createReworkJob args')
        const qty = typeof x.qty === 'number' && Number.isFinite(x.qty) && x.qty > 0 ? x.qty : 0
        if (!qty) return err('返工件数要填一个正数')
        const stages = Array.isArray(x.stages) ? (x.stages.filter(isStage) as Stage[]).filter((st) => st !== '出货') : []
        if (stages.length === 0) return err('每个零件至少选一道要返工的工序')
        const rate =
          typeof x.rate === 'number' && Number.isFinite(x.rate) && x.rate >= 0 ? x.rate : undefined
        picks.push({ componentId: x.componentId, qty, stages, rate })
      }
      const u = await requireUser()
      if (!canEditPartRoute(u)) return err('制程返工单由商务或工程来开', 403)
      const src = await getJob(sourceJobId)
      if (!src) return err('找不到原工单', 404)
      const byId = new Map(src.components.map((c) => [c.id, c]))
      if (picks.some((p) => !byId.has(p.componentId))) return err('零件对不上，刷新再开')
      const all = await getReworkJobs()
      const n = Object.values(all).filter((r) => r.sourceJobId === src.id).length + 1
      const due = isString(body.dueDate) && /^\d{4}-\d{2}-\d{2}$/.test(body.dueDate) ? body.dueDate : src.dueDate
      const note = isString(body.note) ? body.note.trim() : ''
      const job = await createJob({
        jobNo: `${src.jobNo}-返${n}`,
        customer: src.customer,
        product: `制程返工 · ${src.product || src.jobNo}`,
        dueDate: due,
        notes: note || undefined,
        engineer: src.engineer,
        components: picks.map((p) => {
          const c = byId.get(p.componentId)!
          return {
            name: c.name,
            qty: p.qty,
            material: c.material,
            surfaceTreatment: c.surfaceTreatment,
            notes: c.notes,
            imageUrl: c.imageUrl,
            partNo: c.partNo,
            process: c.process,
          }
        }),
      })
      try {
        // 只走要返工的那几道 —— 不含出货, 所以永远不会有出货单, 进不了对账。
        for (const [i, c] of job.components.entries()) {
          const r = await setPartRoute(job.id, c.id, picks[i].stages, { force: true })
          if (!r.ok) throw new Error('工序设不上')
        }
        await saveReworkJob(job.id, {
          sourceJobId: src.id,
          sourceJobNo: src.jobNo,
          rates: Object.fromEntries(
            picks.flatMap((p, i) => (p.rate !== undefined ? [[`${job.id}:p${i + 1}`, p.rate]] : [])),
          ),
          note: note || undefined,
          by: u.name,
          at: new Date().toISOString(),
        })
        await confirmJob(job.id)
      } catch (e) {
        await deleteJob(job.id).catch(() => undefined)
        return err(e instanceof Error ? e.message : '开不出来')
      }
      revalidatePath('/')
      revalidateJob(src.id)
      return Response.json(ok({ id: job.id, jobNo: job.jobNo }))
    }

    case 'setReworkRate': {
      const jobId = body.jobId
      const componentId = body.componentId
      const rate = body.rate
      if (!isString(jobId) || !isString(componentId) || typeof rate !== 'number' || !Number.isFinite(rate) || rate < 0)
        return err('单价要填数字')
      const u = await requireUser()
      if (!canEditPartRoute(u)) return err('返工报工单价由商务或工程来定', 403)
      try {
        await setReworkRate(jobId, `${jobId}:${componentId}`, rate)
      } catch (e) {
        return err(e instanceof Error ? e.message : '存不上')
      }
      revalidateJob(jobId)
      return Response.json(ok())
    }

    // 人事档案 —— 建档、点住宿: 人事也行 (canUploadHrArchive); 办离职 / 撤销、
    // 整份删掉: 只有老板和于海伟 (canEditHrArchive)。文件的传和删走 /api/hr-archive。
    case 'createArchivePerson':
    case 'updateArchivePerson':
    case 'setArchiveLeft':
    case 'deleteArchivePerson': {
      const u = await requireUser()
      // 离职人事就能办 (于海伟 2026-10-29); 整份删掉只有老板和于海伟。
      const light = body.kind !== 'deleteArchivePerson'
      if (light ? !canUploadHrArchive(u) : !canEditHrArchive(u))
        return err(light ? '人事档案由人事、于海伟或老板来填' : '删档案只有老板和于海伟', 403)
      try {
        if (body.kind === 'createArchivePerson') {
          if (!isString(body.name) || !body.name.trim()) return err('先填姓名')
          const p = await createArchivePerson(
            { name: body.name, dept: isString(body.dept) ? body.dept : undefined },
            u.name,
          )
          revalidatePath('/hr')
          return Response.json(ok({ id: p.id }))
        }
        const id = body.id
        if (!isString(id)) return err(`bad ${body.kind} args`)
        if (body.kind === 'updateArchivePerson') {
          const lodging = body.lodging
          await updateArchivePerson(id, {
            name: isString(body.name) ? body.name : undefined,
            dept: isString(body.dept) ? body.dept : undefined,
            note: isString(body.note) ? body.note : undefined,
            lodging: lodging === '内宿' || lodging === '外宿' ? lodging : lodging === null ? null : undefined,
          })
        } else if (body.kind === 'setArchiveLeft') {
          const date = body.leftAt
          await setArchiveLeft(
            id,
            isString(date) && /^\d{4}-\d{2}-\d{2}$/.test(date) ? date : date === null ? null : today(),
            u.name,
          )
        } else {
          await deleteArchivePerson(id)
        }
      } catch (e) {
        return err(e instanceof Error ? e.message : '办不了')
      }
      revalidatePath('/hr')
      return Response.json(ok())
    }

    // 工具领用 (人事 · 工具) —— 记一笔、删一笔、归还 / 扣款 / 撤回。
    case 'addToolIssue': {
      const i = body.input as Record<string, unknown> | undefined
      if (typeof i !== 'object' || i === null) return err('bad addToolIssue args')
      if (!isString(i.name) || !i.name.trim()) return err('先填领用人')
      if (!isString(i.tool) || !i.tool.trim()) return err('先填工具名称')
      const qty = typeof i.qty === 'number' && Number.isFinite(i.qty) && i.qty > 0 ? i.qty : undefined
      if (!qty) return err('件数要填一个正数')
      if (i.priceCny !== undefined && (typeof i.priceCny !== 'number' || !Number.isFinite(i.priceCny) || i.priceCny < 0))
        return err('单价要填数字')
      const u = await requireUser()
      if (!canManageTools(u)) return err('工具领用由人事来记', 403)
      const row = await addToolIssue(
        {
          name: i.name,
          date: isString(i.date) ? i.date : '',
          tool: i.tool,
          qty,
          priceCny: typeof i.priceCny === 'number' ? i.priceCny : undefined,
          note: isString(i.note) ? i.note : undefined,
        },
        u.name,
        new Date().toISOString(),
      )
      revalidatePath('/hr')
      return Response.json(ok({ id: row.id }))
    }

    case 'deleteToolIssue': {
      const id = body.id
      if (!isString(id)) return err('bad deleteToolIssue args')
      const u = await requireUser()
      if (!canManageTools(u)) return err('工具领用由人事来记', 403)
      try {
        await deleteToolIssue(id)
      } catch (e) {
        return err(e instanceof Error ? e.message : '删不了')
      }
      revalidatePath('/hr')
      return Response.json(ok())
    }

    case 'settleToolIssues': {
      const items = body.items
      if (
        !Array.isArray(items) ||
        items.length === 0 ||
        !items.every(
          (x) =>
            typeof x === 'object' &&
            x !== null &&
            isString((x as Record<string, unknown>).id) &&
            ['return', 'deduct', 'reopen'].includes((x as Record<string, unknown>).action as string),
        )
      )
        return err('bad settleToolIssues args')
      const u = await requireUser()
      if (!canManageTools(u)) return err('工具领用由人事来记', 403)
      try {
        await settleToolIssues(
          (items as Record<string, unknown>[]).map((x) => ({
            id: x.id as string,
            action: x.action as 'return' | 'deduct' | 'reopen',
            priceCny: typeof x.priceCny === 'number' && Number.isFinite(x.priceCny) ? x.priceCny : undefined,
          })),
          u.name,
          today(),
        )
      } catch (e) {
        return err(e instanceof Error ? e.message : '办不了')
      }
      revalidatePath('/hr')
      revalidatePath('/finance')
      return Response.json(ok())
    }

    case 'setLoanNote': {
      const id = body.loanId
      const note = body.note
      if (!isString(id) || !isString(note)) return err('bad setLoanNote args')
      const u = await requireUser()
      if (!canApplyLoan(u) && !canSettleAccounts(u)) return err('无权改借款备注', 403)
      try {
        await setLoanNote(id, note)
      } catch (e) {
        return err(e instanceof Error ? e.message : '存不上')
      }
      revalidatePath('/finance')
      revalidatePath('/hr')
      return Response.json(ok())
    }

    case 'decideLoan': {
      const id = body.loanId
      const decision = body.decision
      const note = body.note
      if (!isString(id) || (decision !== 'approved' && decision !== 'rejected'))
        return err('bad decideLoan args')
      if (note !== undefined && note !== null && !isString(note)) return err('bad decideLoan args')
      const u = await requireUser()
      const loan = await getLoan(id)
      if (!loan) return err('找不到这笔借款', 404)
      if (!canApproveLoan(u, loan.appliedBy)) {
        return err(
          canSettleAccounts(u) ? '自己录的借款要让另一个人来批' : '审批借款要找于海伟或财务',
          403,
        )
      }
      try {
        await decideLoan(id, decision, u.name, new Date().toISOString(), isString(note) ? note : undefined)
      } catch (e) {
        return err(e instanceof Error ? e.message : '审批不上')
      }
      revalidatePath('/finance')
      revalidatePath('/hr')
      return Response.json(ok())
    }

    case 'payOutLoan': {
      const id = body.loanId
      const date = body.date
      if (!isString(id) || !isString(date) || !/^\d{4}-\d{2}-\d{2}$/.test(date))
        return err('bad payOutLoan args')
      const u = await requireUser()
      if (!canSettleAccounts(u)) return err('放款要找于海伟或财务', 403)
      try {
        await payOutLoan(id, date, u.name)
      } catch (e) {
        return err(e instanceof Error ? e.message : '放不了')
      }
      revalidatePath('/finance')
      return Response.json(ok())
    }

    // 点错了往回退 —— 撤销放款 (回到待放款)、退回重审 (回到待审批)。先后关系
    // 在 lib/loan 里守: 记过还款的撤不了放款, 放了款的退不了审批。
    case 'undoPayOutLoan':
    case 'reopenLoan': {
      const id = body.loanId
      if (!isString(id)) return err('bad loan args')
      const u = await requireUser()
      if (!canSettleAccounts(u)) return err('要找于海伟或财务', 403)
      try {
        if (body.kind === 'undoPayOutLoan') await undoPayOutLoan(id)
        else await reopenLoan(id)
      } catch (e) {
        return err(e instanceof Error ? e.message : '退不回去')
      }
      revalidatePath('/finance')
      revalidatePath('/hr')
      return Response.json(ok())
    }

    case 'addLoanRepayment': {
      const id = body.loanId
      const input = body.input as Record<string, unknown> | undefined
      if (!isString(id) || typeof input !== 'object' || input === null)
        return err('bad addLoanRepayment args')
      if (!isString(input.date) || !/^\d{4}-\d{2}-\d{2}$/.test(input.date))
        return err('还款日期不对')
      if (
        typeof input.amountCny !== 'number' ||
        !Number.isFinite(input.amountCny) ||
        input.amountCny <= 0 ||
        input.amountCny > 10_000_000
      )
        return err('还款金额要填一个正数')
      if (input.method !== '工资扣回' && input.method !== '现金') return err('选一下还款方式')
      if (input.note !== undefined && !isString(input.note)) return err('bad addLoanRepayment args')
      const u = await requireUser()
      if (!canSettleAccounts(u)) return err('记还款要找于海伟或财务', 403)
      try {
        await addLoanRepayment(
          id,
          {
            date: input.date,
            amountCny: input.amountCny,
            method: input.method,
            note: isString(input.note) ? input.note : undefined,
          },
          u.name,
          new Date().toISOString(),
        )
      } catch (e) {
        return err(e instanceof Error ? e.message : '记不上')
      }
      revalidatePath('/finance')
      return Response.json(ok())
    }

    case 'deleteLoanRepayment': {
      const id = body.loanId
      const repaymentId = body.repaymentId
      if (!isString(id) || !isString(repaymentId)) return err('bad deleteLoanRepayment args')
      const u = await requireUser()
      if (!canSettleAccounts(u)) return err('删还款要找于海伟或财务', 403)
      await deleteLoanRepayment(id, repaymentId)
      revalidatePath('/finance')
      return Response.json(ok())
    }

    // 删一张借支单 —— 传走 /api/loan-slip。放款以后不给删 (那张纸是凭据),
    // 在 lib/loan 里守。
    case 'deleteLoanSlip': {
      const id = body.loanId
      const slipId = body.slipId
      if (!isString(id) || !isString(slipId)) return err('bad deleteLoanSlip args')
      const u = await requireUser()
      if (!(canApplyLoan(u) || canSeeExpenses(u))) return err('删支单要找人事或财务', 403)
      try {
        await deleteLoanSlip(id, slipId)
      } catch (e) {
        return err(e instanceof Error ? e.message : '删不掉')
      }
      revalidatePath('/hr')
      revalidatePath('/finance')
      return Response.json(ok())
    }

    case 'withdrawLoan': {
      const id = body.loanId
      if (!isString(id)) return err('bad withdrawLoan args')
      const u = await requireUser()
      if (!canApplyLoan(u)) return err('撤回借款申请要找人事', 403)
      try {
        await withdrawLoan(id)
      } catch (e) {
        return err(e instanceof Error ? e.message : '撤不了')
      }
      revalidatePath('/finance')
      revalidatePath('/hr')
      return Response.json(ok())
    }

    case 'addReceivablePayment': {
      const id = body.receivableId
      const input = body.input as Record<string, unknown> | undefined
      if (!isString(id) || typeof input !== 'object' || input === null)
        return err('bad addReceivablePayment args')
      if (!isString(input.date) || !/^\d{4}-\d{2}-\d{2}$/.test(input.date))
        return err('回款日期不对')
      if (
        typeof input.amountCny !== 'number' ||
        !Number.isFinite(input.amountCny) ||
        input.amountCny <= 0 ||
        input.amountCny > 100_000_000
      )
        return err('回款金额要填一个正数')
      if (input.note !== undefined && !isString(input.note))
        return err('bad addReceivablePayment args')
      // 收款凭证 —— 跟应付同一个上传口 (/api/payable-proof), 同一个存放处。
      let rProof: { url: string; filename: string; contentType?: string } | undefined
      if (input.proof !== undefined && input.proof !== null) {
        const pr = input.proof as Record<string, unknown>
        if (
          typeof pr !== 'object' ||
          !isString(pr.url) ||
          !pr.url.startsWith('/api/img/finance/payables/proofs/')
        )
          return err('凭证地址不对')
        rProof = {
          url: pr.url,
          filename: isString(pr.filename) ? pr.filename.slice(0, 120) : '收款凭证',
          contentType: isString(pr.contentType) ? pr.contentType : undefined,
        }
      }
      const u = await requireUser()
      if (!canSettleAccounts(u)) return err('记回款要找于海伟或财务', 403)
      try {
        await addReceivablePayment(
          id,
          {
            date: input.date,
            amountCny: input.amountCny,
            note: isString(input.note) ? input.note : undefined,
            proof: rProof,
          },
          u.name,
          new Date().toISOString(),
        )
      } catch (e) {
        return err(e instanceof Error ? e.message : '记不上')
      }
      revalidatePath('/finance')
      revalidatePath('/duizhang')
      return Response.json(ok())
    }

    case 'deleteReceivablePayment': {
      const id = body.receivableId
      const paymentId = body.paymentId
      if (!isString(id) || !isString(paymentId))
        return err('bad deleteReceivablePayment args')
      const u = await requireUser()
      if (!canSettleAccounts(u)) return err('删回款要找于海伟或财务', 403)
      await deleteReceivablePayment(id, paymentId)
      revalidatePath('/finance')
      revalidatePath('/duizhang')
      return Response.json(ok())
    }

    // 恢复作废的应收单 (lib/receivable restoreReceivable) —— 跟作废同一档。
    case 'restoreReceivable': {
      const id = body.receivableId
      if (!isString(id)) return err('bad restoreReceivable args')
      const u = await requireUser()
      if (!canSettleAccounts(u)) return err('恢复应收单要找于海伟或财务', 403)
      try {
        await restoreReceivable(id)
      } catch (e) {
        return err(e instanceof Error ? e.message : '恢复不了')
      }
      revalidatePath('/finance')
      revalidatePath('/duizhang')
      return Response.json(ok())
    }

    case 'voidReceivable': {
      const id = body.receivableId
      if (!isString(id)) return err('bad voidReceivable args')
      const u = await requireUser()
      if (!canSettleAccounts(u)) return err('作废应收单要找于海伟或财务', 403)
      try {
        await voidReceivable(id, u.name, new Date().toISOString())
      } catch (e) {
        return err(e instanceof Error ? e.message : '作废不了')
      }
      revalidatePath('/finance')
      revalidatePath('/duizhang')
      return Response.json(ok())
    }

    // === 物料库 (procurement product catalog) — anyone signed in can write ===
    case 'createProcurementProduct': {
      const input = body.input
      if (!isValidProcurementProductInput(input))
        return err('bad createProcurementProduct args')
      const u = await requireUser()
      const product = await createProcurementProduct(input, u.name)
      revalidatePath('/procurement')
      return Response.json(ok({ product }))
    }

    case 'updateProcurementProduct': {
      const productId = body.productId
      const patch = body.patch
      if (!isString(productId) || !isValidProcurementProductPatch(patch))
        return err('bad updateProcurementProduct args')
      await requireUser()
      await updateProcurementProduct(productId, patch)
      revalidatePath('/procurement')
      return Response.json(ok())
    }

    case 'deleteProcurementProduct': {
      const productId = body.productId
      if (!isString(productId)) return err('bad deleteProcurementProduct args')
      const u = await requireUser()
      if (!canDeleteProcurement(u)) return err('删物料要找于海伟', 403)
      await deleteProcurementProduct(productId)
      revalidatePath('/procurement')
      return Response.json(ok())
    }

    // === 出厂检验报告 — whole-document upsert from the editable print page.
    // 质量/检验 stations fill it; 工程 + commerce can correct it.
    case 'upsertInspectionReport': {
      const jobId = body.jobId
      const componentId = body.componentId
      const patch = body.patch
      if (
        !isString(jobId) ||
        !isString(componentId) ||
        typeof patch !== 'object' ||
        patch === null
      )
        return err('bad upsertInspectionReport args')
      const p = patch as Record<string, unknown>
      if (p.dims !== undefined && (!Array.isArray(p.dims) || !p.dims.every(isDimRow) || p.dims.length > 60))
        return err('bad dims')
      if (
        p.processChecks !== undefined &&
        (!Array.isArray(p.processChecks) || !p.processChecks.every(isString))
      )
        return err('bad processChecks')
      for (const f of ['performance', 'appearance', 'packaging']) {
        const v = p[f]
        if (v === undefined) continue
        if (typeof v !== 'object' || v === null) return err(`bad ${f}`)
        for (const val of Object.values(v as Record<string, unknown>)) {
          if (typeof val !== 'string') return err(`bad ${f}`)
        }
      }
      for (const f of [
        'reportNo',
        'inspectMethod',
        'disposition',
        'customerPlan',
        'finalVerdict',
        'evaluation',
        'confirmer',
        'inspector',
        'approver',
        'inspectedAt',
      ]) {
        if (!isOptString(p[f])) return err(`bad ${f}`)
      }
      const u = await requireUser()
      const allowed =
        u.role === 'commerce' ||
        u.defaultStage === '工程' ||
        u.defaultStage === '检验' ||
        u.defaultStage === '质量'
      if (!allowed) return err('forbidden', 403)
      await upsertInspectionReport(
        jobId,
        componentId,
        patch as InspectionReportPatch,
        u.name,
      )
      revalidatePath(`/jobs/${jobId}/print/inspection/${componentId}`)
      return Response.json(ok())
    }

    // === 支出台账 (expense ledger) — boss + designated finance users only.
    // Payroll rows carry per-person salaries; the gate matches the page
    // (canSeeExpenses), returning 403 rather than redirecting. ===
    case 'createExpense': {
      const input = body.input
      if (!isValidExpenseInput(input)) return err('bad createExpense args')
      const u = await requireUser()
      if (!canSeeExpenses(u)) return err('forbidden', 403)
      const id = await createExpense(input, u.name)
      revalidatePath('/finance')
      return Response.json(ok({ id }))
    }

    case 'createExpenses': {
      const inputs = body.inputs
      // Batch — powers 复制上月工资. Capped: a payroll run is dozens of rows,
      // never hundreds; anything bigger is a client bug.
      if (!Array.isArray(inputs) || inputs.length === 0 || inputs.length > 50)
        return err('bad createExpenses args')
      if (!inputs.every(isValidExpenseInput)) return err('bad createExpenses args')
      const u = await requireUser()
      if (!canSeeExpenses(u)) return err('forbidden', 403)
      const ids = await createExpenses(inputs, u.name)
      revalidatePath('/finance')
      return Response.json(ok({ ids }))
    }

    case 'updateExpense': {
      const expenseId = body.expenseId
      const patch = body.patch
      if (!isString(expenseId) || !isValidExpensePatch(patch))
        return err('bad updateExpense args')
      const u = await requireUser()
      if (!canSeeExpenses(u)) return err('forbidden', 403)
      await updateExpense(expenseId, patch)
      revalidatePath('/finance')
      return Response.json(ok())
    }

    case 'deleteExpense': {
      const expenseId = body.expenseId
      if (!isString(expenseId)) return err('bad deleteExpense args')
      const u = await requireUser()
      if (!canSeeExpenses(u)) return err('forbidden', 403)
      await deleteExpense(expenseId)
      revalidatePath('/finance')
      return Response.json(ok())
    }

    // === 工资核算 / 发放 — same gate as 支出 (canSeeExpenses): these carry
    // every person's pay. The 制度 and the 月薪名册 are shop-wide standing
    // numbers; 加班/奖罚 are per person per month; 发放 is the one write that
    // touches money, and it recomputes the whole run server-side rather than
    // trusting an amount off the wire. ===
    case 'setPayrollRule': {
      const key = body.key
      const value = body.value
      if (!isRuleKey(key)) return err('bad setPayrollRule args')
      if (!isValidRuleValue(key, value)) return err('这个数超出范围了')
      const u = await requireUser()
      if (!canSeeExpenses(u)) return err('forbidden', 403)
      await setPayrollRule(key, value as number)
      revalidatePath('/finance')
      return Response.json(ok())
    }

    // 每天工时 — one number per 部门 (商务 10, 车间 11, 操机 12, 人事/采购 8).
    case 'setPayrollDeptHours': {
      const dept = body.dept
      const hours = body.hours
      if (!isString(dept)) return err('bad setPayrollDeptHours args')
      if (!isValidDeptHours(hours)) return err('一天只能是 1 到 16 小时')
      const u = await requireUser()
      if (!canSeeExpenses(u)) return err('forbidden', 403)
      const hoursRules = await getPayrollRules()
      if (!allDepartments(hoursRules).includes(dept) && dept !== NO_DEPARTMENT)
        return err('没有这个部门')
      await setPayrollDeptHours(dept, hours)
      revalidatePath('/finance')
      return Response.json(ok())
    }

    // 改名 —— 名字录错了。只动名册和未发放月份; 发过的工资条上那个名字是发
    // 钱的凭据, 事后不该被改掉。
    case 'renamePayrollPerson': {
      const from = body.from
      const to = body.to
      if (!isString(from) || !isString(to) || !from.trim() || !to.trim())
        return err('bad renamePayrollPerson args')
      const u = await requireUser()
      if (!canSeeExpenses(u)) return err('forbidden', 403)
      const r = await renamePayrollPerson(from, to)
      revalidatePath('/finance')
      return Response.json(ok(r))
    }

    case 'setPayrollBase': {
      const name = body.name
      const monthlyCny = body.monthlyCny
      const dept = body.dept
      if (!isString(name) || !name.trim())
        return err('bad setPayrollBase args')
      if (!isValidMonthlyCny(monthlyCny)) return err('月薪这个数不对')
      const u = await requireUser()
      if (!canSeeExpenses(u)) return err('forbidden', 403)
      // A real move between two 月薪 files a 调薪记录 in the same write.
      const baseRules = await getPayrollRules()
      await setPayrollBase(
        name.trim(),
        monthlyCny,
        isString(dept) && allDepartments(baseRules).includes(dept)
          ? dept
          : NO_DEPARTMENT,
        u.name,
        today(),
      )
      revalidatePath('/finance')
      return Response.json(ok())
    }

    // 客诉异常 — 客户反馈回来的质量问题。跟「质量异常」不同, 这个系统无从
    // 知道, 只能人落笔。直报是全厂的 (谁接到客户电话谁记), 改和删是
    // 工程 / 商务于海伟 那一档 —— 见 lib/auth 的 质量 那一段。
    case 'addComplaint': {
      const input = body.input
      if (typeof input !== 'object' || input === null)
        return err('bad addComplaint args')
      const i = input as Record<string, unknown>
      if (!isString(i.customer) || !i.customer.trim()) return err('先填客户')
      if (!isString(i.reason) || !i.reason.trim()) return err('填一下不良原因')
      if (!isString(i.date) || !/^\d{4}-\d{2}-\d{2}$/.test(i.date))
        return err('bad addComplaint args')
      for (const k of ['outflowReason', 'handling', 'owner', 'action']) {
        if (i[k] !== undefined && !isString(i[k]))
          return err('bad addComplaint args')
      }
      if (i.jobNo !== undefined && !isString(i.jobNo))
        return err('bad addComplaint args')
      const u = await requireUser()
      const complaintId = await addComplaint(
        {
          date: i.date,
          customer: i.customer,
          jobNo: isString(i.jobNo) ? i.jobNo : undefined,
          qty: typeof i.qty === 'number' ? i.qty : 0,
          reason: i.reason,
          outflowReason: isString(i.outflowReason) ? i.outflowReason : '',
          handling: isString(i.handling) ? i.handling : '',
          owner: isString(i.owner) ? i.owner : '',
          action: isString(i.action) ? i.action : '',
          lossCny: typeof i.lossCny === 'number' ? i.lossCny : 0,
        },
        u.name,
        new Date().toISOString(),
      )
      revalidatePath('/quality')
      return Response.json(ok({ complaintId }))
    }

    case 'updateComplaint': {
      const complaintId = body.complaintId
      const patch = body.patch
      if (!isString(complaintId)) return err('bad updateComplaint args')
      if (typeof patch !== 'object' || patch === null)
        return err('bad updateComplaint args')
      const p = patch as Record<string, unknown>
      for (const k of [
        'date',
        'customer',
        'jobNo',
        'reason',
        'outflowReason',
        'handling',
        'owner',
        'action',
        'note',
      ]) {
        if (p[k] !== undefined && !isString(p[k]))
          return err('bad updateComplaint args')
      }
      for (const k of ['qty', 'lossCny']) {
        if (p[k] !== undefined && typeof p[k] !== 'number')
          return err('数量或金额不对')
      }
      const u = await requireUser()
      await updateComplaint(complaintId, p, {
        // 责任人那一格: 程江华、戴棵、潘健、范小唱 填过的也能改 (ownerOnlyEdit)。
        fillBlanksOnly: !canEditQuality(u) && !ownerOnlyEdit(u, p),
        editor: u.name,
      })
      revalidatePath('/quality')
      return Response.json(ok())
    }

    case 'deleteComplaint': {
      const complaintId = body.complaintId
      if (!isString(complaintId)) return err('bad deleteComplaint args')
      const u = await requireUser()
      if (!canEditQuality(u)) return err('删客诉要找工程或于海伟', 403)
      await deleteComplaint(complaintId)
      revalidatePath('/quality')
      return Response.json(ok())
    }

    case 'deleteComplaintPhoto': {
      const complaintId = body.complaintId
      const photoId = body.photoId
      if (!isString(complaintId) || !isString(photoId))
        return err('bad deleteComplaintPhoto args')
      const u = await requireUser()
      if (!canEditQuality(u)) return err('删图要找工程或于海伟', 403)
      await deleteComplaintPhoto(complaintId, photoId)
      revalidatePath('/quality')
      return Response.json(ok())
    }

    // 质量异常的纠正预防措施 — 判定本身还是检验员按出来的, 谁也改不了; 这
    // 里补的是"以后怎么不再犯", 开会定了才有。空的谁都填得上, 改已经写下的
    // 是 工程 / 商务于海伟 那一档。
    case 'setDefectAction': {
      const { partId, stage, action } = body
      if (!isString(partId) || !isString(stage) || !isString(action))
        return err('bad setDefectAction args')
      if (stage !== '检验' && stage !== '质量')
        return err('bad setDefectAction args')
      const u = await requireUser()
      await setDefectAction(
        partId,
        stage,
        action,
        u.name,
        new Date().toISOString(),
        { fillBlanksOnly: !canEditQuality(u) },
      )
      revalidatePath('/quality')
      return Response.json(ok())
    }

    // 制程不良记录 — 生产过程中出的不良, 连着直接/间接责任人和纠正预防措施。
    // 谁发现谁记: 记一条、补一个还空着的格, 有账号的人都可以。改已经填下去的
    // 东西、删一条不是 —— 那一档留给工程和商务于海伟。
    case 'addProcessDefect': {
      const input = body.input
      if (typeof input !== 'object' || input === null)
        return err('bad addProcessDefect args')
      const i = input as Record<string, unknown>
      if (!isString(i.jobNo) || !i.jobNo.trim()) return err('先填工单号')
      if (!isString(i.reason) || !i.reason.trim()) return err('填一下不良原因')
      if (!isString(i.date) || !/^\d{4}-\d{2}-\d{2}$/.test(i.date))
        return err('bad addProcessDefect args')
      for (const k of ['handling', 'owner', 'coOwner', 'action']) {
        if (i[k] !== undefined && !isString(i[k]))
          return err('bad addProcessDefect args')
      }
      const u = await requireUser()
      await addProcessDefect(
        {
          date: i.date,
          jobNo: i.jobNo,
          qty: typeof i.qty === 'number' ? i.qty : 0,
          reason: i.reason,
          handling: isString(i.handling) ? i.handling : '',
          owner: isString(i.owner) ? i.owner : '',
          coOwner: isString(i.coOwner) ? i.coOwner : '',
          action: isString(i.action) ? i.action : '',
        },
        u.name,
        new Date().toISOString(),
      )
      revalidatePath('/quality')
      return Response.json(ok())
    }

    case 'updateProcessDefect': {
      const defectId = body.defectId
      const patch = body.patch
      if (!isString(defectId)) return err('bad updateProcessDefect args')
      if (typeof patch !== 'object' || patch === null)
        return err('bad updateProcessDefect args')
      const p = patch as Record<string, unknown>
      for (const k of [
        'date',
        'jobNo',
        'reason',
        'handling',
        'owner',
        'coOwner',
        'action',
      ]) {
        if (p[k] !== undefined && !isString(p[k]))
          return err('bad updateProcessDefect args')
      }
      if (p.qty !== undefined && typeof p.qty !== 'number')
        return err('数量不对')
      const u = await requireUser()
      await updateProcessDefect(defectId, p, {
        fillBlanksOnly: !canEditQuality(u) && !ownerOnlyEdit(u, p),
      })
      revalidatePath('/quality')
      return Response.json(ok())
    }

    case 'deleteProcessDefect': {
      const defectId = body.defectId
      if (!isString(defectId)) return err('bad deleteProcessDefect args')
      const u = await requireUser()
      if (!canEditQuality(u)) return err('删记录要找工程或于海伟', 403)
      await deleteProcessDefect(defectId)
      revalidatePath('/quality')
      return Response.json(ok())
    }

    // 报废登记 — 跟制程不良同一档: 记一条、补空格谁都行, 改填过的和删是
    // canEditQuality 那一档。填写人员是落笔那一刻的账号, 不从前端收。
    case 'addScrap': {
      const input = body.input
      if (typeof input !== 'object' || input === null) return err('bad addScrap args')
      const i = input as Record<string, unknown>
      if (!isString(i.jobNo) || !i.jobNo.trim()) return err('先填工单号')
      if (!isString(i.date) || !/^\d{4}-\d{2}-\d{2}$/.test(i.date))
        return err('bad addScrap args')
      for (const k of ['reason', 'source', 'dept', 'owner', 'action']) {
        if (i[k] !== undefined && !isString(i[k])) return err('bad addScrap args')
      }
      const u = await requireUser()
      await addScrapRecord(
        {
          date: i.date,
          jobNo: i.jobNo,
          qty: typeof i.qty === 'number' ? i.qty : 0,
          reason: isString(i.reason) ? i.reason : '',
          source: isString(i.source) ? i.source : '',
          dept: isString(i.dept) ? i.dept : '',
          owner: isString(i.owner) ? i.owner : '',
          action: isString(i.action) ? i.action : '',
        },
        u.name,
        new Date().toISOString(),
      )
      revalidatePath('/quality')
      return Response.json(ok())
    }

    case 'updateScrap': {
      const scrapId = body.scrapId
      const patch = body.patch
      if (!isString(scrapId) || typeof patch !== 'object' || patch === null)
        return err('bad updateScrap args')
      const p = patch as Record<string, unknown>
      for (const k of ['date', 'jobNo', 'reason', 'source', 'dept', 'owner', 'action']) {
        if (p[k] !== undefined && !isString(p[k])) return err('bad updateScrap args')
      }
      if (p.qty !== undefined && typeof p.qty !== 'number') return err('数量不对')
      const u = await requireUser()
      await updateScrapRecord(scrapId, p, {
        fillBlanksOnly: !canEditQuality(u) && !ownerOnlyEdit(u, p),
      })
      revalidatePath('/quality')
      return Response.json(ok())
    }

    case 'deleteScrap': {
      const scrapId = body.scrapId
      if (!isString(scrapId)) return err('bad deleteScrap args')
      const u = await requireUser()
      if (!canEditQuality(u)) return err('删记录要找工程或于海伟', 403)
      await deleteScrapRecord(scrapId)
      revalidatePath('/quality')
      return Response.json(ok())
    }

    // 加急费用 (lib/rush-fee) — 跟报废登记同一档: 记一条、补空格谁都行, 改
    // 填过的和删是 canEditQuality 那一档。填写人员是落笔那一刻的账号。
    case 'addRush': {
      const input = body.input
      if (typeof input !== 'object' || input === null) return err('bad addRush args')
      const i = input as Record<string, unknown>
      if (!isString(i.jobNo) || !i.jobNo.trim()) return err('先填订单号')
      if (!isString(i.date) || !/^\d{4}-\d{2}-\d{2}$/.test(i.date)) return err('bad addRush args')
      for (const k of ['reason', 'dept', 'owner', 'cause', 'note']) {
        if (i[k] !== undefined && !isString(i[k])) return err('bad addRush args')
      }
      const u = await requireUser()
      await addRushRecord(
        {
          date: i.date,
          jobNo: i.jobNo,
          qty: typeof i.qty === 'number' ? i.qty : 0,
          amount: typeof i.amount === 'number' ? i.amount : 0,
          reason: isString(i.reason) ? i.reason : '',
          dept: isString(i.dept) ? i.dept : '',
          owner: isString(i.owner) ? i.owner : '',
          cause: isString(i.cause) ? i.cause : '',
          note: isString(i.note) ? i.note : '',
        },
        u.name,
        new Date().toISOString(),
      )
      revalidatePath('/quality')
      return Response.json(ok())
    }

    case 'updateRush': {
      const rushId = body.rushId
      const patch = body.patch
      if (!isString(rushId) || typeof patch !== 'object' || patch === null)
        return err('bad updateRush args')
      const p = patch as Record<string, unknown>
      for (const k of ['date', 'jobNo', 'reason', 'dept', 'owner', 'cause', 'note']) {
        if (p[k] !== undefined && !isString(p[k])) return err('bad updateRush args')
      }
      if (p.qty !== undefined && typeof p.qty !== 'number') return err('数量不对')
      if (p.amount !== undefined && typeof p.amount !== 'number') return err('金额不对')
      const u = await requireUser()
      await updateRushRecord(rushId, p, {
        fillBlanksOnly: !canEditQuality(u) && !ownerOnlyEdit(u, p),
      })
      revalidatePath('/quality')
      return Response.json(ok())
    }

    case 'deleteRush': {
      const rushId = body.rushId
      if (!isString(rushId)) return err('bad deleteRush args')
      const u = await requireUser()
      if (!canEditQuality(u)) return err('删记录要找工程或于海伟', 403)
      await deleteRushRecord(rushId)
      revalidatePath('/quality')
      return Response.json(ok())
    }

    // 文件管理 — 传在 /api/upload-quality-file。补空格谁都行, 改填过的和删
    // 是 canEditQuality 那一档。
    case 'updateQualityFile': {
      const fileId = body.fileId
      const patch = body.patch
      if (!isString(fileId) || typeof patch !== 'object' || patch === null)
        return err('bad updateQualityFile args')
      const p = patch as Record<string, unknown>
      for (const k of ['date', 'title', 'drawing', 'signer']) {
        if (p[k] !== undefined && !isString(p[k])) return err('bad updateQualityFile args')
      }
      const u = await requireUser()
      await updateQualityFile(fileId, p, { fillBlanksOnly: !canEditQuality(u) })
      revalidatePath('/quality')
      return Response.json(ok())
    }

    case 'deleteQualityFile': {
      const fileId = body.fileId
      if (!isString(fileId)) return err('bad deleteQualityFile args')
      const u = await requireUser()
      if (!canEditQuality(u)) return err('删文件要找工程或于海伟', 403)
      await deleteQualityFile(fileId)
      revalidatePath('/quality')
      return Response.json(ok())
    }

    case 'deleteQualityFilePhoto': {
      const fileId = body.fileId
      const photoId = body.photoId
      if (!isString(fileId) || !isString(photoId)) return err('bad deleteQualityFilePhoto args')
      const u = await requireUser()
      if (!canEditQuality(u)) return err('删图要找工程或于海伟', 403)
      await deleteQualityFilePhoto(fileId, photoId)
      revalidatePath('/quality')
      return Response.json(ok())
    }

    // 变更管理 — 客户把要求改了。跟质量那几张表同一档权限: 谁接到通知谁
    // 记 (商务接客户电话、工程收到新图), 空着的格谁都能补, 改已经填下去的和
    // 删是 canEditQuality 那一档。
    case 'addChangeRecord': {
      const input = body.input
      if (typeof input !== 'object' || input === null)
        return err('bad addChangeRecord args')
      const i = input as Record<string, unknown>
      if (!isString(i.customer) || !i.customer.trim()) return err('先填客户')
      if (!isString(i.content) || !i.content.trim()) return err('填一下变更内容')
      if (!isString(i.date) || !/^\d{4}-\d{2}-\d{2}$/.test(i.date))
        return err('bad addChangeRecord args')
      for (const k of ['dept', 'jobNo']) {
        if (i[k] !== undefined && !isString(i[k]))
          return err('bad addChangeRecord args')
      }
      const u = await requireUser()
      const id = await addChangeRecord(
        {
          date: i.date,
          customer: i.customer,
          dept: isString(i.dept) ? i.dept : '',
          jobNo: isString(i.jobNo) ? i.jobNo : '',
          content: i.content,
        },
        u.name,
        new Date().toISOString(),
      )
      revalidatePath('/quality')
      return Response.json(ok({ id }))
    }

    case 'updateChangeRecord': {
      const changeId = body.changeId
      const patch = body.patch
      if (!isString(changeId)) return err('bad updateChangeRecord args')
      if (typeof patch !== 'object' || patch === null)
        return err('bad updateChangeRecord args')
      const p = patch as Record<string, unknown>
      for (const k of ['date', 'customer', 'dept', 'jobNo', 'content']) {
        if (p[k] !== undefined && !isString(p[k]))
          return err('bad updateChangeRecord args')
      }
      const u = await requireUser()
      await updateChangeRecord(changeId, p, {
        fillBlanksOnly: !canEditQuality(u),
      })
      revalidatePath('/quality')
      return Response.json(ok())
    }

    case 'deleteChangeRecord': {
      const changeId = body.changeId
      if (!isString(changeId)) return err('bad deleteChangeRecord args')
      const u = await requireUser()
      if (!canEditQuality(u)) return err('删记录要找质量或于海伟', 403)
      await deleteChangeRecord(changeId)
      revalidatePath('/quality')
      return Response.json(ok())
    }

    case 'deleteChangePhoto': {
      const changeId = body.changeId
      const photoId = body.photoId
      if (!isString(changeId) || !isString(photoId))
        return err('bad deleteChangePhoto args')
      const u = await requireUser()
      if (!canEditQuality(u)) return err('删图要找质量或于海伟', 403)
      await deleteChangePhoto(changeId, photoId)
      revalidatePath('/quality')
      return Response.json(ok())
    }

    // 来料异常 — 供应商送进来的料就不对。跟制程不良同一档权限: 谁碰上谁
    // 记, 空着的格谁都能补, 改已经填下去的和删是 canEditQuality 那一档。
    case 'addIncomingDefect': {
      const input = body.input
      if (typeof input !== 'object' || input === null)
        return err('bad addIncomingDefect args')
      const i = input as Record<string, unknown>
      if (!isString(i.supplier) || !i.supplier.trim()) return err('先填供应商')
      if (!isString(i.reason) || !i.reason.trim()) return err('填一下不良原因')
      if (!isString(i.date) || !/^\d{4}-\d{2}-\d{2}$/.test(i.date))
        return err('bad addIncomingDefect args')
      for (const k of ['docNo', 'item', 'handling']) {
        if (i[k] !== undefined && !isString(i[k]))
          return err('bad addIncomingDefect args')
      }
      const u = await requireUser()
      await addIncomingDefect(
        {
          date: i.date,
          docNo: isString(i.docNo) ? i.docNo : '',
          supplier: i.supplier,
          item: isString(i.item) ? i.item : '',
          qty: typeof i.qty === 'number' ? i.qty : 0,
          reason: i.reason,
          handling: isString(i.handling) ? i.handling : '',
          lossCny: typeof i.lossCny === 'number' ? i.lossCny : 0,
        },
        u.name,
        new Date().toISOString(),
      )
      revalidatePath('/quality')
      return Response.json(ok())
    }

    case 'updateIncomingDefect': {
      const defectId = body.defectId
      const patch = body.patch
      if (!isString(defectId)) return err('bad updateIncomingDefect args')
      if (typeof patch !== 'object' || patch === null)
        return err('bad updateIncomingDefect args')
      const p = patch as Record<string, unknown>
      for (const k of [
        'date',
        'docNo',
        'supplier',
        'item',
        'reason',
        'handling',
        'owner',
      ]) {
        if (p[k] !== undefined && !isString(p[k]))
          return err('bad updateIncomingDefect args')
      }
      for (const k of ['qty', 'lossCny']) {
        if (p[k] !== undefined && typeof p[k] !== 'number')
          return err('数量或金额不对')
      }
      const u = await requireUser()
      await updateIncomingDefect(defectId, p, {
        fillBlanksOnly: !canEditQuality(u) && !ownerOnlyEdit(u, p),
      })
      revalidatePath('/quality')
      return Response.json(ok())
    }

    case 'deleteIncomingDefect': {
      const defectId = body.defectId
      if (!isString(defectId)) return err('bad deleteIncomingDefect args')
      const u = await requireUser()
      if (!canEditQuality(u)) return err('删记录要找质量或于海伟', 403)
      await deleteIncomingDefect(defectId)
      revalidatePath('/quality')
      return Response.json(ok())
    }

    // 改善建议 — 质量模块唯一一张不是记问题的表。提报对全厂的账号开着: 看
    // 得见问题的是站在机床边上的那个人。改已经填下去的、删一条是工程和商务
    // 于海伟那一档。
    case 'addImprovement': {
      const input = body.input
      if (typeof input !== 'object' || input === null)
        return err('bad addImprovement args')
      const i = input as Record<string, unknown>
      if (!isString(i.reporter) || !i.reporter.trim()) return err('先填提报人')
      if (!isString(i.suggestion) || !i.suggestion.trim())
        return err('写一下改善建议')
      if (!isString(i.date) || !/^\d{4}-\d{2}-\d{2}$/.test(i.date))
        return err('bad addImprovement args')
      for (const k of ['dept', 'before', 'after', 'impact', 'note']) {
        if (i[k] !== undefined && !isString(i[k]))
          return err('bad addImprovement args')
      }
      const u = await requireUser()
      await addImprovement(
        {
          date: i.date,
          reporter: i.reporter,
          dept: isString(i.dept) ? i.dept : '',
          suggestion: i.suggestion,
          before: isString(i.before) ? i.before : '',
          after: isString(i.after) ? i.after : '',
          impact: isString(i.impact) ? i.impact : '',
          note: isString(i.note) ? i.note : '',
        },
        u.name,
        new Date().toISOString(),
      )
      revalidatePath('/quality')
      return Response.json(ok())
    }

    case 'updateImprovement': {
      const improvementId = body.improvementId
      const patch = body.patch
      if (!isString(improvementId)) return err('bad updateImprovement args')
      if (typeof patch !== 'object' || patch === null)
        return err('bad updateImprovement args')
      const p = patch as Record<string, unknown>
      for (const k of [
        'date',
        'reporter',
        'dept',
        'suggestion',
        'before',
        'after',
        'impact',
        'note',
      ]) {
        if (p[k] !== undefined && !isString(p[k]))
          return err('bad updateImprovement args')
      }
      const u = await requireUser()
      await updateImprovement(improvementId, p, {
        fillBlanksOnly: !canEditQuality(u),
      })
      revalidatePath('/quality')
      return Response.json(ok())
    }

    case 'deleteImprovement': {
      const improvementId = body.improvementId
      if (!isString(improvementId)) return err('bad deleteImprovement args')
      const u = await requireUser()
      if (!canEditQuality(u)) return err('删建议要找工程或于海伟', 403)
      await deleteImprovement(improvementId)
      revalidatePath('/quality')
      return Response.json(ok())
    }

    // 报工分工 — 这道工序是两个人以上做的。系统一道工序只认一个人 (按 ✓ 的
    // 那个), 车间半数账号还是共用的, 所以"谁做了几件"只能落笔。记完之后只有
    // 报工统计变: 那一条按件数拆到各人头上 (lib/pulse); 判定、完成时间、板子
    // 上的 ✓ 一个字不动。
    //
    // 门槛跟报这道工序本身一样 (canClickStage) —— 能在这道工序上按 ✓ 的人,
    // 就是知道这活是谁干的那个人。
    // 报工统计上改错 (只开商务于海伟) —— 账号那张表的一条完成: 删 = 退回进
    // 行中, 改 = 换经手人。个人报工那张: 改人 / 改件数 / 删这个人的那一份。
    case 'fixReportFinish': {
      const { jobId, partId, stage, name } = body
      if (!isString(jobId) || !isString(partId) || !isStage(stage))
        return err('bad fixReportFinish args')
      const u = await requireUser()
      if (!canFixReport(u)) return err('改报工记录要找商务于海伟', 403)
      const to = isString(name) ? name.trim().slice(0, 24) : ''
      const done =
        body.action === 'delete'
          ? await revokeStageFinish(jobId, partId, stage)
          : to
            ? await setStageFinishBy(jobId, partId, stage, to)
            : false
      if (!done) return err('这一条已经不是完成状态了，刷新看看')
      await syncShipments(jobId, stage, u.name)
      revalidateStage(jobId, stage)
      revalidatePath('/report')
      return Response.json(ok())
    }

    // 改一条完成的经手金额 (lib/report-value) —— 只开商务于海伟; 清空 = 回到
    // 系统算的。
    case 'setReportValue': {
      const { partId, stage } = body
      if (!isString(partId) || !isStage(stage)) return err('bad setReportValue args')
      const v = body.valueCny
      if (v !== null && (typeof v !== 'number' || !Number.isFinite(v) || v < 0))
        return err('金额不对')
      const u = await requireUser()
      if (!canFixReport(u)) return err('改报工金额要找商务于海伟', 403)
      await setValueEdit(workSplitKey(partId, stage), v as number | null, u.name)
      revalidatePath('/report')
      revalidatePath('/')
      return Response.json(ok())
    }

    case 'fixPersonShare': {
      const { partId, stage, name } = body
      if (!isString(partId) || !isString(stage) || !isString(name))
        return err('bad fixPersonShare args')
      const u = await requireUser()
      if (!canFixReport(u)) return err('改报工记录要找商务于海伟', 403)
      let next: { name: string; qty: number } | null = null
      if (body.action !== 'delete') {
        const to = isString(body.to) ? body.to.trim().slice(0, 24) : ''
        const qty = typeof body.qty === 'number' && Number.isFinite(body.qty) ? body.qty : 0
        if (!to || qty <= 0) return err('姓名和件数都要填')
        next = { name: to, qty }
      }
      if (!(await updatePersonShare(partId, stage, name, next)))
        return err('这一条已经没有了，刷新看看')
      revalidatePath('/report')
      return Response.json(ok())
    }

    case 'setWorkSplit': {
      const { jobId, componentId, stage, shares } = body
      if (!isString(jobId) || !isString(componentId))
        return err('bad setWorkSplit args')
      if (!isString(stage) || !(STAGES as readonly string[]).includes(stage))
        return err('bad setWorkSplit args')
      const clean = normalizeShares(shares)
      // report: 在进行中的格子里分工 = 当场报工 —— 分了几件就算完成几件, 分满
      // 了这一道就完成。件数已经按人记在分工里, 不再记一份给按的账号。
      const report = body.report === true
      const u = report ? await requireOwnStage(stage as Stage) : await requireUser()
      if (!canClickStage(u, stage as Stage))
        return err(`${stage} 不是你的工段`, 403)
      const partId = await resolvePartId(jobId, componentId)
      if (!partId) return err('找不到这个零件')
      // 操机、喷漆: 分工记成个人报工, 账号统计不动。别的工序还是原来那样
      // 按件数拆到各人头上。
      const personal = PICK_WORKER_STAGES.includes(stage as Stage)
      if (personal) {
        await recordPersonOutput(jobId, stage as Stage, u.name, [{ componentId, shares: clean }], true)
      } else {
        await setWorkSplit(partId, stage, clean, u.name, new Date().toISOString())
      }
      const total = clean.reduce((s, x) => s + x.qty, 0)
      if (report && total > 0) {
        // 当场报工: 件数照常记给按的账号 (跟填完成数量一样)。
        const who = reportActor(u, body)
        const moved = await setStageDoneQty(jobId, componentId, stage as Stage, total, who)
        await syncShipments(jobId, stage as Stage, u.name)
        if (moved) {
          await addWorkShare(moved.partId, stage, who, moved.delta, new Date().toISOString())
        }
        revalidateStage(jobId, stage as Stage)
      }
      revalidatePath('/report')
      return Response.json(ok())
    }

    // 仓库 出入库 — 库存是这张表加出来的, 没有第二个地方存"现在有多少"。
    // 记一笔对全厂的账号开着 (东西是当场进出的); 改已经记下的、删一笔是工程
    // 和商务于海伟那一档 —— 悄悄改一笔数, 库存就跟着错, 还看不出是哪天错的。
    case 'addStockMove': {
      const input = body.input
      if (typeof input !== 'object' || input === null)
        return err('bad addStockMove args')
      const i = input as Record<string, unknown>
      if (!isString(i.name) || !i.name.trim()) return err('先填物料名称')
      if (typeof i.qty !== 'number' || !Number.isFinite(i.qty) || i.qty <= 0)
        return err('数量要填一个大于 0 的数')
      if (!isString(i.date) || !/^\d{4}-\d{2}-\d{2}$/.test(i.date))
        return err('bad addStockMove args')
      if (i.moveKind !== 'in' && i.moveKind !== 'out')
        return err('bad addStockMove args')
      for (const k of ['spec', 'note', 'dept', 'taker']) {
        if (i[k] !== undefined && !isString(i[k]))
          return err('bad addStockMove args')
      }
      const u = await requireUser()
      await addStockMove(
        {
          date: i.date,
          name: i.name,
          spec: isString(i.spec) ? i.spec : '',
          kind: i.moveKind,
          qty: i.qty,
          note: isString(i.note) ? i.note : '',
          // 领料车间 / 领料人 — 出库才存, lib/warehouse 里再挡一道。
          dept: isString(i.dept) ? i.dept : '',
          taker: isString(i.taker) ? i.taker : '',
        },
        u.name,
        new Date().toISOString(),
      )
      revalidatePath('/warehouse')
      return Response.json(ok())
    }

    // 原始台账导入 — 一份纸上的/Excel 里的老账一次进来。认列、认日期、把
    // 不认得的行挑出来, 都在浏览器里当着人的面做完了 (app/warehouse/_import),
    // 到这里只剩一批已经成形的记录。门槛比"记一笔"高一档: 一次几百笔进账,
    // 错了不是错一笔, 是整本库存都对不上。
    case 'importStockMoves': {
      const inputs = body.inputs
      if (!Array.isArray(inputs) || inputs.length === 0 || inputs.length > 3000)
        return err('bad importStockMoves args')
      const clean: NewStockMove[] = []
      for (const raw of inputs) {
        if (typeof raw !== 'object' || raw === null) return err('bad importStockMoves args')
        const i = raw as Record<string, unknown>
        if (!isString(i.name) || !i.name.trim()) return err('有一行没有物料名称')
        if (typeof i.qty !== 'number' || !Number.isFinite(i.qty) || i.qty <= 0)
          return err('有一行的数量不是大于 0 的数')
        if (!isString(i.date) || !/^\d{4}-\d{2}-\d{2}$/.test(i.date))
          return err('有一行的日期不对')
        if (i.moveKind !== 'in' && i.moveKind !== 'out')
          return err('有一行分不清进还是出')
        for (const k of ['spec', 'note', 'dept', 'taker']) {
          if (i[k] !== undefined && !isString(i[k]))
            return err('bad importStockMoves args')
        }
        clean.push({
          date: i.date,
          name: i.name,
          spec: isString(i.spec) ? i.spec : '',
          kind: i.moveKind,
          qty: i.qty,
          note: isString(i.note) ? i.note : '',
          dept: isString(i.dept) ? i.dept : '',
          taker: isString(i.taker) ? i.taker : '',
        })
      }
      const u = await requireUser()
      if (!canEditWarehouse(u)) return err('导入原始台账要找采购、工程或于海伟', 403)
      const count = await addStockMoves(clean, u.name, new Date().toISOString())
      revalidatePath('/warehouse')
      return Response.json(ok({ count }))
    }

    case 'updateStockMove': {
      const moveId = body.moveId
      const patch = body.patch
      if (!isString(moveId)) return err('bad updateStockMove args')
      if (typeof patch !== 'object' || patch === null)
        return err('bad updateStockMove args')
      const p = patch as Record<string, unknown>
      for (const k of ['date', 'name', 'spec', 'note', 'dept', 'taker']) {
        if (p[k] !== undefined && !isString(p[k]))
          return err('bad updateStockMove args')
      }
      if (p.kind !== undefined && p.kind !== 'in' && p.kind !== 'out')
        return err('bad updateStockMove args')
      if (
        p.qty !== undefined &&
        (typeof p.qty !== 'number' || !Number.isFinite(p.qty) || p.qty <= 0)
      )
        return err('数量要大于 0')
      const u = await requireUser()
      await updateStockMove(moveId, p, {
        fillBlanksOnly: !canEditWarehouse(u),
      })
      revalidatePath('/warehouse')
      return Response.json(ok())
    }

    case 'deleteStockMove': {
      const moveId = body.moveId
      if (!isString(moveId)) return err('bad deleteStockMove args')
      const u = await requireUser()
      if (!canEditWarehouse(u)) return err('删记录要找采购、工程或于海伟', 403)
      await deleteStockMove(moveId)
      revalidatePath('/warehouse')
      return Response.json(ok())
    }

    // 报价模板 — 那一套费率 (机时费 / 毛利率 / 材料单价 / 表面处理单价 /
    // 喷涂 / 丝印)。能看订单金额的人就是报价的人, 所以门槛跟订单账一档。
    case 'setQuoteScalar': {
      const key = body.key
      const value = body.value
      if (!isScalarRateKey(key)) return err('bad setQuoteScalar args')
      if (!isValidRate(value)) return err('这个数不对')
      const u = await requireUser()
      if (!canSeeOrderLedger(u)) return err('forbidden', 403)
      await setQuoteScalar(key, value as number)
      revalidatePath('/quote')
      return Response.json(ok())
    }

    case 'setQuoteRateItem': {
      const list = body.list
      const index = body.index
      const name = body.name
      const price = body.price
      if (!isRateList(list) || typeof index !== 'number')
        return err('bad setQuoteRateItem args')
      const u = await requireUser()
      if (!canSeeOrderLedger(u)) return err('forbidden', 403)
      // 名字清空 = 删这一行。
      if (name === null || (isString(name) && !name.trim())) {
        await setQuoteRateItem(list, index, null)
      } else {
        if (!isString(name)) return err('bad setQuoteRateItem args')
        if (!isValidRate(price)) return err('单价不对')
        await setQuoteRateItem(list, index, {
          name: name.trim(),
          price: price as number,
        })
      }
      revalidatePath('/quote')
      return Response.json(ok())
    }

    // 住宿登记 — 谁住哪一间。填的是人事采购 (宿舍归她管), 见 canEditDorm。
    case 'addDormEntry': {
      const name = body.name
      const dept = body.dept
      const room = body.room
      const note = body.note
      if (!isString(name) || !name.trim()) return err('先填姓名')
      if (!isString(dept) || !isString(room))
        return err('bad addDormEntry args')
      if (note !== undefined && !isString(note))
        return err('bad addDormEntry args')
      const u = await requireUser()
      if (!canEditDorm(u)) return err('无权登记住宿', 403)
      await addDormEntry(
        { name, dept, room, note },
        u.name,
        new Date().toISOString(),
      )
      revalidatePath('/hr')
      return Response.json(ok())
    }

    case 'updateDormEntry': {
      const entryId = body.entryId
      const patch = body.patch
      if (!isString(entryId)) return err('bad updateDormEntry args')
      if (typeof patch !== 'object' || patch === null)
        return err('bad updateDormEntry args')
      const p = patch as Record<string, unknown>
      for (const k of ['name', 'dept', 'room', 'note']) {
        if (p[k] !== undefined && !isString(p[k]))
          return err('bad updateDormEntry args')
      }
      const u = await requireUser()
      if (!canEditDorm(u)) return err('无权修改住宿登记', 403)
      await updateDormEntry(
        entryId,
        p as { name?: string; dept?: string; room?: string; note?: string },
        u.name,
        new Date().toISOString(),
      )
      revalidatePath('/hr')
      return Response.json(ok())
    }

    case 'deleteDormEntry': {
      const entryId = body.entryId
      if (!isString(entryId)) return err('bad deleteDormEntry args')
      const u = await requireUser()
      if (!canEditDorm(u)) return err('无权删除住宿登记', 403)
      await deleteDormEntry(entryId)
      revalidatePath('/hr')
      return Response.json(ok())
    }

    // 调薪 — filed either way round: editing a 月薪 on the 工资表 files the
    // record (above), or the 调薪 form files the record AND moves the 月薪.
    // One act, so the two can't drift apart.
    case 'addSalaryChange': {
      const name = body.name
      const fromCny = body.fromCny
      const toCny = body.toCny
      const date = body.date
      const reason = body.reason
      if (!isString(name) || !name.trim()) return err('先选一个人')
      if (!isValidMonthlyCny(fromCny) || !isValidMonthlyCny(toCny))
        return err('月薪这个数不对')
      if (fromCny === toCny) return err('调前调后一样，没什么好记的')
      if (!isString(date) || !/^\d{4}-\d{2}-\d{2}$/.test(date))
        return err('bad addSalaryChange args')
      if (reason !== undefined && !isString(reason))
        return err('bad addSalaryChange args')
      const u = await requireUser()
      if (!canSeeExpenses(u)) return err('forbidden', 403)
      // 部门 only matters for somebody the 名册 doesn't have yet — it comes
      // from their own account, same as a 人事 line does.
      const roster = await getActiveUsers()
      const account = roster.find((x) => x.name === name.trim())
      await recordSalaryChange(
        { name: name.trim(), fromCny, toCny, date, reason },
        u.name,
        account ? hrDeptOf(account) : NO_DEPARTMENT,
      )
      revalidatePath('/finance')
      return Response.json(ok())
    }

    // 原因 stays editable after the fact — a line filed from the 工资表 has
    // none until somebody writes one. A line filed by a slip can be deleted.
    case 'setSalaryChangeReason': {
      const changeId = body.changeId
      const reason = body.reason
      if (!isString(changeId) || !isString(reason))
        return err('bad setSalaryChangeReason args')
      const u = await requireUser()
      if (!canSeeExpenses(u)) return err('forbidden', 403)
      await setSalaryChangeReason(changeId, reason)
      revalidatePath('/finance')
      return Response.json(ok())
    }

    case 'deleteSalaryChange': {
      const changeId = body.changeId
      if (!isString(changeId)) return err('bad deleteSalaryChange args')
      const u = await requireUser()
      if (!canSeeExpenses(u)) return err('forbidden', 403)
      await deleteSalaryChange(changeId)
      revalidatePath('/finance')
      return Response.json(ok())
    }

    case 'setPayrollDept': {
      const name = body.name
      const dept = body.dept
      if (!isString(name) || !name.trim())
        return err('bad setPayrollDept args')
      const u = await requireUser()
      if (!canSeeExpenses(u)) return err('forbidden', 403)
      // 认的部门 = 内置那一份 + 厂里自己加的 (存在制度里)。手填了一个还没
      // 有的名字, 就当场把这个部门建出来 —— 厂里的组织架构是一边用一边长
      // 的, 让人先去别处"新建部门"再回来选, 那一步纯属多余。
      if (!isString(dept)) return err('bad setPayrollDept args')
      const d = dept.trim()
      const rules = await getPayrollRules()
      if (d !== NO_DEPARTMENT && !allDepartments(rules).includes(d)) {
        if (!isValidDeptName(d)) return err('部门名要 1-8 个字')
        await addPayrollDept(d)
      }
      await setPayrollDept(name.trim(), d || NO_DEPARTMENT)
      revalidatePath('/finance')
      return Response.json(ok())
    }

    // 一个部门周六上几个小时 — 操机那几个周六照上满。
    case 'setPayrollDeptSaturdayHours': {
      const dept = body.dept
      const hours = body.hours
      if (!isString(dept)) return err('bad setPayrollDeptSaturdayHours args')
      if (!isValidDeptHours(hours)) return err('一天只能是 1 到 16 小时')
      const u = await requireUser()
      if (!canSeeExpenses(u)) return err('forbidden', 403)
      const satRules = await getPayrollRules()
      if (!allDepartments(satRules).includes(dept) && dept !== NO_DEPARTMENT)
        return err('没有这个部门')
      await setPayrollDeptSaturdayHours(dept, hours)
      revalidatePath('/finance')
      return Response.json(ok())
    }

    // 加一个部门 / 删一个部门 —— 工资这一侧的组织架构财务自己维护。
    case 'addPayrollDept': {
      const dept = body.dept
      if (!isValidDeptName(dept)) return err('部门名要 1-8 个字')
      const u = await requireUser()
      if (!canSeeExpenses(u)) return err('forbidden', 403)
      try {
        await addPayrollDept((dept as string).trim())
      } catch (e) {
        return err(e instanceof Error ? e.message : '加不上')
      }
      revalidatePath('/finance')
      return Response.json(ok())
    }

    case 'removePayrollDept': {
      const dept = body.dept
      if (!isString(dept) || !dept.trim()) return err('bad removePayrollDept args')
      const u = await requireUser()
      if (!canSeeExpenses(u)) return err('forbidden', 403)
      try {
        await removePayrollDept(dept.trim())
      } catch (e) {
        return err(e instanceof Error ? e.message : '删不掉')
      }
      revalidatePath('/finance')
      return Response.json(ok())
    }

    // 导入工资表 —— 姓名 · 部门 · 综合工资 · 房补, 一次一批。人已经在预览
    // 里过过一眼了 (见 /api/payroll-import), 这里只管落库。
    case 'importPayrollBase': {
      const rows = body.rows
      if (!Array.isArray(rows) || rows.length === 0)
        return err('bad importPayrollBase args')
      if (rows.length > 1000) return err('一次最多 1000 行')
      const clean: {
        name: string
        dept?: string
        monthlyCny?: number
        housingAllowanceCny?: number
      }[] = []
      const u = await requireUser()
      if (!canSeeExpenses(u)) return err('forbidden', 403)
      const rules = await getPayrollRules()
      const known = allDepartments(rules)
      const money = (v: unknown): number | undefined =>
        isValidMonthlyCny(v) ? (v as number) : undefined
      for (const r of rows) {
        if (typeof r !== 'object' || r === null) return err('有一行填得不全')
        const o = r as Record<string, unknown>
        if (!isString(o.name) || !o.name.trim()) return err('有一行没有姓名')
        const dept = isString(o.dept) ? o.dept.trim() : ''
        // 表里写了一个还没有的部门, 就当场把这个部门建出来 —— 跟工资表上手
        // 填部门是同一条规矩。
        if (dept && !known.includes(dept) && isValidDeptName(dept)) {
          await addPayrollDept(dept)
          known.push(dept)
        }
        clean.push({
          name: o.name.trim(),
          dept: dept && known.includes(dept) ? dept : undefined,
          monthlyCny: money(o.monthlyCny),
          housingAllowanceCny: isValidPayrollMoney(o.housingAllowanceCny)
            ? (o.housingAllowanceCny as number)
            : undefined,
        })
      }
      const r = await importPayrollBase(clean, u.name, today())
      revalidatePath('/finance')
      return Response.json(ok(r))
    }

    // 房补 —— 跟着人走, 一次定好, 往后每个月都一样。
    case 'setPayrollHousing': {
      const name = body.name
      const cny = body.housingAllowanceCny
      if (!isString(name) || !name.trim())
        return err('bad setPayrollHousing args')
      if (!isValidPayrollMoney(cny)) return err('房补这个数不对')
      const u = await requireUser()
      if (!canSeeExpenses(u)) return err('forbidden', 403)
      try {
        await setPayrollHousing(name.trim(), cny)
      } catch (e) {
        return err(e instanceof Error ? e.message : '改不上')
      }
      revalidatePath('/finance')
      return Response.json(ok())
    }

    // 这个月的工资关不关联考勤 (lib/payroll-store attendanceLinkedFor)。
    // 组员 —— 工位账号写下自己组里有谁, 今日产出那张卡把他们的报工一起算
    // (lib/report-group)。只改自己这个账号的。
    case 'setReportGroup': {
      const members = body.members
      if (!Array.isArray(members) || !members.every(isString))
        return err('bad setReportGroup args')
      const u = await requireUser()
      if (u.role === 'commerce' || stageScopeFor(u) === 'all')
        return err('只有工位账号有组员', 403)
      await setGroupMembers(u.id, members as string[])
      revalidatePath('/')
      return Response.json(ok())
    }

    case 'setPayrollAttendanceLinked': {
      const month = body.month
      const linked = body.linked
      if (!isPayrollMonth(month) || typeof linked !== 'boolean')
        return err('bad setPayrollAttendanceLinked args')
      const u = await requireUser()
      if (!canSeeExpenses(u)) return err('forbidden', 403)
      await setPayrollAttendanceLinked(month, linked)
      revalidatePath('/finance')
      return Response.json(ok())
    }

    case 'setPayrollLine': {
      const month = body.month
      const name = body.name
      const patch = body.patch
      if (!isPayrollMonth(month) || !isString(name) || !name.trim())
        return err('bad setPayrollLine args')
      if (typeof patch !== 'object' || patch === null)
        return err('bad setPayrollLine args')
      const p = patch as Record<string, unknown>
      const line: PayrollLine = {}
      if (p.adjustCny !== undefined) {
        if (!isValidAdjust(p.adjustCny)) return err('奖罚金额不对')
        line.adjustCny = p.adjustCny
      }
      // 工资条上手填的那些钱格子 (餐补/话费/交通/房补/夜班/社保/个税…) —— 一
      // 份清单管住校验, 加一项只改 lib/payroll。
      for (const k of PAYROLL_MONEY_KEYS) {
        const v = p[k]
        if (v === undefined) continue
        if (!isValidPayrollMoney(v)) return err('金额不对')
        line[k] = v
      }
      if (p.note !== undefined) {
        if (!isString(p.note)) return err('bad setPayrollLine args')
        line.note = p.note
      }
      const u = await requireUser()
      if (!canSeeExpenses(u)) return err('forbidden', 403)
      try {
        await setPayrollLine(month, name.trim(), line)
      } catch (e) {
        return err(e instanceof Error ? e.message : '改不上')
      }
      revalidatePath('/finance')
      return Response.json(ok())
    }

    // 发放 — turns the month's 工资条 into 支出台账 rows (类别 工资, 对象 人名)
    // dated the day the cash actually moves, and freezes the run. The expense
    // ids are kept so 撤销 can delete exactly those rows and nothing else.
    case 'payPayroll': {
      const month = body.month
      if (!isPayrollMonth(month)) return err('bad payPayroll args')
      const u = await requireUser()
      if (!canSeeExpenses(u)) return err('forbidden', 403)

      // Same read the 工资 tab renders from — the amount paid is always the
      // amount on screen, 部门工时 and all.
      const { slips, paid: already } = await loadPayroll(month)
      if (already) return err('这个月已经发过了')
      if (slips.length === 0) return err('这个月还没有人定工资')
      if (slips.some((s) => s.netCny < 0))
        return err('有人实发是负数，先用奖罚调平再发放')

      const label = payrollMonthLabel(month)
      const expenseIds = await createExpenses(
        slips.map((s) => ({
          expenseDate: today(),
          category: 'payroll' as const,
          amountCny: s.netCny,
          payee: s.name,
          note: `${label}工资`,
        })),
        u.name,
      )
      const total = payrollTotal(slips)
      const frozen = await markPayrollPaid(month, {
        at: new Date().toISOString(),
        by: u.name,
        total,
        expenseIds,
        slips,
      })
      if (!frozen) {
        // Somebody else paid it out between the read and the write. Undo our
        // rows so the ledger never carries the month twice.
        for (const id of expenseIds) await deleteExpense(id)
        return err('这个月刚刚被发过了')
      }
      // 工资条上的「借款扣回」落成借款的还款 —— 扣完的那笔借款自己关掉。
      await applyPayrollLoanDeductions(
        month,
        slips.map((s) => ({ name: s.name, amountCny: s.loanCny })),
        today(),
        u.name,
        label,
        new Date().toISOString(),
      )
      revalidatePath('/finance')
      return Response.json(ok({ count: slips.length, total }))
    }

    case 'unpayPayroll': {
      const month = body.month
      if (!isPayrollMonth(month)) return err('bad unpayPayroll args')
      const u = await requireUser()
      if (!canSeeExpenses(u)) return err('forbidden', 403)
      const expenseIds = await clearPayrollPaid(month)
      for (const id of expenseIds) await deleteExpense(id)
      // 这个月工资扣回的借款还款一起退回 —— 工资没发, 钱就没扣。
      await revertPayrollLoanDeductions(month)
      revalidatePath('/finance')
      return Response.json(ok({ count: expenseIds.length }))
    }

    // === 笔记 (notes) — per-author scratchpad, 商务 + 工程 (canUseNotes).
    // Rows are only ever born with real text: the board keeps drafts local
    // until the first non-whitespace commit, and the gate here re-enforces
    // it — an empty note is a draft, not a row. All three ops scope to the
    // caller's own notes. ===
    case 'createNote': {
      const text = body.body
      if (!isString(text) || !text.trim()) return err('bad createNote args')
      const u = await requireUser()
      if (!canUseNotes(u)) return err('forbidden', 403)
      const id = await createNote(u.id, text)
      revalidatePath('/notes')
      return Response.json(ok({ id }))
    }

    case 'updateNote': {
      const noteId = body.noteId
      const text = body.body
      if (!isString(noteId) || !isString(text)) return err('bad updateNote args')
      const u = await requireUser()
      if (!canUseNotes(u)) return err('forbidden', 403)
      await updateNote(noteId, text, u.id)
      revalidatePath('/notes')
      return Response.json(ok())
    }

    case 'deleteNote': {
      const noteId = body.noteId
      if (!isString(noteId)) return err('bad deleteNote args')
      const u = await requireUser()
      if (!canUseNotes(u)) return err('forbidden', 403)
      await deleteNote(noteId, u.id)
      revalidatePath('/notes')
      return Response.json(ok())
    }

    // === 计划 (lib/plan) — 商务、工程, 加上编程的程江华 (canEditPlan)。每一格都手填。 ===
    case 'addPlanRow': {
      const input = body.input
      if (typeof input !== 'object' || input === null) return err('bad addPlanRow args')
      const i = input as Record<string, unknown>
      if (!isPlanStage(i.stage)) return err('bad addPlanRow args')
      const p = planPatchOf(i)
      if (!p) return err('bad addPlanRow args')
      if (!p.jobNo?.trim()) return err('先填工单号')
      // 工程排的那一行 (engKey = jobId:工序): 第一次改才存; dismiss = 删掉它。
      const engKey = isString(i.engKey) && /^[^:]+:.+$/.test(i.engKey) ? i.engKey : undefined
      const u = await requireUser()
      if (!canEditPlan(u)) return err('计划由商务、工程和程江华来排', 403)
      const row = await addPlanRow(
        { ...p, stage: i.stage, engKey, engFollow: i.engFollow === false ? false : undefined },
        u.name,
        new Date().toISOString(),
      )
      if (engKey && i.dismiss === true) await deletePlanRow(row.id)
      revalidatePath('/plan')
      return Response.json(ok({ row }))
    }

    case 'updatePlanRow': {
      const rowId = body.rowId
      const patch = body.patch
      if (!isString(rowId) || typeof patch !== 'object' || patch === null)
        return err('bad updatePlanRow args')
      const p = planPatchOf(patch as Record<string, unknown>)
      if (!p) return err('bad updatePlanRow args')
      const u = await requireUser()
      if (!canEditPlan(u)) return err('计划由商务、工程和程江华来排', 403)
      await updatePlanRow(rowId, p)
      revalidatePath('/plan')
      return Response.json(ok())
    }

    case 'deletePlanRow': {
      const rowId = body.rowId
      if (!isString(rowId)) return err('bad deletePlanRow args')
      const u = await requireUser()
      if (!canEditPlan(u)) return err('计划由商务、工程和程江华来排', 403)
      await deletePlanRow(rowId)
      revalidatePath('/plan')
      return Response.json(ok())
    }

    // === 工单分析沟通确认单 (lib/comm-order) — 工程、商务填, 一个工号一张。 ===
    case 'commOrderAddRow': {
      const jobNo = body.jobNo
      if (!isString(jobNo) || !jobNo.trim()) return err('先填工单号')
      const u = await requireUser()
      if (!canWriteCommSheet(u)) return err('沟通确认单由工程或商务填', 403)
      const sheet = await addCommOrderRows(jobNo, [{ images: [], reqImages: [] }], u.name)
      revalidatePath('/comm')
      return Response.json(ok({ sheet }))
    }

    case 'commOrderUpdateRow': {
      const { jobNo, rowId, field, text } = body
      if (!isString(jobNo) || !isString(rowId) || !isCommOrderTextField(field) || !isString(text))
        return err('bad commOrderUpdateRow args')
      const u = await requireUser()
      if (!canWriteCommSheet(u)) return err('沟通确认单由工程或商务填', 403)
      const sheet = await updateCommOrderRow(jobNo, rowId, field, text, u.name)
      revalidatePath('/comm')
      return Response.json(ok({ sheet }))
    }

    case 'commOrderSetDue': {
      const { jobNo, dueDate } = body
      if (!isString(jobNo) || !jobNo.trim() || !isString(dueDate)) return err('bad commOrderSetDue args')
      const u = await requireUser()
      if (!canWriteCommSheet(u)) return err('沟通确认单由工程或商务填', 403)
      const sheet = await setCommOrderDueDate(jobNo, dueDate, u.name)
      revalidatePath('/comm')
      return Response.json(ok({ sheet }))
    }

    case 'commOrderDeleteRow': {
      const { jobNo, rowId } = body
      if (!isString(jobNo) || !isString(rowId)) return err('bad commOrderDeleteRow args')
      const u = await requireUser()
      if (!canWriteCommSheet(u)) return err('沟通确认单由工程或商务改', 403)
      const sheet = await deleteCommOrderRow(jobNo, rowId, u.name)
      revalidatePath('/comm')
      return Response.json(ok({ sheet }))
    }

    case 'commOrderDeleteImage': {
      const { jobNo, rowId, field, imageId } = body
      if (!isString(jobNo) || !isString(rowId) || !isCommOrderImageField(field) || !isString(imageId))
        return err('bad commOrderDeleteImage args')
      const u = await requireUser()
      if (!canWriteCommSheet(u)) return err('沟通确认单由工程或商务改', 403)
      const sheet = await deleteCommOrderImage(jobNo, rowId, field, imageId, u.name)
      revalidatePath('/comm')
      return Response.json(ok({ sheet }))
    }

    // 出差沟通确认 —— 同一张沟通单下面的另一张表, 同一档人能改。
    case 'commTripAdd': {
      const { jobNo, init } = body
      if (!isString(jobNo) || !jobNo.trim()) return err('先填工单号')
      const u = await requireUser()
      if (!canWriteCommSheet(u)) return err('沟通确认单由工程或商务填', 403)
      const raw = (typeof init === 'object' && init !== null ? init : {}) as Record<string, unknown>
      const clean: Partial<Record<(typeof COMM_TRIP_TEXT_FIELDS)[number], string>> = {}
      for (const f of COMM_TRIP_TEXT_FIELDS) if (isString(raw[f])) clean[f] = raw[f] as string
      const sheet = await addCommTripRow(jobNo, clean, u.name)
      revalidatePath('/comm')
      return Response.json(ok({ sheet }))
    }

    case 'commTripUpdate': {
      const { jobNo, rowId, field, text } = body
      if (!isString(jobNo) || !isString(rowId) || !isCommTripTextField(field) || !isString(text))
        return err('bad commTripUpdate args')
      const u = await requireUser()
      if (!canWriteCommSheet(u)) return err('沟通确认单由工程或商务填', 403)
      const sheet = await updateCommTripRow(jobNo, rowId, field, text, u.name)
      revalidatePath('/comm')
      return Response.json(ok({ sheet }))
    }

    case 'commTripDelete': {
      const { jobNo, rowId } = body
      if (!isString(jobNo) || !isString(rowId)) return err('bad commTripDelete args')
      const u = await requireUser()
      if (!canWriteCommSheet(u)) return err('沟通确认单由工程或商务改', 403)
      const sheet = await deleteCommTripRow(jobNo, rowId, u.name)
      revalidatePath('/comm')
      return Response.json(ok({ sheet }))
    }

    case 'commTripDeleteImage': {
      const { jobNo, rowId, imageId } = body
      // 老页面没带 field 的, 删的是现场图。
      const field = body.field ?? 'images'
      if (!isString(jobNo) || !isString(rowId) || !isString(imageId) || !isCommTripImageField(field))
        return err('bad commTripDeleteImage args')
      const u = await requireUser()
      if (!canWriteCommSheet(u)) return err('沟通确认单由工程或商务改', 403)
      const sheet = await deleteCommTripImage(jobNo, rowId, field, imageId, u.name)
      revalidatePath('/comm')
      return Response.json(ok({ sheet }))
    }

    // === 重点 (daily focus list) — same gate as the /daily page (现场 view:
    // commerce + 工程 head). Floor workers neither see nor write it. ===
    case 'createDailyFocus': {
      const input = body.input
      if (!isValidDailyFocusInput(input)) return err('bad createDailyFocus args')
      const u = await requireUser()
      if (!canSeeFactoryPulse(u)) return err('forbidden', 403)
      const id = await createDailyFocusItem(input, u.name)
      revalidatePath('/daily')
      return Response.json(ok({ id }))
    }

    case 'updateDailyFocus': {
      const itemId = body.itemId
      const patch = body.patch
      if (!isString(itemId) || !isValidDailyFocusPatch(patch))
        return err('bad updateDailyFocus args')
      const u = await requireUser()
      if (!canSeeFactoryPulse(u)) return err('forbidden', 403)
      await updateDailyFocusItem(itemId, patch)
      revalidatePath('/daily')
      return Response.json(ok())
    }

    case 'deleteDailyFocus': {
      const itemId = body.itemId
      if (!isString(itemId)) return err('bad deleteDailyFocus args')
      const u = await requireUser()
      if (!canSeeFactoryPulse(u)) return err('forbidden', 403)
      await deleteDailyFocusItem(itemId)
      revalidatePath('/daily')
      return Response.json(ok())
    }

    // === 财务 (caiwu — the two finance spreadsheets) — money, so 商务 only
    // (canSeeMoney). Production never reaches /finance to begin with. ===
    case 'createCaiwu': {
      const input = body.input
      if (!isValidCaiwuInput(input)) return err('bad createCaiwu args')
      const u = await requireUser()
      if (!canSeeMoney(u)) return err('forbidden', 403)
      const id = await createCaiwuRow(input, u.name)
      revalidatePath('/finance')
      return Response.json(ok({ id }))
    }

    case 'updateCaiwu': {
      const itemId = body.itemId
      const patch = body.patch
      if (!isString(itemId) || !isValidCaiwuPatch(patch))
        return err('bad updateCaiwu args')
      const u = await requireUser()
      if (!canSeeMoney(u)) return err('forbidden', 403)
      await updateCaiwuRow(itemId, patch)
      revalidatePath('/finance')
      return Response.json(ok())
    }

    case 'deleteCaiwu': {
      const itemId = body.itemId
      if (!isString(itemId)) return err('bad deleteCaiwu args')
      const u = await requireUser()
      if (!canSeeMoney(u)) return err('forbidden', 403)
      await deleteCaiwuRow(itemId)
      revalidatePath('/finance')
      return Response.json(ok())
    }

    default:
      return err(`unknown kind: ${kind}`, 400)
  }
}
