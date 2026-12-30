'use client'

import { useCanClickStage } from './_stage_scope'
import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useWindowVirtualizer } from '@tanstack/react-virtual'
import Link from 'next/link'
import {
  SCHEMA_VERSION,
  STAGES,
  daysFromToday,
  dueState,
  fmtPlanLabel,
  formatCny,
  jobIntakeDate,
  jobNoSortKey,
  stagePlanState,
  type Stage,
} from '@/lib/data'
import { withBase } from '@/lib/base-path'
import {
  expandMasterWireRows,
  type CompactMasterRow,
} from '@/lib/master_wire'
import {
  rowIsDoneAtStage,
  rowIsInbox,
  rowIsMineAtStage,
  rowIsShipped,
  bigJobReason,
  isBigJob,
  rowIsUpstreamOfStage,
  rowMatchesProductionQuery,
  rowMostRecentFinishedAt,
  rowRollupStage,
  rowStuckStage,
  STUCK_STAGES,
  rowStageCounts,
  rowTimerAtStage,
  type MasterRow,
} from '@/lib/master'
import { DueCell, MoneyCell, PlanNote, RollupCell } from './_ui'
import { ORDER_STATUS_LABEL } from '@/lib/order-money'
import { JobStageActionButton } from './_cell'
import { JobNotesInline } from './_editable'
import { planToneClass } from './_stage_plan'
import { ReturnChip } from './_returns'
import { ReworkStarter } from './jobs/[id]/_rework'
import { SemiStockPanel } from './_semi_stock'
import { TypeChip, useOptimisticJobType } from './_type_chip'
import { SearchInput } from './_search'
import { BRAND } from '@/lib/brand'
import {
  CaretIcon,
  FilterMenuRow,
  FunnelIcon,
  type StatusTone,
} from './_status_filter'
import { ExportExcelButton } from './_export_excel'
import { usePersistentState } from './_persist'
import { StickyHorizontalScrollbar } from './_sticky_hscroll'
import type { JobType } from '@/lib/data'

// Role mirrored locally so this client component doesn't import lib/auth
// (which is server-only).
type Role = 'commerce' | 'production'

// 出货 production users get the same search affordances as commerce — they
// own the customer-facing print flow, so jobNo-only would block them from
// looking work up by customer name.
function isJobNoOnlySearch(role: Role, defaultStage?: Stage): boolean {
  return role === 'production' && defaultStage !== '出货'
}

// ── Search never lies ────────────────────────────────────────────────────
// The grid can only match rows that have landed in the browser, and that set
// is legitimately incomplete: 已出货 history (85% of the book) streams in
// behind the first paint and can fail outright on a bad link. A client-only
// search over a partial set answers 未找到 for orders that plainly exist —
// which is exactly how a 商务 concludes the order "isn't in the system"
// (商务004, 2026-08-04). So every typed query ALSO goes to the server, which
// matches against all rows in Postgres regardless of what the tab holds.
// truncated: the server hit REMOTE_SEARCH_LIMIT, so any count derived from
// these rows is a floor, not a total — the UI must say n+ rather than n.
type RemoteSearch = { rows: MasterRow[]; pending: boolean; truncated: boolean }

const REMOTE_SEARCH_LIMIT = 200
const REMOTE_SEARCH_DEBOUNCE_MS = 300
// One char matches most of the book — not a lookup, just typing. Wait for two.
const REMOTE_SEARCH_MIN_CHARS = 2

function useRemoteSearch(q: string, enabled: boolean): RemoteSearch {
  const [state, setState] = useState<RemoteSearch>({
    rows: [],
    pending: false,
    truncated: false,
  })
  useEffect(() => {
    const query = q.trim()
    if (!enabled || query.length < REMOTE_SEARCH_MIN_CHARS) {
      setState({ rows: [], pending: false, truncated: false })
      return
    }
    let alive = true
    const ctl = new AbortController()
    // Pending from the keystroke, not from the request — otherwise the gap
    // before the debounce fires reads as a settled 未找到.
    setState({ rows: [], pending: true, truncated: false })
    const timer = setTimeout(() => {
      const qs = new URLSearchParams({
        q: query,
        limit: String(REMOTE_SEARCH_LIMIT),
      })
      // The server derives jobNo-only scoping from the session role, so the
      // floor gets the same scrubbing here as on the board feed.
      fetch(withBase(`/api/master/rows?${qs}`), {
        cache: 'no-store',
        signal: ctl.signal,
      })
        .then((r) => r.json())
        .then((data: { ok: boolean; v?: number; rows?: CompactMasterRow[]; error?: string }) => {
          if (!alive) return
          if (!data.ok || !data.rows) throw new Error(data.error ?? 'search failed')
          // Positional wire cells — a stale bundle would decode into the wrong
          // columns. Drop the result rather than render a lie.
          if (data.v !== undefined && data.v !== SCHEMA_VERSION) {
            setState({ rows: [], pending: false, truncated: false })
            return
          }
          setState({
            rows: expandMasterWireRows(data.rows),
            pending: false,
            truncated: data.rows.length >= REMOTE_SEARCH_LIMIT,
          })
        })
        .catch(() => {
          // Aborts land here too (superseded keystroke) — the newer effect run
          // owns the state by then, so just stand down.
          if (alive) setState({ rows: [], pending: false, truncated: false })
        })
    }, REMOTE_SEARCH_DEBOUNCE_MS)
    return () => {
      alive = false
      ctl.abort()
      clearTimeout(timer)
    }
  }, [q, enabled])
  return state
}

// Later groups win on id collision — a server-fresh row beats a stale local one.
function mergeRowsById(...groups: MasterRow[][]): MasterRow[] {
  const byId = new Map<string, MasterRow>()
  for (const g of groups) for (const r of g) byId.set(r.id, r)
  return [...byId.values()]
}

// Two ordering axes the floor reasons in:
//   'due'   — by 交期 ascending. Production's "what's burning" — the historic
//             default. Calendar in this mode picks 交期 = X.
//   'jobNo' — by 工号 (newest 收单 first). Mirrors the share-drive day-folder
//             order commerce uses to reconcile against STEP files. Calendar
//             in this mode picks 生产日 = X (the YY-M-D embedded in the 工号).
type SortMode = 'due' | 'jobNo'

// Range filter on the active sort axis. start === end is the single-day case
// (the floor's "今天的活" question) and renders as a single chip; start < end
// is a true range ("这周的活"). 'all' is the unfiltered default.
type DateFilter =
  | { kind: 'all' }
  | { kind: 'range'; start: string; end: string }

// Top-level scope filter on the master sheet. 在产 hides shipped jobs (the
// daily-attention set); 已出货 surfaces them for finance / archive lookups.
//
// 返工 是第四类, 而且优先于其它三类: 一张工单退回来重做, 它在系统里仍然是
// "已出货" (货确实交过), 可是活已经回到车间了 —— 躺在已出货那一栏里, 工程
// 就永远看不见它。所以只要有一条退货没结案, 这张工单就归返工。
//
// 制程返工 是第五类, 最优先: 厂里自己做坏了开的返工单 (lib/rework-job), 只为
// 报工和个人产值存在, 不算在产、不出货 (于海伟 2026-10-27)。
//
// 待提货: 货做好了等客户来拿 (lib/pickup), 从在产挪出来; 出货报完归已出货。
// 待确认 (lib/pending-confirm, 于海伟 2026-11-06): 跟待提货一个样子, 从在产挪出来。
// 半成品库存不是一类工单, 是同一排上的一张手记清单 (lib/semi-stock)。
type ShipFilter = 'live' | 'paused' | 'shipped' | 'rework' | 'process' | 'pickup' | 'confirm' | 'stock'

// Tab names, reused when telling the user a search hit lives outside the
// tab they're standing in.
const SHIP_SCOPE_LABEL: Record<ShipFilter, string> = {
  live: '在产',
  shipped: '已出货',
  paused: '暂停/取消',
  rework: '退货返工',
  process: '制程返工',
  pickup: '待提货',
  confirm: '待确认',
  stock: '半成品库存',
}

// Per-column status filter (商务 / 工程 overview only). The viewer focuses ONE
// 工段 column and narrows the rows to that station's rollup state:
//   pending — 未开始 (no part started here)
//   partial — 进行中 (some parts moving, not all done)
//   done    — 已完成 (every routed part finished here)
// 'all' keeps the column focused (header lit, live counts shown) without
// narrowing — the natural "I picked a column, show me everything" rest state.
// Mirrors lib/master#RowRollupKind minus 'na' (jobs that skip the stage are
// never status-filterable and drop out of every non-'all' bucket).
type StatusFilter = 'all' | 'pending' | 'partial' | 'done'
// 一列可以同时勾几种 (于海伟 2026-10-15: 比如 未开始 + 进行中 = 还没做完的)。
type StatusKind = Exclude<StatusFilter, 'all'>

// 工段 floor vocabulary. Order is the lifecycle order a job moves through, so
// the segmented control reads left→right like the work actually flows.
const STATUS_LABEL: Record<StatusFilter, string> = {
  all: '全部',
  pending: '未开始',
  partial: '进行中',
  done: '已完成',
}

// 收款 column funnel (商务 overview only) — the boss's receivables slice. This
// IS the "dedicated 财务 view": same board, sliced to where the cash is stuck.
//   逾期    — 逾期未回款 (the chase list)
//   待回款  — invoiced, owed (includes 逾期, the broad "钱还没到" bucket)
//   待开票  — shipped, no 发票 yet (the leak)
//   已结清  — paid in full
type MoneyFilter = 'all' | 'overdue' | 'unpaid' | 'uninvoiced' | 'settled'

const MONEY_FILTER_LABEL: Record<MoneyFilter, string> = {
  all: '全部',
  overdue: ORDER_STATUS_LABEL.overdue, // 逾期
  unpaid: '待回款',
  uninvoiced: ORDER_STATUS_LABEL.uninvoiced, // 待开票
  settled: ORDER_STATUS_LABEL.settled, // 已结清
}

// 金额 column funnel (商务 overview only, 于海伟 2026-10-30) —— 按订单额和毛
// 利切: 还没定金额的、多大的单、毛利亏了 / 不到 30% 的 (跟财务订单那边标红、
// 标橙同一个口径)。单选, 跟收款那一个一样。
type AmountFilter = 'all' | 'unpriced' | 'lt10' | 'lt1w' | 'w1to5' | 'gt5w' | 'loss' | 'thin'

const AMOUNT_FILTER_LABEL: Record<AmountFilter, string> = {
  all: '全部',
  unpriced: '未定金额',
  lt10: '小于 10 元',
  lt1w: '1 万以下',
  w1to5: '1 万 – 5 万',
  gt5w: '5 万以上',
  loss: '毛利亏损',
  thin: '毛利不到 30%',
}

// 商务那一栏的键 —— 没填的算「—」, 筛选里单独一行。
function bizOf(r: MasterRow): string {
  return r.yuenongBusiness?.trim() || '—'
}

function rowMatchesAmount(r: MasterRow, f: AmountFilter): boolean {
  if (f === 'all') return true
  const a = r.amountCny
  if (f === 'unpriced') return a == null
  if (a == null) return false
  if (f === 'lt10') return a < 10
  if (f === 'lt1w') return a < 10_000
  if (f === 'w1to5') return a >= 10_000 && a <= 50_000
  if (f === 'gt5w') return a > 50_000
  const m = r.marginCny ?? a - r.externalSpendCny
  if (f === 'loss') return m < 0
  return m >= 0 && a > 0 && m / a < 0.3 // 'thin'
}

// Does a row's money light fall in the funnel bucket? 'unpaid' is the broad
// "invoiced but not settled" set, so it includes 逾期 (same as the AR ledger's
// 未回款 filter) — the boss filtering "待回款" wants the overdue ones in there too.
function rowMatchesMoney(r: MasterRow, f: MoneyFilter): boolean {
  const s = r.moneyStatus
  if (f === 'all') return true
  if (!s) return false
  if (f === 'overdue') return s === 'overdue'
  if (f === 'uninvoiced') return s === 'uninvoiced'
  if (f === 'settled') return s === 'settled'
  return s === 'unpaid' || s === 'overdue' // 'unpaid'
}

// Sort a money-filtered slice so the most-pressing cash floats up: most overdue
// first, then largest 应收余额. Used only when the 收款 funnel is active.
function sortByMoneyUrgency(rows: MasterRow[]): MasterRow[] {
  return [...rows].sort(
    (a, b) =>
      (b.overdueDays ?? 0) - (a.overdueDays ?? 0) ||
      (b.outstandingCny ?? 0) - (a.outstandingCny ?? 0),
  )
}

function rowMatchesDate(r: MasterRow, f: DateFilter, mode: SortMode): boolean {
  if (f.kind === 'all') return true
  const d = mode === 'jobNo' ? jobIntakeDate(r) : r.effectiveDueDate
  // Rows without an intake date (legacy / hand-entered 工号) drop out of a
  // 生产日 range, same as they did under the old equality filter.
  if (!d) return false
  return d >= f.start && d <= f.end
}

function sortRows(rows: MasterRow[], mode: SortMode): MasterRow[] {
  const arr = [...rows]
  if (mode === 'jobNo') {
    arr.sort((a, b) => jobNoSortKey(a).localeCompare(jobNoSortKey(b)))
  } else {
    arr.sort((a, b) => a.effectiveDueDate.localeCompare(b.effectiveDueDate))
  }
  return arr
}

function formatPickedDate(iso: string): string {
  const [, m, d] = iso.split('-')
  return `${parseInt(m, 10)}月${parseInt(d, 10)}日`
}

// Date-range presets exposed in the SortBar. Order matches reading flow
// (narrowest → widest). 本周 uses a Monday-start week — the factory's natural
// boundary; payroll, day-folders, and 排产 cycles all anchor on Monday.
const PRESETS = [
  { key: 'today', label: '今天' },
  { key: 'week', label: '本周' },
  { key: 'month', label: '本月' },
] as const
type PresetKey = (typeof PRESETS)[number]['key']

// Local-time ISO. Important: toISOString() would UTC-shift dates by ±1 day
// depending on timezone, which silently corrupts the filter near midnight.
function isoLocal(d: Date): string {
  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${y}-${m}-${day}`
}

function presetRange(key: PresetKey): { start: string; end: string } {
  const now = new Date()
  if (key === 'today') {
    const s = isoLocal(now)
    return { start: s, end: s }
  }
  if (key === 'week') {
    // Monday = 1, Sunday = 0 in JS; pull forward to Monday of the current week.
    const day = now.getDay()
    const offsetToMonday = day === 0 ? -6 : 1 - day
    const monday = new Date(now)
    monday.setDate(now.getDate() + offsetToMonday)
    const sunday = new Date(monday)
    sunday.setDate(monday.getDate() + 6)
    return { start: isoLocal(monday), end: isoLocal(sunday) }
  }
  // 'month': first → last day of the current month.
  const first = new Date(now.getFullYear(), now.getMonth(), 1)
  const last = new Date(now.getFullYear(), now.getMonth() + 1, 0)
  return { start: isoLocal(first), end: isoLocal(last) }
}

// If the current filter exactly matches a preset's range, return its key so
// the SortBar can bold that preset label — the user gets a free "I'm on 本周"
// readout without parsing the dates.
function matchingPreset(f: DateFilter): PresetKey | null {
  if (f.kind !== 'range') return null
  for (const p of PRESETS) {
    const r = presetRange(p.key)
    if (r.start === f.start && r.end === f.end) return p.key
  }
  return null
}

export function MasterSheet({
  rows,
  role,
  defaultStage,
  stageFilter,
  pendingShipped,
  shippedFailed,
  onRetryShipped,
  canExport = false,
}: {
  rows: MasterRow[]
  role: Role
  /** The user's home station (undefined for commerce). */
  defaultStage?: Stage
  /** URL ?stage filter — narrows the view to one station. */
  stageFilter?: Stage
  /**
   * 已出货 history is still streaming in (two-phase board load — see
   * _master_loaders.tsx). While true the shipped tab reads as loading, not
   * empty, and its count shows … instead of a misleading low number.
   */
  pendingShipped?: boolean
  /**
   * 已出货 history gave up after retries. The count is KNOWN-incomplete, so
   * the tab says so and offers 重试 — never a confident 0.
   */
  shippedFailed?: boolean
  /** Re-runs the whole board load (both phases). */
  onRetryShipped?: () => void
  /**
   * 导出 — 名单制 (lib/auth canExportJobs): 老板 + 于海伟。看板谁都看得见,
   * 把整批工单连着客户和金额存成一个文件带出厂是另一件事。
   */
  canExport?: boolean
}) {
  // Scope persisted filter state per view context so the commerce overview,
  // /?stage=工程, and any station-filtered overview each remember their own
  // filter independently.
  const persistKey = `mes:filter:v1:master:${stageFilter ?? 'overview'}`
  const [q, setQ] = usePersistentState<string>(`${persistKey}:q`, '')
  const [sortMode, setSortMode] = usePersistentState<SortMode>(
    `${persistKey}:sort`,
    'due',
  )
  const [dateFilter, setDateFilter] = usePersistentState<DateFilter>(
    `${persistKey}:date`,
    { kind: 'all' },
  )
  const [shipFilter, setShipFilter] = usePersistentState<ShipFilter>(
    `${persistKey}:ship`,
    'live',
  )
  // 待外协 facet — 商务's "what's waiting on me to arrange outsourcing" view.
  // Transient (not persisted): it's a momentary focus, not a saved preference,
  // so a refresh returns to the full board. Overview only.
  const [onlyPendingOutsource, setOnlyPendingOutsource] = useState(false)
  // 图纸变更 facet — the live drawing-change alarms. Same transient semantics
  // as 待外协; the chip itself only renders while ≥1 alarm is open, so the
  // board carries zero extra chrome on normal days.
  const [onlyDrawingChange, setOnlyDrawingChange] = useState(false)
  // Per-column status filters (overview only) — Excel-style: each 工段 column
  // carries its own independent filter, applied with AND across columns
  // ("未开始 at 编程 AND 已完成 at 工程"). Persisted per view context. A column
  // is "filtered" when its entry exists and isn't 'all'.
  // 每一列勾的是一组状态 (多选), 行的状态落在这组里就留下。键换了名 (原来
  // 一列只存一个状态), 旧的单选记录不再读。
  const [statusByStage, setStatusByStage] = usePersistentState<
    Partial<Record<Stage, StatusKind[]>>
  >(`${persistKey}:statusSets`, {})
  const toggleStageStatus = (stage: Stage, kind: StatusKind) =>
    setStatusByStage((prev) => {
      const cur = prev[stage] ?? []
      const next = cur.includes(kind) ? cur.filter((k) => k !== kind) : [...cur, kind]
      const out = { ...prev }
      if (next.length === 0) delete out[stage]
      else out[stage] = next
      return out
    })
  const clearStageStatus = (stage: Stage) =>
    setStatusByStage((prev) => {
      const out = { ...prev }
      delete out[stage]
      return out
    })
  const clearStageStatuses = () => setStatusByStage({})
  // The columns with a live filter, in board order.
  const activeFilterStages = useMemo(
    () => STAGES.filter((s) => Array.isArray(statusByStage[s]) && statusByStage[s]!.length > 0),
    [statusByStage],
  )
  const rowInStatus = (r: MasterRow, s: Stage) =>
    (statusByStage[s] as string[] | undefined)?.includes(rowRollupStage(r, s).kind) ?? true
  // 滞留 funnel — 按"这张单卡在哪一道"切。工段列回答的是每一道各自的状态,
  // 这一个回答的是"最前面那道没做完的是谁", 留下卡在选中那几道的单子, 那就是
  // 一张车间的催活清单。
  //
  // 可以一次选好几道: 催活很少只催一道 —— 打磨和表处一起看、机加那几道一起
  // 看, 才是一个人一个上午要跑的那张单子。空 = 不筛。Persisted per view
  // context, 跟工段列一个路子 (新 key: 存的从一个工段变成了一串)。
  const [stuckStages, setStuckStages] = usePersistentState<Stage[]>(
    `${persistKey}:stuckStages`,
    [],
  )
  const stuckActive = stuckStages.length > 0
  const toggleStuckStage = (s: Stage) =>
    setStuckStages((prev) =>
      prev.includes(s) ? prev.filter((x) => x !== s) : [...prev, s],
    )

  // 收款 funnel (商务 overview only) — slices the board to where the cash sits.
  const [moneyFilter, setMoneyFilter] = usePersistentState<MoneyFilter>(
    `${persistKey}:money`,
    'all',
  )
  const moneyActive = moneyFilter !== 'all'
  // 金额 funnel —— 按订单额 / 毛利切 (于海伟 2026-10-30)。
  const [amountFilter, setAmountFilter] = usePersistentState<AmountFilter>(
    `${persistKey}:amount`,
    'all',
  )
  const amountActive = amountFilter !== 'all'
  // 商务 funnel —— 按越侬商务 (这单是谁接的) 切 (于海伟 2026-11-15)。'' = 不筛,
  // '—' = 没填商务的单。
  const [bizFilter, setBizFilter] = usePersistentState<string>(
    `${persistKey}:biz`,
    '',
  )
  const bizActive = bizFilter !== ''

  const isProduction = role === 'production'
  // 商务那一栏 —— 商务都看得到; 车间里开给工程和编程的人 (于海伟 2026-11-15):
  // 报工范围里有「编程」的账号 (工程全厂号、编程、车工)。
  const canProgram = useCanClickStage('编程')
  const showBiz = !isProduction || canProgram
  const showMoney = role === 'commerce'
  const jobNoOnly = isJobNoOnlySearch(role, defaultStage)
  // Job-type edit auth: commerce + 工程 head. Workers see the stripe + chip
  // read-only. Server enforces the same rule in /api/mutate#setJobType.
  const canEditType = role === 'commerce' || defaultStage === '工程'

  // Optimistic overlay for jobType edits — chip + stripe + sort all update
  // in the same React tick as the click. See useOptimisticJobType.
  const {
    effectiveType,
    effectiveIsProduct,
    effectiveIsPaused,
    effectiveIsPickup,
    effectiveIsConfirm,
    setType,
    setIsProduct,
    setPaused,
    setPickup,
    setConfirm,
  } = useOptimisticJobType(rows)

  // Ref handed to <StickyHorizontalScrollbar>: the grid is hundreds of rows
  // tall, so the native horizontal bar at the table's bottom is invisible
  // until you scroll to the end of the list. The proxy bar pinned to the
  // viewport bottom keeps the horizontal control reachable at every scroll
  // position.
  const tableScrollRef = useRef<HTMLDivElement>(null)

  // 工程 is the one stage that intentionally uses the flat master grid even
  // when it's the URL filter — page.tsx already skips StationWorkbench for it,
  // and we mirror that here so the mine/upstream/done partition + pagination
  // cap match the 商务 overview.
  const treatAsOverview = !stageFilter || stageFilter === '工程'
  // Tabs + pagination + flat-list rendering all key off the overview shape.
  // Renamed from the old `!stageFilter` so adding 工程 didn't require touching
  // every downstream call site.
  const showShipTabs = treatAsOverview

  // Counts on the segmented control: total rows in each scope BEFORE search /
  // sort / date narrowing. Apple-style segmented controls show stable counts;
  // the down-stream count chip already reflects the live filter.
  // Three mutually-exclusive buckets that sum to rows.length:
  //   已出货 — shipping fully closed out (off the floor).
  //   暂停   — NOT shipped AND on hold (carved out of 在产).
  //   在产   — NOT shipped AND flowing (everything else).
  // 暂停 wins over 在产 for any not-yet-shipped job; shipped always wins (a
  // shipped job is done regardless of a stale pause flag). Uses the optimistic
  // overlay so the counts move in the same tick the chip is toggled.
  // 一行归哪一栏 —— 制程返工 > 退货返工 > 已出货 > 待提货 > 待确认 > 暂停 > 在产。计数、列表、
  // 搜索跳栏都用这一个, 一行不可能列在一栏、数在另一栏。
  const scopeOf = useCallback(
    (r: MasterRow): ShipFilter =>
      r.isProcessRework
        ? 'process'
        : r.activeReturn
          ? 'rework'
          : rowIsShipped(r)
            ? 'shipped'
            : effectiveIsPickup(r)
              ? 'pickup'
              : effectiveIsConfirm(r)
                ? 'confirm'
                : effectiveIsPaused(r)
                  ? 'paused'
                  : 'live',
    [effectiveIsPaused, effectiveIsPickup, effectiveIsConfirm],
  )

  const { liveCount, pausedCount, shippedCount, reworkCount, processCount, pickupCount, confirmCount } = useMemo(() => {
    let pickup = 0
    let confirm = 0
    let live = 0
    let paused = 0
    let shipped = 0
    let rework = 0
    let process = 0
    for (const r of rows) {
      // 收件箱 jobs (parsing/draft/failed) are not confirmed orders — they never
      // belong to any production bucket. The board feed already excludes them;
      // this guards the optimistic by-id refresh path from re-introducing them.
      if (rowIsInbox(r)) continue
      // 返工优先 — 退回来的活在车间里, 不该被"已出货"盖住。
      if (r.isProcessRework) process++
      else if (r.activeReturn) rework++
      else if (rowIsShipped(r)) shipped++
      else if (effectiveIsPickup(r)) pickup++
      else if (effectiveIsConfirm(r)) confirm++
      else if (effectiveIsPaused(r)) paused++
      else live++
    }
    return {
      liveCount: live,
      pausedCount: paused,
      shippedCount: shipped,
      reworkCount: rework,
      processCount: process,
      pickupCount: pickup,
      confirmCount: confirm,
    }
  }, [rows, effectiveIsPaused, effectiveIsPickup, effectiveIsConfirm])

  const scopedRows = useMemo(() => {
    if (!showShipTabs) return rows.filter((r) => !rowIsInbox(r))
    return rows.filter((r) => !rowIsInbox(r) && scopeOf(r) === shipFilter)
  }, [rows, showShipTabs, shipFilter, scopeOf])
  // Highlight the user's home station for production; otherwise highlight the
  // URL stage (so commerce navigating to a station sees the same emphasis).
  const highlightStage: Stage | undefined = defaultStage ?? stageFilter
  // Station view = anyone (commerce or production) viewing a specific stage
  // OTHER THAN 工程 — the floor-style mine/upstream/done partition. 工程 routes
  // through the flat master grid even when it's the URL filter (see
  // `treatAsOverview` above).
  const isStationView = !treatAsOverview

  // Pipeline: text → sort by mode → date filter → partition. The parent
  // pre-sorts by due date but we re-sort here so the toggle is purely local.
  // For non-出货 production users the view-built haystack arrives empty (it
  // carries customer PII), so we substring-match the three fields they do
  // see: 工号, 产品, and 越侬商务 — the last so anyone can pull up every order
  // one 商务 owns.
  // Server-side companion to the local search. Overview only — station views
  // run their own partitioned list.
  const remoteSearch = useRemoteSearch(q, showShipTabs)

  // 一行归哪一栏 —— 见上面的 scopeOf。

  // Search stays inside the open tab. 在产 / 已出货 / 暂停 are three different
  // questions ("what's on the floor", "what shipped", "what's on hold"), and a
  // hit from another tab bleeding into this list is how a 未出货 order came to
  // sit under 已出货 (2026-08-05). The old behavior widened to all scopes when
  // the tab came up empty — trustworthy about existence, wrong about state.
  //
  // Nothing is hidden by the narrowing: hits in the other two tabs are counted
  // and offered as a one-click jump, so 未找到 still can't mean "your browser
  // didn't happen to receive it".
  const { matchedByText, otherScopeHits } = useMemo(() => {
    const query = q.trim().toLowerCase()
    if (!query) return { matchedByText: scopedRows, otherScopeHits: null }
    const match = (r: MasterRow) =>
      jobNoOnly
        ? rowMatchesProductionQuery(r, query)
        : r.searchHaystack.includes(query)
    // Station views have no tabs — scopedRows is already the whole partition.
    if (!showShipTabs)
      return { matchedByText: scopedRows.filter(match), otherScopeHits: null }
    // Server hits merge with the loaded rows BEFORE scoping: the browser's copy
    // of the book is legitimately partial (已出货 streams in behind the first
    // paint, and can fail outright), so a row the tab never received still has
    // to be findable in the tab it belongs to.
    const hits = mergeRowsById(
      rows.filter((r) => !rowIsInbox(r)),
      remoteSearch.rows.filter((r) => !rowIsInbox(r)),
    ).filter(match)
    const mine: MasterRow[] = []
    const others: Record<ShipFilter, number> = {
      live: 0,
      paused: 0,
      shipped: 0,
      rework: 0,
      process: 0,
      pickup: 0,
      confirm: 0,
      stock: 0,
    }
    for (const r of hits) {
      const s = scopeOf(r)
      if (s === shipFilter) mine.push(r)
      else others[s]++
    }
    return { matchedByText: mine, otherScopeHits: others }
  }, [
    scopedRows,
    rows,
    remoteSearch.rows,
    q,
    jobNoOnly,
    showShipTabs,
    shipFilter,
    scopeOf,
  ])

  const sortedByMode = useMemo(
    () => sortRows(matchedByText, sortMode),
    [matchedByText, sortMode],
  )

  // Date narrowing is shared by the partition below AND the status-facet
  // counts, so it's hoisted out of the partition memo. The status filter sits
  // logically AFTER the date filter (you scope to "this week", then ask "what's
  // not started this week"), so counts are computed over this set.
  const dateFiltered = useMemo(
    () => sortedByMode.filter((r) => rowMatchesDate(r, dateFilter, sortMode)),
    [sortedByMode, dateFilter, sortMode],
  )

  // Faceted per-status counts for every 工段's header menu. Each column's
  // counts are computed over the set that passes the date scope AND every
  // OTHER column's active filter (but not its own) — so the numbers always
  // read "how many land here given everything else I've already narrowed",
  // exactly like Excel's filter dropdown. 'na' rows (job skips the stage) fall
  // out of every bucket. Only built on the overview, where the menus live.
  const statusCountsByStage = useMemo(() => {
    if (!treatAsOverview) return null
    const out = {} as Record<
      Stage,
      { pending: number; partial: number; done: number; total: number }
    >
    for (const s of STAGES) {
      const others = activeFilterStages.filter((o) => o !== s)
      let pending = 0
      let partial = 0
      let done = 0
      for (const r of dateFiltered) {
        if (!others.every((o) => rowInStatus(r, o)))
          continue
        const k = rowRollupStage(r, s).kind
        if (k === 'pending') pending++
        else if (k === 'partial') partial++
        else if (k === 'done') done++
      }
      out[s] = { pending, partial, done, total: pending + partial + done }
    }
    return out
  }, [treatAsOverview, dateFiltered, activeFilterStages, statusByStage])

  // Three-section split for the production station view:
  //   topRows      — jobs that are MINE: in_progress here, or pending here
  //                  with all prior in-route stages already done. These are
  //                  the only rows the click-to-advance affordance applies to.
  //   upstreamRows — up to 20 jobs heading toward me but not yet here. Faded,
  //                  pushed below, no timer, no action — they're a preview
  //                  of incoming flow, not part of today's queue.
  //   doneRows     — up to 20 most-recently-handled jobs at this stage,
  //                  including vendor-owned work (外协) that no longer needs
  //                  this station's in-house attention. Faded further, pushed
  //                  to the bottom — the head can glance back at what just
  //                  left the station without losing the scan-for-now
  //                  affordance up top.
  //   (excluded)   — jobs that don't visit this stage at all, plus completed
  //                  jobs older than the recent-20 cutoff (reachable by search).
  //
  // Search bypasses the partition so the head can find any job by jobNo at
  // any moment. Commerce / no-stage view collapses to a single list (legacy).
  // Upstream/done tiers keep their dedicated sort axes (next-due / most-recent
  // -finished) — those tiers are about flow signals, not the user's chosen
  // ordering, so the toggle only affects the actionable top tier.
  const { topRows, upstreamRows, doneRows } = useMemo(() => {
    // Float 加急 rows to the very top — the single global priority signal.
    // Uses the OPTIMISTIC type so the row jumps the moment the user picks
    // 加急 from the chip popover. Within the rush bucket, most recently
    // flagged is first (pinned_at desc, set by setJobType when promoting
    // to rush). Stable input order keeps the just-clicked row at the top
    // until the server echoes back.
    const floatRush = (arr: MasterRow[]) => {
      const rush: MasterRow[] = []
      const rest: MasterRow[] = []
      for (const r of arr) {
        if (effectiveType(r) === 'rush') rush.push(r)
        else rest.push(r)
      }
      rush.sort((a, b) => {
        const ta = a.pinnedAt ?? ''
        const tb = b.pinnedAt ?? ''
        return tb.localeCompare(ta)
      })
      return [...rush, ...rest]
    }
    if (!isStationView || !stageFilter) {
      // Overview (商务 / 工程): a single flat list, narrowed by each filtered
      // 工段 column with AND across columns. No active column → untouched.
      const statusScoped =
        activeFilterStages.length === 0
          ? dateFiltered
          : dateFiltered.filter((r) =>
              activeFilterStages.every((s) => rowInStatus(r, s)),
            )
      const stuckScoped = stuckActive
        ? statusScoped.filter((r) => {
            const st = rowStuckStage(r)
            return st !== undefined && stuckStages.includes(st)
          })
        : statusScoped
      const facetScoped = onlyPendingOutsource
        ? stuckScoped.filter((r) => r.outsourceTransfer || (r.needsOutsource && !r.hasOpenOutsource))
        : stuckScoped
      const alarmScoped = onlyDrawingChange
        ? facetScoped.filter((r) => r.drawingChangeOpen)
        : facetScoped
      // 收款 funnel — slice to where the cash is stuck, then float the most
      // pressing (most overdue / largest 应收) to the top so the chase list
      // reads top-down. Rush still wins the very top (floatRush last).
      const moneyScoped = moneyActive
        ? sortByMoneyUrgency(alarmScoped.filter((r) => rowMatchesMoney(r, moneyFilter)))
        : alarmScoped
      const amountScoped = amountActive
        ? moneyScoped.filter((r) => rowMatchesAmount(r, amountFilter))
        : moneyScoped
      const bizScoped = bizActive
        ? amountScoped.filter((r) => bizOf(r) === bizFilter)
        : amountScoped
      return {
        topRows: floatRush(bizScoped),
        upstreamRows: [] as MasterRow[],
        doneRows: [] as MasterRow[],
      }
    }
    if (q.trim().length > 0) {
      return {
        topRows: floatRush(dateFiltered),
        upstreamRows: [] as MasterRow[],
        doneRows: [] as MasterRow[],
      }
    }
    const top = dateFiltered.filter((r) => rowIsMineAtStage(r, stageFilter))
    const upstream = dateFiltered
      .filter(
        (r) =>
          !rowIsMineAtStage(r, stageFilter) &&
          !rowIsDoneAtStage(r, stageFilter) &&
          rowIsUpstreamOfStage(r, stageFilter),
      )
      .sort((a, b) => a.effectiveDueDate.localeCompare(b.effectiveDueDate))
      .slice(0, 20)
    const done = dateFiltered
      .filter((r) => rowIsDoneAtStage(r, stageFilter))
      .sort((a, b) =>
        rowMostRecentFinishedAt(b, stageFilter).localeCompare(
          rowMostRecentFinishedAt(a, stageFilter),
        ),
      )
      .slice(0, 20)
    return {
      topRows: floatRush(top),
      upstreamRows: floatRush(upstream),
      doneRows: done,
    }
  }, [dateFiltered, isStationView, stageFilter, q, effectiveType, activeFilterStages, statusByStage, onlyPendingOutsource, onlyDrawingChange, moneyActive, moneyFilter, amountActive, amountFilter, bizActive, bizFilter, stuckActive, stuckStages])

  // 待外协 count over the current date scope — drives the facet chip label and
  // hides the chip entirely when nothing is waiting (clean board, no chrome).
  const pendingOutsourceCount = useMemo(
    () =>
      dateFiltered.reduce(
        (n, r) => (r.outsourceTransfer || (r.needsOutsource && !r.hasOpenOutsource) ? n + 1 : n),
        0,
      ),
    [dateFiltered],
  )

  // 图纸变更 count — live drawing-change alarms. Same hide-at-zero contract
  // as 待外协: the chip is the boss's alarm list, and on normal days the
  // board shows no trace of the feature at all.
  const drawingChangeCount = useMemo(
    () => dateFiltered.reduce((n, r) => (r.drawingChangeOpen ? n + 1 : n), 0),
    [dateFiltered],
  )

  // 商务 funnel 的名单和数 —— 数在日期范围之内, 单子多的排前面, 没填的最后。
  const bizCounts = useMemo(() => {
    const m = new Map<string, number>()
    if (!showBiz || !treatAsOverview) return []
    for (const r of dateFiltered) m.set(bizOf(r), (m.get(bizOf(r)) ?? 0) + 1)
    return [...m.entries()].sort(
      (a, b) => Number(a[0] === '—') - Number(b[0] === '—') || b[1] - a[1],
    )
  }, [dateFiltered, showBiz, treatAsOverview])

  // 金额 funnel 的数 —— 跟收款那一个一样, 数在日期范围之内。
  const amountCounts = useMemo(() => {
    const keys = Object.keys(AMOUNT_FILTER_LABEL) as AmountFilter[]
    const c = Object.fromEntries(keys.map((k) => [k, 0])) as Record<AmountFilter, number>
    if (!showMoney || !treatAsOverview) return c
    for (const r of dateFiltered) for (const k of keys) if (rowMatchesAmount(r, k)) c[k] += 1
    return c
  }, [dateFiltered, showMoney, treatAsOverview])

  // Live counts for the 收款 funnel menu, over the current date scope. Computed
  // only on the commerce overview, where the money column + funnel live.
  const moneyCounts = useMemo(() => {
    const c: Record<MoneyFilter, number> = {
      all: 0,
      overdue: 0,
      unpaid: 0,
      uninvoiced: 0,
      settled: 0,
    }
    if (!showMoney || !treatAsOverview) return c
    for (const r of dateFiltered) {
      const s = r.moneyStatus
      if (!s || s === 'in_production') continue
      c.all += 1
      if (s === 'overdue') c.overdue += 1
      if (s === 'unpaid' || s === 'overdue') c.unpaid += 1
      if (s === 'uninvoiced') c.uninvoiced += 1
      if (s === 'settled') c.settled += 1
    }
    return c
  }, [dateFiltered, showMoney, treatAsOverview])

  // 滞留 facet 计数 — 每一道上"卡着"的单子有几张, 数在日期范围之内 (跟工段
  // 列的计数同一个口径)。全部 = 这个范围里所有的单子。
  const stuckCounts = useMemo(() => {
    const c = { all: dateFiltered.length } as Record<Stage | 'all', number>
    for (const s of STAGES) c[s] = 0
    if (!treatAsOverview) return c
    for (const r of dateFiltered) {
      const st = rowStuckStage(r)
      if (st) c[st] += 1
    }
    return c
  }, [dateFiltered, treatAsOverview])

  // Any column filter narrows the list — treat it like search/date so
  // pagination lifts and the count chip + 清除 affordance show.
  const statusActive = activeFilterStages.length > 0
  const filteredCount = topRows.length + upstreamRows.length + doneRows.length
  const isFiltered =
    q.length > 0 ||
    dateFilter.kind !== 'all' ||
    statusActive ||
    onlyPendingOutsource ||
    onlyDrawingChange ||
    moneyActive ||
    amountActive ||
    bizActive ||
    stuckActive

  type VirtualDivider = {
    kind: 'divider'
    key: string
    label: string
    sub: string
  }
  type VirtualJob = {
    kind: 'job'
    key: string
    row: MasterRow
    tier: 'mine' | 'upstream' | 'done'
    displayIndex: number
  }
  type VirtualItem = VirtualDivider | VirtualJob

  const virtualRows = useMemo<VirtualItem[]>(() => {
    const out: VirtualItem[] = topRows.map((row, i) => ({
      kind: 'job',
      key: `job:${row.id}:mine`,
      row,
      tier: 'mine',
      displayIndex: i,
    }))
    if (upstreamRows.length > 0) {
      out.push({
        kind: 'divider',
        key: 'divider:upstream',
        label: '即将到达',
        sub: `上游 · ${upstreamRows.length}`,
      })
      upstreamRows.forEach((row, i) => {
        out.push({
          kind: 'job',
          key: `job:${row.id}:upstream`,
          row,
          tier: 'upstream',
          displayIndex: topRows.length + i,
        })
      })
    }
    if (doneRows.length > 0) {
      out.push({
        kind: 'divider',
        key: 'divider:done',
        label: '已处理',
        sub: `完成 / 外协 · ${doneRows.length}`,
      })
      doneRows.forEach((row, i) => {
        out.push({
          kind: 'job',
          key: `job:${row.id}:done`,
          row,
          tier: 'done',
          displayIndex: topRows.length + upstreamRows.length + i,
        })
      })
    }
    return out
  }, [topRows, upstreamRows, doneRows])

  const [tableOffsetTop, setTableOffsetTop] = useState(0)
  useEffect(() => {
    const el = tableScrollRef.current
    if (!el) return
    const update = () => setTableOffsetTop(el.getBoundingClientRect().top + window.scrollY)
    update()
    const ro = new ResizeObserver(update)
    ro.observe(el)
    window.addEventListener('resize', update)
    return () => {
      ro.disconnect()
      window.removeEventListener('resize', update)
    }
  }, [virtualRows.length])

  const rowVirtualizer = useWindowVirtualizer<HTMLTableRowElement>({
    count: virtualRows.length,
    estimateSize: (index) => (virtualRows[index]?.kind === 'divider' ? 82 : 78),
    getItemKey: (index) => virtualRows[index]?.key ?? index,
    overscan: 12,
    scrollMargin: tableOffsetTop,
  })
  const virtualItems = rowVirtualizer.getVirtualItems()
  const firstVirtualStart =
    virtualItems.length > 0
      ? Math.max(0, virtualItems[0].start - tableOffsetTop)
      : 0
  const lastVirtualEnd =
    virtualItems.length > 0
      ? Math.max(0, virtualItems[virtualItems.length - 1].end - tableOffsetTop)
      : 0
  const topSpacer = firstVirtualStart
  const bottomSpacer =
    virtualItems.length > 0
      ? Math.max(0, rowVirtualizer.getTotalSize() - lastVirtualEnd)
      : 0
  // +金额 (left) and +收款 (right) are both commerce-only money columns.
  const colSpan = 6 + STAGES.length + (showMoney ? 2 : 0) + (showBiz ? 1 : 0)

  return (
    <>
      {showShipTabs && (
        <ShipFilterToggle
          active={shipFilter}
          onChange={setShipFilter}
          liveCount={liveCount}
          pausedCount={pausedCount}
          shippedCount={shippedCount}
          reworkCount={reworkCount}
          processCount={processCount}
          pickupCount={pickupCount}
          confirmCount={confirmCount}
          alwaysProcess={canEditType}
          shippedPending={pendingShipped}
          shippedFailed={shippedFailed}
          onRetryShipped={onRetryShipped}
        />
      )}
      {/* 半成品库存 —— 一张手记清单, 换掉下面整块工单表。 */}
      {showShipTabs && shipFilter === 'stock' ? (
        <SemiStockPanel />
      ) : (
      <>
      {/* 制程返工 —— 开单的入口就在这一栏顶上 (商务 / 工程)。 */}
      {showShipTabs && shipFilter === 'process' && canEditType && (
        <div className="mb-5 flex flex-wrap items-center gap-3">
          <ReworkStarter
            jobs={rows
              .filter((r) => !rowIsInbox(r) && !r.isProcessRework)
              .map((r) => ({ id: r.id, jobNo: r.jobNo, product: r.product }))}
          />
          <span className="text-[12px] text-[var(--color-ink-3)]">
            选原单 → 勾做坏的零件、要重做的工序、返工报工单价。只算报工和个人产值，不进对账和财务。
          </span>
        </div>
      )}

      <div className="mb-5 flex flex-wrap items-baseline gap-x-6 gap-y-3">
        <SearchInput
          q={q}
          setQ={setQ}
          placeholder={searchPlaceholder(jobNoOnly)}
          hint={searchHint(jobNoOnly)}
        />
        <SortBar
          sortMode={sortMode}
          setSortMode={setSortMode}
          dateFilter={dateFilter}
          setDateFilter={setDateFilter}
        />
        {treatAsOverview && (pendingOutsourceCount > 0 || onlyPendingOutsource) && (
          <button
            type="button"
            onClick={() => setOnlyPendingOutsource((v) => !v)}
            aria-pressed={onlyPendingOutsource}
            className={`inline-flex items-baseline gap-1.5 rounded-[2px] border px-2.5 py-[3px] text-[10px] tracking-[0.14em] uppercase transition-colors ${
              onlyPendingOutsource
                ? 'border-[var(--color-warning)]/40 bg-[var(--color-warning-soft)] text-[var(--color-warning)]'
                : 'border-[var(--color-border)] text-[var(--color-ink-2)] hover:border-[var(--color-border-strong)]'
            }`}
            title="只看工程已标记需外协、商务尚未安排的工单"
          >
            <span>待外协</span>
            <span className="mono text-[12px] tracking-normal font-medium">
              {pendingOutsourceCount}
            </span>
          </button>
        )}
        {/* 图纸变更 alarm facet — exists only while ≥1 alarm is live, so the
            board carries zero chrome on normal days. Overdue tone: this is
            the one true alarm, a notch louder than the 待外协 todo. */}
        {treatAsOverview && (drawingChangeCount > 0 || onlyDrawingChange) && (
          <button
            type="button"
            onClick={() => setOnlyDrawingChange((v) => !v)}
            aria-pressed={onlyDrawingChange}
            className={`inline-flex items-baseline gap-1.5 rounded-[2px] border px-2.5 py-[3px] text-[10px] tracking-[0.14em] uppercase transition-colors ${
              onlyDrawingChange
                ? 'border-[var(--color-overdue)]/40 bg-[var(--color-overdue-soft)] text-[var(--color-overdue)]'
                : 'border-[var(--color-border)] text-[var(--color-ink-2)] hover:border-[var(--color-border-strong)]'
            }`}
            title="只看客户已修改图纸、报警未解除的工单"
          >
            <span>图纸变更</span>
            <span className="mono text-[12px] tracking-normal font-medium">
              {drawingChangeCount}
            </span>
          </button>
        )}
        <span className="ml-auto inline-flex items-baseline gap-4">
          {/* Same query also matched in another tab (usually 已出货 history
              while standing on 在产). Point at it; don't mix it in. */}
          {filteredCount > 0 && (
            <ScopeJumpHints
              hits={otherScopeHits}
              active={shipFilter}
              onJump={setShipFilter}
              approx={remoteSearch.truncated}
            />
          )}
          <span className="label text-[var(--color-ink-3)]">
            <span
              className={`mono mr-1 text-[12px] ${
                isFiltered
                  ? 'text-[var(--color-ink)] font-medium'
                  : 'text-[var(--color-ink-2)]'
              }`}
            >
              {filteredCount}
            </span>
            {isFiltered ? `/ ${scopedRows.length}` : ''}
          </span>
          {/* 导出 — downloads exactly the rows the table is showing (search +
              date + 在产/已出货 + column status filters all applied). Sits
              beside the count so "导出 N 个" reads as one unit. 名单制, 见
              lib/auth canExportJobs. */}
          {canExport && (
            <ExportExcelButton
              rows={[...topRows, ...upstreamRows, ...doneRows]}
              showMoney={showMoney}
              showCustomer={!isProduction}
            />
          )}
        </span>
      </div>

      <div
        ref={tableScrollRef}
        className="siyue-hscroll-hide-native overflow-x-auto rounded-[2px] border border-[var(--color-border)] bg-[var(--color-surface)]"
      >
        <table className="sheet w-full text-left text-[13px]">
          <colgroup>
            <col style={{ width: 56 }} />
            <col style={{ width: 230 }} />
            <col style={{ width: 140 }} />
            <col style={{ width: 220 }} />
            {showBiz && (
              <col
                style={{
                  width: 92,
                  background: bizActive ? 'var(--color-info-soft)' : undefined,
                }}
              />
            )}
            {showMoney && <col style={{ width: 120 }} />}
            {/* 滞留 — 最前面还没做完的那一道, 紧挨着 工程 那一列开头。见
                lib/master rowStuckStage。 */}
            <col style={{ width: 76 }} />
            {STAGES.map((s) => {
              // Every stage column is the SAME width — the board is one uniform
              // surface. (The old 168px "viewer's home stage" column is gone:
              // with every cell carrying its own ▶/⏸/✓ action, no column is
              // special anymore.)
              // Cool wash on a column with a live filter — the one remaining
              // column tint.
              const isFilteredCol =
                treatAsOverview && activeFilterStages.includes(s)
              const colBg = isFilteredCol ? 'var(--color-info-soft)' : undefined
              return (
                <col
                  key={s}
                  style={{ width: 88, background: colBg }}
                />
              )
            })}
            {showMoney && (
              <col
                style={{
                  width: 104,
                  background: moneyActive ? 'var(--color-info-soft)' : undefined,
                }}
              />
            )}
            <col style={{ minWidth: 200 }} />
          </colgroup>
          <thead>
            <tr className="text-[var(--color-ink-2)]">
              <th className="px-3 py-3 text-center label whitespace-nowrap">#</th>
              <th className="px-4 py-3 label whitespace-nowrap">工号</th>
              <th className="px-4 py-3 label whitespace-nowrap">交期</th>
              <th className="px-4 py-3 label whitespace-nowrap">
                {!isProduction ? '客户 / 工程师' : showBiz ? '产品' : `产品 / ${BRAND.commerceLabel}`}
              </th>
              {showBiz && (
                <th
                  style={{ overflow: 'visible' }}
                  className="relative px-4 py-3 whitespace-nowrap"
                >
                  <span className="inline-flex items-center gap-1 label">
                    <span className={bizActive ? 'text-[var(--color-ink)]' : undefined}>
                      {bizActive ? bizFilter : '商务'}
                    </span>
                    {treatAsOverview && (
                      <BizHeaderFilter
                        value={bizFilter}
                        counts={bizCounts}
                        onChange={setBizFilter}
                      />
                    )}
                  </span>
                  {bizActive && (
                    <span
                      aria-hidden="true"
                      className="pointer-events-none absolute inset-x-2 bottom-[6px] h-[2px] rounded-[2px] bg-[var(--color-info)]"
                    />
                  )}
                </th>
              )}
              {showMoney && (
                <th
                  style={{ overflow: 'visible' }}
                  className="relative px-4 py-3 text-right whitespace-nowrap"
                >
                  <span className="inline-flex items-center justify-end gap-1 label">
                    <span className={amountActive ? 'text-[var(--color-ink)]' : undefined}>金额</span>
                    {treatAsOverview && (
                      <AmountHeaderFilter
                        value={amountFilter}
                        counts={amountCounts}
                        onChange={setAmountFilter}
                      />
                    )}
                  </span>
                  {amountActive && (
                    <span
                      aria-hidden="true"
                      className="pointer-events-none absolute inset-x-2 bottom-[6px] h-[2px] rounded-[2px] bg-[var(--color-info)]"
                    />
                  )}
                </th>
              )}
              <th
                style={{ overflow: 'visible' }}
                className="relative px-4 py-3 whitespace-nowrap"
              >
                <span className="inline-flex items-center gap-1 label">
                  <span className={stuckActive ? 'text-[var(--color-ink)]' : undefined}>
                    滞留
                  </span>
                  {treatAsOverview && (
                    <StuckHeaderFilter
                      value={stuckStages}
                      counts={stuckCounts}
                      onToggle={toggleStuckStage}
                      onClear={() => setStuckStages([])}
                    />
                  )}
                </span>
                {stuckActive && (
                  <span
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-x-3 bottom-[6px] h-[2px] rounded-[2px] bg-[var(--color-info)]"
                  />
                )}
              </th>
              {STAGES.map((s, si) => {
                const isHighlighted = s === highlightStage
                const colStatus = statusByStage[s] ?? []
                const isFilteredCol = treatAsOverview && colStatus.length > 0
                // The stage name is a plain label — the column header doesn't
                // navigate anywhere (the per-stage drill-down wasn't useful from
                // the dashboard). All interaction lives in the filter funnel
                // beside it.
                return (
                  <th
                    key={s}
                    // Override .sheet th { overflow:hidden } so the dropdown
                    // isn't clipped. Header text never overflows, so visible is
                    // safe here.
                    style={{ overflow: 'visible' }}
                    className="relative px-2 py-3 text-center whitespace-nowrap"
                  >
                    <span className="inline-flex items-center justify-center gap-1 text-[12px] font-medium tracking-wider text-[var(--color-ink)]">
                      <span
                        className={
                          isHighlighted || isFilteredCol
                            ? 'font-semibold text-[var(--color-ink)]'
                            : undefined
                        }
                      >
                        {s}
                      </span>
                      {treatAsOverview && (
                        <HeaderFilter
                          stage={s}
                          value={colStatus}
                          counts={
                            statusCountsByStage?.[s] ?? {
                              pending: 0,
                              partial: 0,
                              done: 0,
                              total: 0,
                            }
                          }
                          align={si >= STAGES.length - 2 ? 'right' : 'left'}
                          onToggle={(k) => toggleStageStatus(s, k)}
                          onClear={() => clearStageStatus(s)}
                        />
                      )}
                    </span>
                    {/* Accent bar marks a column with a live filter. */}
                    {isFilteredCol && (
                      <span
                        aria-hidden="true"
                        className="pointer-events-none absolute inset-x-2 bottom-[6px] h-[2px] rounded-[2px] bg-[var(--color-info)]"
                      />
                    )}
                  </th>
                )
              })}
              {showMoney && (
                <th
                  style={{ overflow: 'visible' }}
                  className="relative px-2 py-3 text-center whitespace-nowrap"
                >
                  <span className="inline-flex items-center justify-center gap-1 text-[12px] font-medium tracking-wider text-[var(--color-ink)]">
                    <span className={moneyActive ? 'font-semibold' : undefined}>
                      收款
                    </span>
                    {treatAsOverview && (
                      <MoneyHeaderFilter
                        value={moneyFilter}
                        counts={moneyCounts}
                        onChange={setMoneyFilter}
                      />
                    )}
                  </span>
                  {moneyActive && (
                    <span
                      aria-hidden="true"
                      className="pointer-events-none absolute inset-x-2 bottom-[6px] h-[2px] rounded-[2px] bg-[var(--color-info)]"
                    />
                  )}
                </th>
              )}
              <th
                className="px-4 py-3 label whitespace-nowrap"
                style={{ borderRight: '6px solid transparent' }}
              >
                备注
              </th>
            </tr>
          </thead>
          <tbody>
            {topSpacer > 0 && (
              <tr aria-hidden="true">
                <td colSpan={colSpan} style={{ height: topSpacer, padding: 0 }} />
              </tr>
            )}
            {virtualItems.map((virtualItem) => {
              const item = virtualRows[virtualItem.index]
              if (!item) return null
              if (item.kind === 'divider') {
                return (
                  <tr
                    key={item.key}
                    ref={rowVirtualizer.measureElement}
                    data-index={virtualItem.index}
                    aria-hidden="true"
                  >
                    <td colSpan={colSpan} className="px-4 pt-8 pb-2">
                      <div className="flex items-baseline gap-3 border-t border-[var(--color-border)] pt-4">
                        <span className="label text-[var(--color-ink-3)]">
                          {item.label}
                        </span>
                        <span className="mono text-[11px] text-[var(--color-ink-4)]">
                          {item.sub}
                        </span>
                      </div>
                    </td>
                  </tr>
                )
              }
              const row = item.row
              return (
                <JobRow
                  key={item.key}
                  measureRef={rowVirtualizer.measureElement}
                  virtualIndex={virtualItem.index}
                  row={row}
                  index={item.displayIndex}
                  q={q}
                  isProduction={isProduction}
                  showMoney={showMoney}
                  showBiz={showBiz}
                  highlightStage={highlightStage}
                  tier={item.tier}
                  canEditType={canEditType}
                  jobType={effectiveType(row)}
                  isProduct={effectiveIsProduct(row)}
                  paused={effectiveIsPaused(row)}
                  pauseReason={row.pauseReason}
                  onTypeChange={(next) => setType(row, next)}
                  onProductChange={(next) => setIsProduct(row, next)}
                  onPauseChange={(next, reason) => setPaused(row, next, reason)}
                  pickup={effectiveIsPickup(row)}
                  onPickupChange={(next) => {
                    setPickup(row, next)
                    // 点上待提货 —— 跟着跳到「待提货」那一栏。
                    if (next && showShipTabs) setShipFilter('pickup')
                  }}
                  confirm={effectiveIsConfirm(row)}
                  onConfirmChange={(next) => {
                    setConfirm(row, next)
                    if (next && showShipTabs) setShipFilter('confirm')
                  }}
                />
              )
            })}
            {bottomSpacer > 0 && (
              <tr aria-hidden="true">
                <td colSpan={colSpan} style={{ height: bottomSpacer, padding: 0 }} />
              </tr>
            )}
          </tbody>
        </table>
        {filteredCount === 0 && q.trim() && remoteSearch.pending ? (
          // A query is still out with the server. 未找到 here would be a guess
          // dressed up as an answer — wait for the real one.
          <div className="px-6 py-12 text-center">
            <p className="animate-pulse text-[13px] text-[var(--color-ink-2)]">
              搜索全部工单中…
            </p>
          </div>
        ) : filteredCount === 0 && shipFilter === 'shipped' && pendingShipped ? (
          // 已出货 rows are still streaming in (phase 2 of the board load) —
          // an empty grid here would read as "no shipped orders", a lie.
          <div className="px-6 py-12 text-center">
            <p className="animate-pulse text-[13px] text-[var(--color-ink-2)]">
              已出货工单加载中…
            </p>
          </div>
        ) : filteredCount === 0 && (
          <div className="px-6 py-12 text-center">
            <p className="text-[13px] text-[var(--color-ink-2)]">
              {isStationView
                ? '此刻没有任务 · 上游也没有正在进行的工单'
                : stageFilter
                  ? `${stageFilter} 工段当前无待处理工单`
                  : '无匹配工单'}
            </p>
            <p className="label mt-2 text-[var(--color-ink-3)]">
              {q && treatAsOverview && matchedByText.length > 0
                ? // 这一栏里搜到了, 是被上面的筛选 (商务 / 金额 / 工段…) 挡住的
                  // —— 说「未找到」就是瞎话。
                  `「${SHIP_SCOPE_LABEL[shipFilter]}」里有 ${matchedByText.length} 个 “${q}”，被筛选挡住了 · 点下面清除筛选`
                : q
                ? `未找到 “${q}” · 「${SHIP_SCOPE_LABEL[shipFilter]}」内`
                : statusActive
                  ? `${activeFilterStages
                      .map((s) => `${s} · ${statusByStage[s]!.map((k) => STATUS_LABEL[k]).join('、')}`)
                      .join(' / ')} 暂无工单`
                  : '该范围暂无工单'}
            </p>
            {/* Missed in THIS tab — but the order may well exist one tab over.
                The jump IS the answer, so it sits right under the miss. */}
            {q && (
              <div className="mt-4">
                <ScopeJumpHints
                  hits={otherScopeHits}
                  active={shipFilter}
                  onJump={setShipFilter}
                  approx={remoteSearch.truncated}
                  prominent
                />
              </div>
            )}
            {isFiltered && (
              <button
                type="button"
                onClick={() => {
                  setQ('')
                  setDateFilter({ kind: 'all' })
                  clearStageStatuses()
                  setMoneyFilter('all')
                  setAmountFilter('all')
                  setBizFilter('')
                  setStuckStages([])
                }}
                className="label mt-4 text-[var(--color-ink)] hover:underline underline-offset-4 decoration-[var(--color-ink-3)]"
              >
                清除筛选 ↺
              </button>
            )}
          </div>
        )}
      </div>
      <StickyHorizontalScrollbar containerRef={tableScrollRef} />
      </>
      )}
    </>
  )
}

function searchPlaceholder(jobNoOnly: boolean): string {
  // Short teaser — names the few things people reach for most, plus 人名 as the
  // umbrella for both 客户工程师 and 越侬商务. The full set lives in searchHint,
  // revealed on focus, so the field never grows into a laundry list.
  return jobNoOnly ? '搜索 · 工号 / 产品 / 商务' : '搜索 · 工号 / 客户 / 零件 / 人名'
}

// The complete searchable-field set, revealed under the field while it's
// focused-and-empty. Keeps every field discoverable without bloating the
// placeholder — including the two people the omnibox now matches.
function searchHint(jobNoOnly: boolean): string {
  return jobNoOnly
    ? `可搜 · 工号 · 产品 · ${BRAND.commerceLabel}`
    : '可搜 · 工号 · 客户 · 产品 · 零件 · 合同号 · 料号 · 客户工程师 · 越侬商务'
}

// Two text buttons, no container, no fill — just typography. Active label
// goes ink + semibold with a hairline rule beneath; inactive sits in ink-3.
// The count rides to the right in tiny mono ink-4 so it never competes with
// the label. This matches the 按交期/按工号 sort toggle's restraint, dialed
// up half a notch (tighter underline) because the scope choice is the
// view's top-level pivot, not just an ordering preference.
function ShipFilterToggle({
  active,
  onChange,
  liveCount,
  pausedCount,
  shippedCount,
  reworkCount,
  processCount,
  pickupCount,
  confirmCount,
  alwaysProcess,
  shippedPending,
  shippedFailed,
  onRetryShipped,
}: {
  active: ShipFilter
  onChange: (s: ShipFilter) => void
  liveCount: number
  pausedCount: number
  shippedCount: number
  reworkCount: number
  processCount: number
  pickupCount: number
  confirmCount: number
  /** 能开返工单的人 (商务 / 工程) 一直看得到这一栏 —— 入口在里面。 */
  alwaysProcess?: boolean
  /** Shipped rows still streaming in — show … instead of a partial count. */
  shippedPending?: boolean
  /** Shipped history gave up — the count is incomplete and must not read as fact. */
  shippedFailed?: boolean
  onRetryShipped?: () => void
}) {
  const segments: { key: ShipFilter; label: string; count: number | string }[] = [
    { key: 'live', label: '在产', count: liveCount },
    { key: 'confirm', label: '待确认', count: confirmCount },
    { key: 'pickup', label: '待提货', count: pickupCount },
    {
      key: 'shipped',
      label: '已出货',
      // A failed history load knows nothing about the true count. '?' is the
      // honest answer; a 0 here reads as "no shipped orders exist".
      count: shippedPending ? '…' : shippedFailed ? '?' : shippedCount,
    },
    { key: 'paused', label: '暂停/取消', count: pausedCount },
    // 返工排在最后, 但只在真有活退回来的时候才出现 —— 常态是空的, 空着的一栏
    // 天天摆在那里, 看久了就成了背景。
    ...(reworkCount > 0
      ? [
          {
            key: 'rework' as ShipFilter,
            label: '退货返工',
            count: reworkCount as number | string,
          },
        ]
      : []),
    // 制程返工 —— 厂里自己的返工单, 只为报工; 有才出现。
    ...(processCount > 0 || alwaysProcess
      ? [{ key: 'process' as ShipFilter, label: '制程返工', count: processCount as number | string }]
      : []),
    // 半成品库存 —— 不是一类工单, 一张手记清单; 数字在清单里自己看。
    { key: 'stock', label: '半成品库存', count: '' },
  ]
  return (
    <div role="tablist" aria-label="工单范围" className="mb-6 flex items-baseline gap-x-7">
      {segments.map((s) => {
        const isActive = s.key === active
        return (
          <button
            key={s.key}
            type="button"
            role="tab"
            aria-selected={isActive}
            onClick={() => onChange(s.key)}
            className={`group inline-flex items-baseline gap-1.5 pb-1 transition-colors border-b ${
              isActive
                ? 'border-[var(--color-ink)]'
                : 'border-transparent hover:border-[var(--color-border-strong)]'
            }`}
          >
            <span
              className={`text-[15px] tracking-tight ${
                isActive
                  ? 'font-semibold text-[var(--color-ink)]'
                  : 'font-medium text-[var(--color-ink-3)] group-hover:text-[var(--color-ink-2)]'
              }`}
            >
              {s.label}
            </span>
            <span className="mono text-[11px] text-[var(--color-ink-4)] tabular-nums">
              {s.count}
            </span>
          </button>
        )
      })}
      {shippedFailed && (
        // The board is knowingly short of history. Say it in words next to the
        // tab that's missing rows, with the one-click cure.
        <span className="inline-flex items-baseline gap-2">
          <span className="label text-[var(--color-overdue)]">
            已出货未加载完 · 搜索仍可查全部
          </span>
          {onRetryShipped && (
            <button
              type="button"
              onClick={onRetryShipped}
              className="rounded-[2px] border border-[var(--color-border)] px-2 py-0.5 text-[11px] tracking-wider text-[var(--color-ink-2)] transition-colors hover:bg-[var(--color-active-bg)] hover:text-[var(--color-ink)]"
            >
              重试
            </button>
          )}
        </span>
      )}
    </div>
  )
}

// The same query matched rows in another tab. The list itself never mixes
// scopes — 在产 shows 在产 — so the pointer carries the rest of the truth:
// 「已出货」2 个 →, one click away. Renders nothing when the hit set is
// entirely inside the open tab, which is the ordinary case.
function ScopeJumpHints({
  hits,
  active,
  onJump,
  approx,
  prominent = false,
}: {
  hits: Record<ShipFilter, number> | null
  active: ShipFilter
  onJump: (s: ShipFilter) => void
  /** Server truncated the hit set — the counts are floors, so render n+. */
  approx?: boolean
  /** 空结果下面的那一个 — 它就是答案本身, 所以按按钮画, 不按脚注画。 */
  prominent?: boolean
}) {
  if (!hits) return null
  // 退货返工也要在 —— 漏了它, 正在返工的单子一搜就是「未找到」(于海伟 2026-11-16)。
  const others = (['live', 'confirm', 'pickup', 'shipped', 'paused', 'rework', 'process'] as ShipFilter[]).filter(
    (s) => s !== active && hits[s] > 0,
  )
  if (others.length === 0) return null
  // 搜不到的时候, 这句话是这一屏唯一有用的东西 — 一行灰色脚注太容易被当成
  // "真没有"。这里它是一个按钮: 单子在哪, 有几个, 点一下就过去。
  if (prominent) {
    return (
      <span className="inline-flex flex-wrap items-center justify-center gap-2">
        {others.map((s) => (
          <button
            key={s}
            type="button"
            onClick={() => onJump(s)}
            className="rounded-[2px] bg-[var(--color-ink)] px-4 py-2 text-[13px] font-medium text-[var(--color-surface)] hover:opacity-85"
          >
            「{SHIP_SCOPE_LABEL[s]}」里有 {hits[s]}
            {approx ? '+' : ''} 个 · 去看看
          </button>
        ))}
      </span>
    )
  }
  return (
    <span className="inline-flex items-baseline gap-x-4">
      {others.map((s) => (
        <button
          key={s}
          type="button"
          onClick={() => onJump(s)}
          className="label text-[var(--color-ink-3)] transition-colors hover:text-[var(--color-ink)] hover:underline underline-offset-4 decoration-[var(--color-ink-3)]"
        >
          「{SHIP_SCOPE_LABEL[s]}」
          <span className="mono mx-1 text-[12px] tabular-nums">
            {hits[s]}
            {approx ? '+' : ''}
          </span>
          个 →
        </button>
      ))}
    </span>
  )
}

// Excel-style per-column status filter. A small triangle sits beside each
// 工段 header name; clicking it drops a menu to slice that column's rows by
// state (全部 / 未开始 / 进行中 / 已完成) with live counts. 可以勾好几种 (跟滞留
// 那一列一个手势: 点一下勾上 / 去掉, 点别处收起)。 Once a state is
// picked the trigger becomes a filled funnel and the column lights up (accent
// bar + cool wash). The header itself doesn't navigate — the funnel is the only
// interactive target. Closes on outside-click / Esc.
function HeaderFilter({
  stage,
  value,
  counts,
  align,
  onToggle,
  onClear,
}: {
  stage: Stage
  value: StatusKind[]
  counts: { pending: number; partial: number; done: number; total: number }
  align: 'left' | 'right'
  onToggle: (kind: StatusKind) => void
  onClear: () => void
}) {
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLSpanElement>(null)
  const active = value.length > 0

  useEffect(() => {
    if (!open) return
    const onDoc = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false)
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false)
    }
    document.addEventListener('mousedown', onDoc)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onDoc)
      document.removeEventListener('keydown', onKey)
    }
  }, [open])

  const rows: { key: StatusKind; tone: StatusTone; count: number }[] = [
    { key: 'pending', tone: 'pending', count: counts.pending },
    { key: 'partial', tone: 'warning', count: counts.partial },
    { key: 'done', tone: 'success', count: counts.done },
  ]

  return (
    <span ref={ref} className="relative inline-flex">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={`筛选 ${stage} 状态`}
        title={`按状态筛选 · ${stage}`}
        className={`inline-flex h-4 w-4 items-center justify-center rounded-[2px] transition-colors ${
          active
            ? 'text-[var(--color-info)]'
            : open
              ? 'text-[var(--color-ink)] bg-black/[0.06]'
              : 'text-[var(--color-ink-4)] hover:text-[var(--color-ink-2)] hover:bg-black/[0.04]'
        }`}
      >
        {active ? <FunnelIcon /> : <CaretIcon />}
      </button>
      {open && (
        <div
          role="listbox"
          aria-multiselectable="true"
          aria-label={`${stage} 状态`}
          className={`absolute top-[calc(100%+8px)] z-40 min-w-[148px] overflow-hidden rounded-[2px] border border-[var(--color-border)] bg-[var(--color-surface)] py-1 text-left shadow-[0_10px_34px_-12px_rgba(20,19,15,0.28)] ${
            align === 'right' ? 'right-0' : 'left-0'
          }`}
        >
          <FilterMenuRow
            label="全部"
            count={counts.total}
            active={!active}
            onClick={() => {
              onClear()
              setOpen(false)
            }}
          />
          <div className="my-1 h-px bg-[var(--color-border)]" />
          {rows.map((r) => (
            <FilterMenuRow
              key={r.key}
              label={STATUS_LABEL[r.key]}
              count={r.count}
              tone={r.tone}
              active={value.includes(r.key)}
              onClick={() => onToggle(r.key)}
            />
          ))}
          <p className="border-t border-[var(--color-border)] mt-1 px-3 pt-1.5 pb-0.5 text-[11px] text-[var(--color-ink-4)]">
            可以点好几种 · 点别处收起
          </p>
        </div>
      )}
    </span>
  )
}

// StatusTone, STATUS_TONE_VAR, FilterMenuRow, CaretIcon, FunnelIcon now live in
// ./_status_filter so the in-job part filter shares the exact same primitives.

// 收款 column funnel — the twin of HeaderFilter, but slicing by money state
// instead of work state. This is the "dedicated 财务 view" the boss asked for:
// click 逾期 and the whole board collapses to overdue-unpaid orders, sorted
// most-overdue first. Same mechanic he already drives on every 工段 column.
function MoneyHeaderFilter({
  value,
  counts,
  onChange,
}: {
  value: MoneyFilter
  counts: Record<MoneyFilter, number>
  onChange: (next: MoneyFilter) => void
}) {
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLSpanElement>(null)
  const active = value !== 'all'

  useEffect(() => {
    if (!open) return
    const onDoc = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false)
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false)
    }
    document.addEventListener('mousedown', onDoc)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onDoc)
      document.removeEventListener('keydown', onKey)
    }
  }, [open])

  const rows: { key: MoneyFilter; tone: StatusTone; count: number }[] = [
    { key: 'overdue', tone: 'overdue', count: counts.overdue },
    { key: 'unpaid', tone: 'warning', count: counts.unpaid },
    { key: 'uninvoiced', tone: 'info', count: counts.uninvoiced },
    { key: 'settled', tone: 'success', count: counts.settled },
  ]

  return (
    <span ref={ref} className="relative inline-flex">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label="按收款状态筛选"
        title="按收款状态筛选"
        className={`inline-flex h-4 w-4 items-center justify-center rounded-[2px] transition-colors ${
          active
            ? 'text-[var(--color-info)]'
            : open
              ? 'text-[var(--color-ink)] bg-black/[0.06]'
              : 'text-[var(--color-ink-4)] hover:text-[var(--color-ink-2)] hover:bg-black/[0.04]'
        }`}
      >
        {active ? <FunnelIcon /> : <CaretIcon />}
      </button>
      {open && (
        <div
          role="listbox"
          aria-label="收款状态"
          className="absolute right-0 top-[calc(100%+8px)] z-40 min-w-[148px] overflow-hidden rounded-[2px] border border-[var(--color-border)] bg-[var(--color-surface)] py-1 text-left shadow-[0_10px_34px_-12px_rgba(20,19,15,0.28)]"
        >
          <FilterMenuRow
            label={MONEY_FILTER_LABEL.all}
            count={counts.all}
            active={value === 'all'}
            onClick={() => {
              onChange('all')
              setOpen(false)
            }}
          />
          <div className="my-1 h-px bg-[var(--color-border)]" />
          {rows.map((r) => (
            <FilterMenuRow
              key={r.key}
              label={MONEY_FILTER_LABEL[r.key]}
              count={r.count}
              tone={r.tone}
              active={value === r.key}
              onClick={() => {
                onChange(r.key)
                setOpen(false)
              }}
            />
          ))}
        </div>
      )}
    </span>
  )
}

// 金额 column funnel —— 跟收款那一个同一个样子, 单选。
function AmountHeaderFilter({
  value,
  counts,
  onChange,
}: {
  value: AmountFilter
  counts: Record<AmountFilter, number>
  onChange: (next: AmountFilter) => void
}) {
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLSpanElement>(null)
  const active = value !== 'all'

  useEffect(() => {
    if (!open) return
    const onDoc = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false)
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false)
    }
    document.addEventListener('mousedown', onDoc)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onDoc)
      document.removeEventListener('keydown', onKey)
    }
  }, [open])

  const groups: { key: AmountFilter; tone?: StatusTone }[][] = [
    [{ key: 'unpriced' }],
    [{ key: 'lt10' }, { key: 'lt1w' }, { key: 'w1to5' }, { key: 'gt5w' }],
    [
      { key: 'loss', tone: 'overdue' },
      { key: 'thin', tone: 'warning' },
    ],
  ]

  return (
    <span ref={ref} className="relative inline-flex">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label="按金额筛选"
        title="按金额筛选"
        className={`inline-flex h-4 w-4 items-center justify-center rounded-[2px] transition-colors ${
          active
            ? 'text-[var(--color-info)]'
            : open
              ? 'text-[var(--color-ink)] bg-black/[0.06]'
              : 'text-[var(--color-ink-4)] hover:text-[var(--color-ink-2)] hover:bg-black/[0.04]'
        }`}
      >
        {active ? <FunnelIcon /> : <CaretIcon />}
      </button>
      {open && (
        <div
          role="listbox"
          aria-label="金额"
          className="absolute right-0 top-[calc(100%+8px)] z-40 min-w-[160px] overflow-hidden rounded-[2px] border border-[var(--color-border)] bg-[var(--color-surface)] py-1 text-left shadow-[0_10px_34px_-12px_rgba(20,19,15,0.28)]"
        >
          <FilterMenuRow
            label={AMOUNT_FILTER_LABEL.all}
            count={counts.all}
            active={value === 'all'}
            onClick={() => {
              onChange('all')
              setOpen(false)
            }}
          />
          {groups.map((g, i) => (
            <Fragment key={i}>
              <div className="my-1 h-px bg-[var(--color-border)]" />
              {g.map((r) => (
                <FilterMenuRow
                  key={r.key}
                  label={AMOUNT_FILTER_LABEL[r.key]}
                  count={counts[r.key]}
                  tone={r.tone}
                  active={value === r.key}
                  onClick={() => {
                    onChange(r.key)
                    setOpen(false)
                  }}
                />
              ))}
            </Fragment>
          ))}
        </div>
      )}
    </span>
  )
}

// 商务 column funnel —— 一个人一行, 后面是单数; 跟金额那一个同一个样子。
function BizHeaderFilter({
  value,
  counts,
  onChange,
}: {
  value: string
  counts: [string, number][]
  onChange: (next: string) => void
}) {
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLSpanElement>(null)
  const active = value !== ''

  useEffect(() => {
    if (!open) return
    const onDoc = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false)
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false)
    }
    document.addEventListener('mousedown', onDoc)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onDoc)
      document.removeEventListener('keydown', onKey)
    }
  }, [open])

  const total = counts.reduce((n, [, c]) => n + c, 0)
  const pick = (v: string) => {
    onChange(v)
    setOpen(false)
  }

  return (
    <span ref={ref} className="relative inline-flex">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label="按商务筛选"
        title="按商务筛选"
        className={`inline-flex h-4 w-4 items-center justify-center rounded-[2px] transition-colors ${
          active
            ? 'text-[var(--color-info)]'
            : open
              ? 'text-[var(--color-ink)] bg-black/[0.06]'
              : 'text-[var(--color-ink-4)] hover:text-[var(--color-ink-2)] hover:bg-black/[0.04]'
        }`}
      >
        {active ? <FunnelIcon /> : <CaretIcon />}
      </button>
      {open && (
        <div
          role="listbox"
          aria-label="商务"
          className="absolute left-0 top-[calc(100%+8px)] z-40 max-h-[360px] min-w-[150px] overflow-y-auto rounded-[2px] border border-[var(--color-border)] bg-[var(--color-surface)] py-1 text-left shadow-[0_10px_34px_-12px_rgba(20,19,15,0.28)]"
        >
          <FilterMenuRow label="全部" count={total} active={!active} onClick={() => pick('')} />
          <div className="my-1 h-px bg-[var(--color-border)]" />
          {counts.map(([name, n]) => (
            <FilterMenuRow
              key={name}
              label={name === '—' ? '没填商务' : name}
              count={n}
              active={value === name}
              onClick={() => pick(name)}
            />
          ))}
        </div>
      )}
    </span>
  )
}

// 滞留 column funnel — HeaderFilter / MoneyHeaderFilter 的第三个同胞。工段列
// 的漏斗问的是"这一道做完没有", 这个问的是"这张单卡在哪一道": 选 手工, 板子
// 就只剩下最前面卡在手工的那些单 —— 一张可以直接拿去催的清单。
//
// 这一个是多选的 (另外两个不是): 催活很少只催一道。点一道加一道, 再点一下去
// 掉, 菜单不关 —— 多选就得连着点。选中几道, 漏斗旁边就写几。全部 = 不筛。
function StuckHeaderFilter({
  value,
  counts,
  onToggle,
  onClear,
}: {
  value: Stage[]
  counts: Record<Stage | 'all', number>
  onToggle: (next: Stage) => void
  onClear: () => void
}) {
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLSpanElement>(null)
  const active = value.length > 0

  useEffect(() => {
    if (!open) return
    const onDoc = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false)
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false)
    }
    document.addEventListener('mousedown', onDoc)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onDoc)
      document.removeEventListener('keydown', onKey)
    }
  }, [open])

  return (
    <span ref={ref} className="relative inline-flex">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label="按滞留工序筛选"
        title="按滞留工序筛选"
        className={`inline-flex h-4 w-4 items-center justify-center rounded-[2px] transition-colors ${
          active
            ? 'text-[var(--color-info)]'
            : open
              ? 'text-[var(--color-ink)] bg-black/[0.06]'
              : 'text-[var(--color-ink-4)] hover:text-[var(--color-ink-2)] hover:bg-black/[0.04]'
        }`}
      >
        {active ? <FunnelIcon /> : <CaretIcon />}
      </button>
      {/* 选了几道 — 不打开菜单也看得出来。一道的时候不写数字, 那是废话。 */}
      {value.length > 1 && (
        <span className="mono ml-0.5 text-[10px] tabular-nums text-[var(--color-info)]">
          {value.length}
        </span>
      )}
      {open && (
        <div
          role="listbox"
          aria-multiselectable="true"
          aria-label="滞留工序"
          className="absolute left-0 top-[calc(100%+8px)] z-40 max-h-[60vh] min-w-[148px] overflow-y-auto rounded-[2px] border border-[var(--color-border)] bg-[var(--color-surface)] py-1 text-left shadow-[0_10px_34px_-12px_rgba(20,19,15,0.28)]"
        >
          <FilterMenuRow
            label="全部"
            count={counts.all}
            active={!active}
            onClick={() => {
              onClear()
              setOpen(false)
            }}
          />
          <div className="my-1 h-px bg-[var(--color-border)]" />
          {STUCK_STAGES.map((s) => (
            <FilterMenuRow
              key={s}
              label={s}
              count={counts[s] ?? 0}
              active={value.includes(s)}
              onClick={() => onToggle(s)}
            />
          ))}
          <p className="border-t border-[var(--color-border)] mt-1 px-3 pt-1.5 pb-0.5 text-[11px] text-[var(--color-ink-4)]">
            可以点好几道 · 点别处收起
          </p>
        </div>
      )}
    </span>
  )
}

function JobRow({
  measureRef,
  virtualIndex,
  row,
  index,
  q,
  isProduction,
  showMoney,
  showBiz,
  highlightStage,
  tier,
  canEditType,
  jobType,
  isProduct,
  paused,
  pauseReason,
  onTypeChange,
  onProductChange,
  onPauseChange,
  pickup,
  onPickupChange,
  confirm,
  onConfirmChange,
}: {
  measureRef?: (node: HTMLTableRowElement | null) => void
  virtualIndex?: number
  row: MasterRow
  index: number
  q: string
  isProduction: boolean
  showMoney: boolean
  /** 商务那一栏 (商务 + 工程、编程的人)。 */
  showBiz: boolean
  /** The viewer's own station — used only to scope the elapsed-time chip to
   * one column. Every cell renders its action button regardless. */
  highlightStage?: Stage
  /** Visual tier on the station view:
   *   'mine'     — full color, actionable
   *   'upstream' — opacity-50, "incoming"
   *   'done'     — opacity-40, "recently finished, no longer demanding" */
  tier: 'mine' | 'upstream' | 'done'
  /** Commerce/工程 can edit the job's classification (短期/中期/长期/加急).
   *  Other roles see the chip + stripe read-only. */
  canEditType: boolean
  /** Effective job type after the optimistic overlay. Drives stripe color
   *  + chip label + rush-first sort (sort is done by parent). */
  jobType?: JobType
  isProduct: boolean
  /** 暂停 — effective (post-overlay) on-hold flag + its reason. */
  paused: boolean
  pauseReason?: string
  onTypeChange: (next: JobType | null) => void
  onProductChange: (next: boolean) => void
  onPauseChange: (next: boolean, reason?: string) => void
  /** 待提货 —— 生效后的 (含 overlay)。 */
  pickup: boolean
  onPickupChange: (next: boolean) => void
  /** 待确认 —— 生效后的 (含 overlay)。 */
  confirm: boolean
  onConfirmChange: (next: boolean) => void
}) {
  // 滞留工序 — 最前面那一道还没做完的工段 (lib/master rowStuckStage)。
  const stuckStage = rowStuckStage(row)
  // Timer chip: only for the viewer's own station column, and only when this
  // row is "mine" there (in_progress here, or pending with all priors done).
  // Every stage cell is an action button now (see the STAGES.map below), but
  // the elapsed-time read stays scoped to the home column so rows stay calm.
  const isMineHere = highlightStage
    ? rowIsMineAtStage(row, highlightStage)
    : false
  const timer =
    isMineHere && highlightStage ? rowTimerAtStage(row, highlightStage) : null
  // Returns override the master-grid color/sort while open — effective due
  // date is precomputed on the row. Original ship date stays on the
  // job-detail header.
  const effDue = row.effectiveDueDate
  const ds = dueState(effDue)
  const days = daysFromToday(effDue)
  const stripeColor =
    ds === 'overdue'
      ? 'var(--color-overdue)'
      : ds === 'today'
        ? 'var(--color-warning)'
        : 'transparent'
  const detailHref = `/jobs/${row.id}`
  const rowOpacity =
    tier === 'mine' ? '' : tier === 'upstream' ? 'opacity-50' : 'opacity-40'
  return (
    <tr
      ref={measureRef}
      data-index={virtualIndex}
      style={{
        viewTransitionName: `row-${row.id.replace(/[^a-zA-Z0-9_-]/g, '_')}`,
      }}
      className={`group/row align-middle ${rowOpacity}`}
    >
      <td className="px-3 py-3 text-center mono text-[var(--color-ink-3)] text-[12px]">
        {String(index + 1).padStart(2, '0')}
      </td>
      <td className="px-4 py-3">
        {/* Type chip BEFORE 工号 — square-ish tonal block, carries the
            color signal that the old left stripe used to. The full 工号
            never wraps (`whitespace-nowrap` + reserved column width);
            secondary badges (外协 / 退货) flow to a second row below
            via `flex-wrap` if the row gets too dense. */}
        <div className="flex items-center gap-2 flex-wrap">
          <div className="flex items-center gap-2 flex-nowrap">
            <TypeChip
              jobType={jobType}
              isProduct={isProduct}
              paused={paused}
              pauseReason={pauseReason}
              pickup={pickup}
              confirm={confirm}
              jobNo={row.jobNo}
              canEdit={canEditType}
              canPause
              onChange={onTypeChange}
              onProductChange={onProductChange}
              onPauseChange={onPauseChange}
              onPickupChange={onPickupChange}
              onConfirmChange={onConfirmChange}
            />
            {/* 大单 —— 零件超过 10 项, 或者任一零件数量超过 10 件。这两种
                单不能按平常的节奏排 (一道工序卡住就是一片件一起卡), 所以让
                工号自己红出来, 而不是再加一个小标记挤在这一行里。 */}
            <Link
              href={detailHref}
              title={bigJobReason(row)}
              className={`mono whitespace-nowrap text-[13px] font-medium underline-offset-4 decoration-[var(--color-ink-3)] hover:underline ${
                isBigJob(row)
                  ? 'font-semibold text-[var(--color-overdue)]'
                  : 'text-[var(--color-ink)]'
              }`}
            >
              <Highlight text={row.jobNo} q={q} />
            </Link>
          </div>
          {row.hasOpenOutsource &&
            (() => {
              // 外协's job-level 计划时间 rides inside the badge itself — one
              // element, date = plan, red = the planned return has slipped.
              const wxPlan = row.stagePlan?.['外协']
              // MM-DD, not the M/D plan shorthand — next to n/m rollup cells
              // a "7/3" date reads as a count.
              const wxDate = wxPlan ? wxPlan.slice(5, 10) : ''
              const slipped =
                wxPlan && dueState(wxPlan.slice(0, 10)) === 'overdue'
              return (
                <span
                  className="row-badge"
                  data-tone={slipped ? 'overdue' : 'info'}
                  title={
                    wxPlan
                      ? `此工单有零件正在外协 · 计划 ${wxDate}`
                      : '此工单有零件正在外协'
                  }
                  aria-label="此工单有外协"
                >
                  外协{wxDate ? ` ${wxDate}` : ''}
                </span>
              )
            })()}
          {row.hasOpenInspectionVerdict && (
            <span
              className="row-badge"
              data-tone="overdue"
              title="此工单有零件检验未过 (重做/返修/外修)"
              aria-label="检验异常"
            >
              检验异常
            </span>
          )}
          {/* 图纸变更 — live drawing-change alarm; the headline lives on the
              job-detail banner, this is the row-level pointer to it. */}
          {row.drawingChangeOpen && (
            <span
              className="row-badge"
              data-tone="overdue"
              title={
                row.drawingChangeNote
                  ? `图纸变更 · ${row.drawingChangeNote}`
                  : '客户已修改图纸,请核对最新图纸后再加工'
              }
              aria-label="图纸变更"
            >
              图纸变更
            </span>
          )}
          {row.activeReturn && <ReturnChip ret={row.activeReturn} />}
        </div>
      </td>
      <td className="px-4 py-3">
        <DueCell
          date={effDue}
          state={ds}
          daysOff={days}
          secondaryDate={row.secondaryDueDate}
        />
      </td>
      <td className="px-4 py-3">
        <div className="flex flex-col leading-tight">
          {!isProduction && (
            <span className="text-[13px] font-medium text-[var(--color-ink)]">
              <Highlight text={row.customer} q={q} />
            </span>
          )}
          {/* Production sees 产品 (the part they actually make); commerce/boss
              see 工程师 as the customer-side identifier under the customer name. */}
          <span
            className={
              isProduction
                ? 'text-[13px] font-medium text-[var(--color-ink)]'
                : 'label mt-0.5 normal-case tracking-normal text-[11px] text-[var(--color-ink-3)]'
            }
          >
            <Highlight text={isProduction ? row.product : row.engineer || '—'} q={q} />
          </span>
          {/* 越侬商务 — OUR salesperson, the person the floor calls about this
              order. Production sees it on every row (it's the only contact they
              get, and "who do I ask" is the whole point). Commerce has its own
              商务 column next to this one. */}
          {isProduction && !showBiz ? (
            <span className="label mt-0.5 normal-case tracking-normal text-[11px] text-[var(--color-ink-3)]">
              <Highlight text={row.yuenongBusiness || '—'} q={q} />
            </span>
          ) : null}
          {/* 订单备注 — third faint line, commerce only ("公司名称 / 联系人 /
              订单备注" from the floor's dashboard feedback). */}
          {!isProduction && row.notes ? (
            <span
              className="mt-0.5 text-[11px] text-[var(--color-ink-4)] truncate max-w-[260px]"
              title={row.notes}
            >
              <Highlight text={row.notes} q={q} />
            </span>
          ) : null}
          {/* MatchedComponentsStrip dropped on the lite shape — components
              are not loaded on the master read. Job-detail still shows them. */}
        </div>
      </td>
      {/* 商务 —— 这单是谁接的 (越侬商务), 表头能筛。 */}
      {showBiz && (
        <td className="px-4 py-3 text-[13px] text-[var(--color-ink-2)] whitespace-nowrap">
          <Highlight text={row.yuenongBusiness?.trim() || '—'} q={q} />
        </td>
      )}
      {showMoney && (
        <td className="px-4 py-3 text-right">
          <div className="flex flex-col items-end leading-tight">
            <span
              className={
                typeof row.amountCny === 'number'
                  ? 'mono text-[13px] font-medium text-[var(--color-ink)]'
                  : 'mono text-[13px] text-[var(--color-ink-4)]'
              }
            >
              {formatCny(row.amountCny)}
            </span>
            {row.externalSpendCny !== 0 && (
              <span className="mono text-[10px] text-[var(--color-ink-3)] mt-0.5">
                外 {formatCny(row.externalSpendCny)}
                {typeof row.marginCny === 'number'
                  ? ` · 利 ${formatCny(row.marginCny)}`
                  : ''}
              </span>
            )}
          </div>
        </td>
      )}
      {/* 滞留 — 一句话回答"这张单卡在哪": 最前面那一道还没做完的工段。几十
          个零件里只要有一个还停在手工, 这里就是 手工。整单做完了留一个 —。 */}
      <td className="px-4 py-3">
        {stuckStage ? (
          <span className="text-[13px] font-medium tracking-tight text-[var(--color-ink)] whitespace-nowrap">
            {stuckStage}
          </span>
        ) : (
          <span className="text-[13px] text-[var(--color-ink-4)]">—</span>
        )}
      </td>
      {STAGES.map((stage) => {
        const isHighlighted = stage === highlightStage
        const rollup = rowRollupStage(row, stage)
        // 计划交期 — the stage's planned finish rides in the cell as a small
        // second line until the stage is done (a done cell shows its actual
        // date instead). Read-only here; edited in the job's 排产 band.
        const planned = row.stagePlan?.[stage]
        const planSt = stagePlanState(planned, rollup.kind)
        // The plan rides in the cell's plan rail (bottom band). We now KEEP it
        // for done stages too — the fact-date lives above it, the rail always
        // shows the commitment. planToneClass (see _stage_plan.tsx) gives red
        // for slipping and strong ink for a live commitment; for a done stage
        // we drop to ink-4 (even fainter than its ink-3) so the settled plan
        // recedes and doesn't fight the actual date sitting above it.
        // planSt is null for 'na' cells → no plan → those keep a full slash and
        // no rail, honestly skipping stages that aren't in the route.
        const plan =
          planned && planSt
            ? {
                label: fmtPlanLabel(planned),
                toneClass:
                  planSt.tone === 'done'
                    ? 'text-[var(--color-ink-4)]'
                    : planToneClass(planSt.tone),
              }
            : undefined
        // EVERY stage cell with in-house work is an action button — for every
        // viewer, on every column. One universal cell language:
        //   ▶ not started   → tap starts the whole job here (0/N begun)
        //   ⏸ in progress   → tap finishes; fraction shows done/total
        //   ✓ finished      → tap undoes (with 经手 hover attribution)
        // This is the floor's real behavior formalized: everyone works off the
        // one board, so the one board is operable everywhere. Crucially these
        // cells are NEVER wrapped in a <Link> — drill-down to /jobs/[id] lives
        // on the 工号 link and the non-actionable cells below.
        const cnts = rowStageCounts(row, stage)
        const totalCounted = cnts.inProgress + cnts.pending + cnts.done
        if (totalCounted > 0) {
          // The action button keeps its full-cell tap target; the 排产 date
          // floats over the cell's top edge as a pointer-events-none
          // annotation, same as every RollupCell.
          return (
            <td key={stage} className="p-0 h-[78px]">
              <div className="relative h-full w-full">
                <PlanNote plan={plan} />
                <JobStageActionButton
                  jobId={row.id}
                  stage={stage}
                  inProgress={cnts.inProgress}
                  pending={cnts.pending}
                  done={cnts.done}
                  latestBy={rollup.latestBy}
                  latestDate={rollup.latestDate}
                  // Elapsed-time chip only on the viewer's own station column
                  // — a timer in all ten columns would be noise, not signal.
                  timer={isHighlighted ? timer : null}
                  subdued
                />
              </div>
            </td>
          )
        }
        // Nothing in-house to act on — stage not in route (slash) or fully at
        // the vendor (⏸ 外协). These stay Links so the cell still drills into
        // the job detail.
        return (
          <td key={stage} className="p-0 h-[78px]">
            <Link
              href={detailHref}
              className="block h-full w-full hover:bg-[#f1eee4] transition-colors"
              aria-label={`${row.jobNo} · ${stage}`}
            >
              <RollupCell rollup={rollup} plan={plan} />
            </Link>
          </td>
        )
      })}
      {showMoney && (
        <td className="p-0 h-[78px]">
          <Link
            href={detailHref}
            className="block h-full w-full transition-colors hover:bg-[#f1eee4]"
            aria-label={`${row.jobNo} · 收款`}
          >
            <MoneyCell
              status={row.moneyStatus}
              outstandingCny={row.outstandingCny}
              overdueDays={row.overdueDays}
              settle={row.settle}
            />
          </Link>
        </td>
      )}
      <td
        className="px-3 py-2 align-middle"
        style={{ borderRight: `6px solid ${stripeColor}` }}
        // Click bubbles up from the input — stop the row's hover/link feel.
        onClick={(e) => e.stopPropagation()}
      >
        <JobNotesInline
          jobId={row.id}
          value={row.notes}
          placeholder="备注…"
          className={`text-[12px] ${
            row.notes && row.notes.includes('催')
              ? 'text-[var(--color-overdue)]'
              : 'text-[var(--color-ink-2)]'
          }`}
        />
      </td>
    </tr>
  )
}

// 排序 toggle + an inline range filter.
//   • Idle — single chip "📅 交期 / 生产日". Click expands the filter inline.
//   • Expanded — preset row [今天 · 本周 · 本月] then "从 [date] → 到 [date] ✕".
//     Presets fill both bounds in one click. Each date label opens its own
//     native picker. ✕ both clears the filter AND collapses back to the chip.
// The active preset (if the range matches one) bolds itself so the user gets a
// free "I'm on 本周" readout without parsing the ISO dates.
function SortBar({
  sortMode,
  setSortMode,
  dateFilter,
  setDateFilter,
}: {
  sortMode: SortMode
  setSortMode: (m: SortMode) => void
  dateFilter: DateFilter
  setDateFilter: (f: DateFilter) => void
}) {
  const startRef = useRef<HTMLInputElement>(null)
  const endRef = useRef<HTMLInputElement>(null)
  // UI flag for "user clicked the chip but hasn't picked anything yet". An
  // active filter forces expanded regardless. If the filter is cleared
  // externally (e.g. the overview's 清除筛选 button) the chip stays expanded
  // with empty date labels until the user clicks ✕ — they can also just pick
  // a new range from the open form.
  const [uiExpanded, setUiExpanded] = useState(false)
  const isRange = dateFilter.kind === 'range'
  const expanded = uiExpanded || isRange
  const currentPreset = matchingPreset(dateFilter)
  const inactiveLabel = sortMode === 'jobNo' ? '生产日' : '交期'

  const openPicker = (ref: React.RefObject<HTMLInputElement | null>) => {
    const el = ref.current
    if (!el) return
    if (typeof el.showPicker === 'function') {
      try {
        el.showPicker()
      } catch {
        el.focus()
        el.click()
      }
    } else {
      el.focus()
      el.click()
    }
  }

  const applyPreset = (key: PresetKey) => {
    setDateFilter({ kind: 'range', ...presetRange(key) })
  }

  const onStartChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const v = e.target.value
    if (!v) return
    if (isRange) {
      // Editing start of an active range: clamp so end never falls behind.
      const end = v > dateFilter.end ? v : dateFilter.end
      setDateFilter({ kind: 'range', start: v, end })
    } else {
      // First pick from expanded-but-empty: collapse to single-day. The user
      // can extend via the end label or a preset.
      setDateFilter({ kind: 'range', start: v, end: v })
    }
  }

  const onEndChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const v = e.target.value
    if (!v) return
    if (isRange) {
      // End before start → swap rather than reject (Apple-style forgiveness).
      if (v < dateFilter.start) {
        setDateFilter({ kind: 'range', start: v, end: dateFilter.start })
      } else {
        setDateFilter({ kind: 'range', start: dateFilter.start, end: v })
      }
    } else {
      setDateFilter({ kind: 'range', start: v, end: v })
    }
  }

  const onCollapse = () => {
    setUiExpanded(false)
    setDateFilter({ kind: 'all' })
  }

  return (
    <div className="flex items-baseline gap-x-5 gap-y-2 flex-wrap text-[13px]">
      <SortToggle
        label="按交期"
        active={sortMode === 'due'}
        onClick={() => setSortMode('due')}
      />
      <SortToggle
        label="按工号"
        active={sortMode === 'jobNo'}
        onClick={() => setSortMode('jobNo')}
      />

      {!expanded ? (
        <button
          type="button"
          onClick={() => setUiExpanded(true)}
          aria-label="选择日期范围"
          title={
            sortMode === 'jobNo'
              ? '按生产日筛选 (工号上的日期)'
              : '按交期筛选'
          }
          className="inline-flex items-baseline gap-1.5 text-[var(--color-ink-3)] hover:text-[var(--color-ink)] transition-colors"
        >
          <span className="translate-y-[1px]">
            <CalendarIcon />
          </span>
          <span>{inactiveLabel}</span>
        </button>
      ) : (
        <span className="inline-flex items-baseline gap-x-3 gap-y-1 flex-wrap">
          <span
            className="translate-y-[1px] text-[var(--color-ink-2)]"
            aria-hidden="true"
          >
            <CalendarIcon />
          </span>
          {PRESETS.map((p) => (
            <button
              key={p.key}
              type="button"
              onClick={() => applyPreset(p.key)}
              aria-pressed={currentPreset === p.key}
              className={`transition-colors ${
                currentPreset === p.key
                  ? 'text-[var(--color-ink)] font-semibold'
                  : 'text-[var(--color-ink-3)] hover:text-[var(--color-ink)]'
              }`}
            >
              {p.label}
            </button>
          ))}
          <span className="text-[var(--color-ink-4)]" aria-hidden="true">
            ·
          </span>
          <span className="text-[var(--color-ink-3)]">从</span>
          <DateLabel
            value={isRange ? dateFilter.start : undefined}
            inputRef={startRef}
            onClick={() => openPicker(startRef)}
            onChange={onStartChange}
          />
          <span className="text-[var(--color-ink-3)]" aria-hidden="true">
            →
          </span>
          <span className="text-[var(--color-ink-3)]">到</span>
          <DateLabel
            value={isRange ? dateFilter.end : undefined}
            inputRef={endRef}
            min={isRange ? dateFilter.start : undefined}
            onClick={() => openPicker(endRef)}
            onChange={onEndChange}
          />
          <button
            type="button"
            onClick={onCollapse}
            aria-label="清除并收起日期筛选"
            className="inline-flex h-4 w-4 items-center justify-center rounded-[2px] text-[var(--color-ink-3)] hover:text-[var(--color-ink)] transition-colors"
          >
            <ClearIcon />
          </button>
        </span>
      )}
    </div>
  )
}

// A clickable date label that hides a native <input type="date"> directly
// behind itself. The hidden input is positioned absolutely over the button so
// the native picker pops up at the button's location (not floating elsewhere
// in the bar). showPicker() drives the open; the visible text is the
// formatted M月D日 (or "选择" placeholder).
function DateLabel({
  value,
  inputRef,
  min,
  onClick,
  onChange,
}: {
  value?: string
  inputRef: React.RefObject<HTMLInputElement | null>
  min?: string
  onClick: () => void
  onChange: (e: React.ChangeEvent<HTMLInputElement>) => void
}) {
  return (
    <span className="relative inline-flex items-baseline">
      <button
        type="button"
        onClick={onClick}
        className={`inline-flex items-baseline gap-0.5 transition-colors ${
          value
            ? 'mono font-medium text-[var(--color-ink)] hover:opacity-70'
            : 'text-[var(--color-ink-3)] hover:text-[var(--color-ink)]'
        }`}
      >
        <span>{value ? formatPickedDate(value) : '选择'}</span>
        <span
          className="text-[var(--color-ink-4)] text-[9px] translate-y-[-2px]"
          aria-hidden="true"
        >
          ▼
        </span>
      </button>
      <input
        ref={inputRef}
        type="date"
        value={value ?? ''}
        min={min}
        onChange={onChange}
        className="absolute inset-0 opacity-0 pointer-events-none"
        tabIndex={-1}
        aria-hidden="true"
      />
    </span>
  )
}

function SortToggle({
  label,
  active,
  onClick,
}: {
  label: string
  active: boolean
  onClick: () => void
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={`inline-flex items-baseline gap-1 transition-colors ${
        active
          ? 'text-[var(--color-ink)] font-semibold'
          : 'text-[var(--color-ink-3)] hover:text-[var(--color-ink)]'
      }`}
    >
      <span>{label}</span>
    </button>
  )
}

function Highlight({ text, q }: { text: string; q: string }) {
  const query = q.trim()
  if (!query) return <>{text}</>
  const lowerText = text.toLowerCase()
  const lowerQ = query.toLowerCase()
  const idx = lowerText.indexOf(lowerQ)
  if (idx === -1) return <>{text}</>
  return (
    <>
      {text.slice(0, idx)}
      <mark className="bg-[var(--color-warning-soft)] text-[var(--color-ink)] px-0.5 rounded-[2px]">
        {text.slice(idx, idx + query.length)}
      </mark>
      {text.slice(idx + query.length)}
    </>
  )
}

function CalendarIcon() {
  return (
    <svg
      width="13"
      height="13"
      viewBox="0 0 14 14"
      fill="none"
      aria-hidden="true"
    >
      <rect
        x="1.5"
        y="2.5"
        width="11"
        height="10"
        rx="1"
        stroke="currentColor"
        strokeWidth="1.2"
      />
      <line
        x1="1.5"
        y1="5.5"
        x2="12.5"
        y2="5.5"
        stroke="currentColor"
        strokeWidth="1.2"
      />
      <line
        x1="4.5"
        y1="1"
        x2="4.5"
        y2="3.5"
        stroke="currentColor"
        strokeWidth="1.2"
        strokeLinecap="round"
      />
      <line
        x1="9.5"
        y1="1"
        x2="9.5"
        y2="3.5"
        stroke="currentColor"
        strokeWidth="1.2"
        strokeLinecap="round"
      />
    </svg>
  )
}

function ClearIcon() {
  return (
    <svg
      width="10"
      height="10"
      viewBox="0 0 12 12"
      fill="none"
      aria-hidden="true"
    >
      <path
        d="M3 3 L9 9 M9 3 L3 9"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinecap="round"
      />
    </svg>
  )
}
