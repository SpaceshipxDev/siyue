'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import { formatCny, PICK_WORKER_STAGES, STAGES, type Stage } from '@/lib/data'
import { REPORT_VIEWS, type ReportView } from '@/lib/report-view'
import { proxiedStorageUrl } from '@/lib/storage-url'
import { withBase } from '@/lib/base-path'
import { PersonSearch, type RosterPerson } from './_person_search'
import { mutate } from '@/lib/mutate'
import { showToast } from '../_toast'

// 报工 — the whole page, client-driven. Switching station / period and
// expanding a person are all local + tiny fetches (no full-page navigation),
// so it feels instant. People (who affected this stage) is the hero; 停留超期
// sits quietly at the bottom; 导出报表 serializes the aggregate so a month
// export is always complete.
//
// 找人 (PersonSearch) scopes everything to one 经手人: totals, the list (opened
// straight to their work), and 导出 — so "王雪梅 · 本月" is two clicks and one
// Excel file.

const NUM = new Intl.NumberFormat('zh-CN')
// Money cells carry the exact amount, to the 分 — float noise trimmed, nothing rounded away.
const toCents = (n: number) => Math.round(n * 100) / 100
type Gran = 'day' | 'week' | 'month'

type Person = {
  actorName: string
  finishes: number
  starts: number
  pieces: number
  valueCny: number
  unpriced: number
  /** 在制 — 这段时间报了、但那道工序还没做完的件数。工序一做完就挪进件次。 */
  pendingPieces?: number
  lastActiveTs?: string
}
/** 个人报工 —— 操机、喷漆报工时选的人, 跟账号那张表各算各的。 */
type PersonOut = {
  name: string
  finishes: number
  pieces: number
  lastTs: string
  items: {
    partId: string
    jobId: string
    jobNo: string
    customer: string
    partName: string
    stage: string
    qty: number
    partQty: number
    at: string
    valueCny: number
  }[]
  valueCny: number
}
/** 班组对账 —— 一个班组账号: 账号记了多少钱、分到个人多少、没选人的那几道。 */
type ReconcileOut = {
  actor: string
  totalCny: number
  assignedCny: number
  unassigned: { jobId: string; jobNo: string; partName: string; stage: string; qty: number; valueCny: number; at: string }[]
}
type StuckPart = {
  partId: string
  partName: string
  partNo?: string
  jobId: string
  jobNo: string
  customer: string
  qty: number
  doneQty?: number
  daysHere: number
  imageUrl?: string
}
type DrillComponent = {
  ts: string
  stage: Stage
  partName: string
  qty: number
  valueCny: number
  unpriced: boolean
  imageUrl?: string
  partId?: string
  shared?: boolean
  pending?: boolean
  /** 在制那几件所在零件的总件数 —— 改在制金额时换算成整道的金额。 */
  fullQty?: number
  /** 金额于海伟手改过 (lib/report-value)。 */
  edited?: boolean
  /** 分了工, 金额只是这个人那一份。 */
  split?: boolean
}
type DrillJob = {
  jobId: string
  jobNo: string
  customer: string
  finishes: number
  pieces: number
  valueCny: number
  components: DrillComponent[]
}

export function ReportClient({
  initialStage,
  initialGran,
  initialAnchor,
  initialWorker,
  todayStr,
  showMoney,
  showAmount = false,
  showRate = false,
  canFix = false,
}: {
  initialStage: ReportView | null
  initialGran: Gran
  initialAnchor: string
  initialWorker: string | null
  todayStr: string
  /** 经手金额 —— 商务 + 于海伟的工程号 (lib/auth canSeeReportValue)。 */
  showMoney: boolean
  /** 导出里的订单金额 —— 只给商务。 */
  showAmount?: boolean
  /** 「按5%」那几个字 —— 只有老板和于海伟 (lib/auth canSeeHandledValue); 金额照旧。 */
  showRate?: boolean
  /** 改·删报工记录 (商务于海伟)。 */
  canFix?: boolean
}) {
  const [stage, setStage] = useState<ReportView | null>(initialStage)
  const [gran, setGran] = useState<Gran>(initialGran)
  const [anchor, setAnchor] = useState<string>(initialAnchor)
  const [worker, setWorker] = useState<string | null>(initialWorker)

  const { from, to } = rangeOf(anchor, gran)

  const [people, setPeople] = useState<Person[]>([])
  const [persons, setPersons] = useState<PersonOut[]>([])
  const [reconcile, setReconcile] = useState<ReconcileOut[]>([])
  const [stuck, setStuck] = useState<StuckPart[]>([])
  const [stuckDays, setStuckDays] = useState(5)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  // 改了一条报工 → 整页重新取一遍 (总数、明细一起对上)。
  const [reload, setReload] = useState(0)
  const onChanged = useCallback(() => setReload((n) => n + 1), [])

  // Per-worker drill cache, cleared whenever the window/station changes.
  const [open, setOpen] = useState<string | null>(initialWorker)
  const [drills, setDrills] = useState<Record<string, DrillJob[]>>({})
  const drillReq = useRef(0)

  // 找人 roster — fetched once, range-independent, so the dropdown is full the
  // first time it is clicked no matter which period is showing.
  const [roster, setRoster] = useState<RosterPerson[]>([])
  const [rosterLoading, setRosterLoading] = useState(true)
  useEffect(() => {
    let alive = true
    fetch(withBase('/api/report?mode=roster'), { cache: 'no-store' })
      .then((r) => r.json())
      .then((d) => {
        if (alive && d.ok) setRoster(d.roster ?? [])
      })
      .catch(() => {})
      .finally(() => alive && setRosterLoading(false))
    return () => {
      alive = false
    }
  }, [])

  // Keep the URL in sync (shareable / refresh-stable) without a navigation.
  useEffect(() => {
    const q = new URLSearchParams()
    if (stage) q.set('stage', stage)
    if (gran !== 'day') q.set('g', gran)
    if (anchor !== todayStr) q.set('d', anchor)
    if (worker) q.set('w', worker)
    const s = q.toString()
    window.history.replaceState(null, '', s ? `/report?${s}` : '/report')
  }, [stage, gran, anchor, worker, todayStr])

  // A selected 经手人 stays expanded across period / station changes, so
  // stepping ◂ ▸ walks through their weeks without re-clicking their row.
  const workerRef = useRef(worker)
  workerRef.current = worker

  // Fetch the summary whenever station / period changes. Stale responses are
  // dropped so fast clicking never flashes the wrong data.
  useEffect(() => {
    let alive = true
    setLoading(true)
    setError(null)
    setOpen(workerRef.current)
    setDrills({})
    const q = new URLSearchParams({ from, to })
    if (stage) q.set('stage', stage)
    fetch(withBase(`/api/report?${q.toString()}`), { cache: 'no-store' })
      .then((r) => r.json())
      .then((d) => {
        if (!alive) return
        if (!d.ok) throw new Error(d.error || '加载失败')
        setPeople(d.people ?? [])
        setPersons(d.persons ?? [])
        setReconcile(d.reconcile ?? [])
        setStuck(d.stuck ?? [])
        setStuckDays(d.stuckDays ?? 5)
      })
      .catch((e) => alive && setError(String(e.message || e)))
      .finally(() => alive && setLoading(false))
    return () => {
      alive = false
    }
  }, [stage, from, to, reload])

  const toggleWorker = useCallback(
    (name: string) => {
      setOpen((cur) => (cur === name ? null : name))
    },
    [],
  )

  // Load the open person's drill (from the summary list or the 找人 filter).
  useEffect(() => {
    if (!open || drills[open]) return
    const name = open
    const req = ++drillReq.current
    const q = new URLSearchParams({ from, to, w: name })
    if (stage) q.set('stage', stage)
    fetch(withBase(`/api/report?${q.toString()}`), { cache: 'no-store' })
      .then((r) => r.json())
      .then((d) => {
        if (req !== drillReq.current) return
        if (d.ok) setDrills((prev) => ({ ...prev, [name]: d.jobs ?? [] }))
      })
      .catch(() => {})
  }, [open, drills, from, to, stage])

  // One 经手人 selected → the page IS that person: totals, list and 导出 all
  // narrow to them.
  const shown = worker ? people.filter((p) => p.actorName === worker) : people
  const counts = new Map(people.map((p) => [p.actorName, p.finishes]))

  const totals = shown.reduce(
    (a, p) => {
      a.finishes += p.finishes
      a.pieces += p.pieces
      a.valueCny = toCents(a.valueCny + toCents(p.valueCny))
      a.pending += p.pendingPieces ?? 0
      return a
    },
    { finishes: 0, pieces: 0, valueCny: 0, pending: 0 },
  )

  const nextDisabled = to >= todayStr

  return (
    <div className="flex flex-col gap-8">
      {/* period + totals + export */}
      <div className="flex flex-wrap items-end justify-between gap-6">
        <div className="flex items-baseline gap-8">
          {/* 完成工序, not 完成零件 — this counts 报工 taps. One part crossing
              编程 then 操机 is 2 here, and its pieces are counted once per pass
              (hence 件次). Calling either one "零件" overstated output ~2×. */}
          <Totaled label="完成工序" value={NUM.format(totals.finishes)} sub={`${NUM.format(totals.pieces)} 件次`} />
          {/* 在制 — 报了几件, 那道工序还没做完。两个班做同一个产品时, 先做
              的那个班本来在这一页上一个字都看不到。工序一做完, 这几件就挪
              到左边的件次里去, 两栏各算各的。 */}
          {totals.pending > 0 && (
            <Totaled label="在制报工" value={`${NUM.format(totals.pending)} 件`} />
          )}
          {showMoney && <Totaled label={valueLabel(showRate)} value={formatCny(totals.valueCny)} />}
        </div>
        <div className="flex items-center gap-3">
          <PeriodBar
            gran={gran}
            readout={readout(anchor, gran)}
            nextDisabled={nextDisabled}
            containsToday={from <= todayStr && todayStr <= to}
            onGran={(g) => setGran(g)}
            onStep={(dir) => setAnchor((a) => shift(a, gran, dir))}
            onToday={() => setAnchor(todayStr)}
          />
          <ExportButton
            stage={stage}
            worker={worker}
            from={from}
            to={to}
            showMoney={showMoney}
            showAmount={showAmount}
            showRate={showRate}
            hasData={shown.length > 0}
            stuck={worker ? [] : stuck}
          />
        </div>
      </div>

      {/* 找人 + station chips — the two filters, one row */}
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <PersonSearch
          roster={roster}
          loading={rosterLoading}
          value={worker}
          counts={counts}
          onChange={(name) => {
            setWorker(name)
            setOpen(name)
          }}
        />
        <StationChips current={stage} onSelect={setStage} />
      </div>

      {/* ① people — the hero */}
      <PeopleList
        showRate={showRate}
        loading={loading}
        error={error}
        people={shown}
        worker={worker}
        showMoney={showMoney}
        open={open}
        drills={drills}
        onToggle={toggleWorker}
        canFix={canFix}
        onChanged={onChanged}
      />

      {/* 个人报工 — 操机、喷漆选的人, 账号表照旧, 这里另列一张。 */}
      <PersonOutputList
        showRate={showRate}
        persons={worker ? persons.filter((p) => p.name === worker) : persons}
        stage={stage}
        exportName={`${worker ?? stage ?? '全部'}_${from === to ? from : `${from}_${to}`}`}
        showMoney={showMoney}
        canFix={canFix}
        onChanged={onChanged}
      />

      {/* 班组对账 —— 账号报工 = 分到个人 + 没选人 (于海伟 2026-12-09)。 */}
      {showMoney && (
        <ReconcileBlock rows={worker ? reconcile.filter((r) => r.actor === worker) : reconcile} />
      )}

      {/* ② 停留超期 — quiet, at the bottom, station-scoped (not a person's). */}
      {stage && !worker && stuck.length > 0 && <StuckBlock stage={stage} stuck={stuck} stuckDays={stuckDays} />}
    </div>
  )
}

// --- people ------------------------------------------------------------------

function PeopleList({
  loading,
  error,
  people,
  worker,
  showMoney,
  showRate,
  open,
  drills,
  onToggle,
  canFix,
  onChanged,
}: {
  loading: boolean
  error: string | null
  people: Person[]
  worker: string | null
  showMoney: boolean
  showRate: boolean
  open: string | null
  drills: Record<string, DrillJob[]>
  onToggle: (name: string) => void
  canFix: boolean
  onChanged: () => void
}) {
  // 经手金额（按5%）needs more than the old 120px — the （按5%）suffix wraps otherwise.
  const cols = showMoney
    ? 'grid-cols-[1fr_120px_72px_72px_150px_110px]'
    : 'grid-cols-[1fr_120px_72px_72px_110px]'

  if (error) {
    return <p className="py-16 text-center text-[13px] text-[var(--color-overdue)]">加载失败：{error}</p>
  }
  if (loading && people.length === 0) {
    return <p className="py-16 text-center text-[13px] text-[var(--color-ink-3)]">加载中…</p>
  }
  if (!loading && people.length === 0) {
    return (
      <p className="py-16 text-center text-[13px] text-[var(--color-ink-3)]">
        {worker ? `${worker} 此周期暂无产出` : '此周期暂无产出'}
      </p>
    )
  }

  return (
    <div className={`rounded-[2px] border border-[var(--color-border)] overflow-hidden ${loading ? 'opacity-60' : ''}`}>
      <div className={`grid ${cols} gap-x-6 border-b border-[var(--color-border)] bg-[var(--color-surface)] px-3 py-2`}>
        <span className="label">姓名</span>
        <span className="label text-right">完成工序</span>
        <span className="label text-right">在制</span>
        <span className="label text-right">开始</span>
        {showMoney && <span className="label text-right whitespace-nowrap">{valueLabel(showRate)}</span>}
        <span className="label text-right">最后活动</span>
      </div>
      <ul>
        {people.map((p) => {
          const active = open === p.actorName
          return (
            <li key={p.actorName} className="border-b border-[var(--color-border)] last:border-0">
              <button
                type="button"
                onClick={() => onToggle(p.actorName)}
                aria-expanded={active}
                className={`grid ${cols} w-full gap-x-6 items-baseline px-3 py-3.5 text-left transition-colors ${
                  active ? 'bg-[var(--color-active-bg)]' : 'hover:bg-[var(--color-surface)]'
                }`}
              >
                <span className="flex items-baseline gap-2 min-w-0">
                  <Caret open={active} />
                  <span className="truncate text-[15px] text-[var(--color-ink)]">{p.actorName}</span>
                  {showMoney && p.unpriced > 0 && (
                    <span className="shrink-0 text-[10px] tabular-nums tracking-wide text-[var(--color-warning)]">
                      {p.unpriced} 未定价
                    </span>
                  )}
                </span>
                <span className="text-right tabular-nums">
                  <span className="text-[16px] font-semibold text-[var(--color-ink)]">{NUM.format(p.finishes)}</span>
                  <span className="ml-1.5 text-[11px] text-[var(--color-ink-3)]">· {NUM.format(p.pieces)} 件</span>
                </span>
                <span className="text-right text-[14px] tabular-nums text-[var(--color-warning)]">
                  {p.pendingPieces ? NUM.format(p.pendingPieces) : '—'}
                </span>
                <span className="text-right text-[14px] tabular-nums text-[var(--color-ink-2)]">{NUM.format(p.starts)}</span>
                {showMoney && (
                  <span className="text-right text-[14px] tabular-nums text-[var(--color-ink-2)]">{formatCny(p.valueCny)}</span>
                )}
                <span className="text-right label tabular-nums text-[var(--color-ink-3)]">
                  {p.lastActiveTs ? fmtTs(p.lastActiveTs) : '—'}
                </span>
              </button>
              {active && (
                <Drill
                  jobs={drills[p.actorName]}
                  showMoney={showMoney}
                  actor={p.actorName}
                  canFix={canFix}
                  onChanged={onChanged}
                />
              )}
            </li>
          )
        })}
      </ul>
    </div>
  )
}

function Drill({
  jobs,
  showMoney,
  actor,
  canFix,
  onChanged,
}: {
  jobs?: DrillJob[]
  showMoney: boolean
  actor: string
  canFix: boolean
  onChanged: () => void
}) {
  // 改金额 (商务于海伟) 放在工单那一行的金额上 (于海伟 2026-11-05): 一张单
  // 只有一条就直接改; 好几条的, 点一下才在每条后面摊开各自的金额。
  const fixMoney = canFix && showMoney
  const [spread, setSpread] = useState<string | null>(null)
  // 在制那几行、分了工的那几行也能改 (于海伟 2026-12-13 / 12-18: 这个价格改
  // 不了) —— 改的还是这一道整道的金额 (lib/report-value), 填的是这几件的钱, 按
  // 件数比例换算过去; 别人那一份、剩下的件也按这个价算。
  const partial = (c: DrillComponent) => !!(c.pending || c.split || c.shared)
  const canEditLine = (c: DrillComponent) =>
    !!c.partId && (!partial(c) || (!!c.fullQty && c.qty > 0))
  const saveLine = (c: DrillComponent, valueCny: number | null) =>
    mutate({
      kind: 'setReportValue',
      partId: c.partId,
      stage: c.stage,
      valueCny:
        valueCny !== null && partial(c) && c.fullQty && c.qty > 0
          ? Math.round(((valueCny * c.fullQty) / c.qty) * 100) / 100
          : valueCny,
    })
  return (
    <div className="bg-[var(--color-surface)] px-3 md:px-5 py-4 border-t border-[var(--color-border)]">
      {jobs === undefined ? (
        <p className="py-2 text-[12px] text-[var(--color-ink-3)]">加载中…</p>
      ) : jobs.length === 0 ? (
        <p className="py-2 text-[12px] text-[var(--color-ink-3)]">此周期无完成记录</p>
      ) : (
        <div className="flex flex-col gap-4">
          {jobs.map((j) => (
            <div key={j.jobId}>
              <div className="flex items-baseline justify-between gap-4 mb-1.5">
                <Link href={`/jobs/${j.jobId}`} className="text-[13px] group">
                  <span className="tabular-nums text-[var(--color-ink)] group-hover:underline">{j.jobNo || '—'}</span>
                  <span className="mx-1.5 text-[var(--color-ink-4)]">·</span>
                  <span className="text-[var(--color-ink-3)]">{j.customer}</span>
                </Link>
                <span className="flex shrink-0 items-baseline text-[11px] tabular-nums text-[var(--color-ink-3)]">
                  {NUM.format(j.finishes)} 件零件
                  {fixMoney && j.components.length === 1 && canEditLine(j.components[0]) ? (
                    <>
                      <span className="mx-1">·</span>
                      <ValueCell
                        value={j.valueCny}
                        edited={!!j.components[0].edited}
                        editable
                        onSave={(valueCny) => saveLine(j.components[0], valueCny)}
                        onChanged={onChanged}
                      />
                    </>
                  ) : fixMoney && j.components.some(canEditLine) ? (
                    <>
                      <span className="mx-1">·</span>
                      <button
                        type="button"
                        onClick={() => setSpread(spread === j.jobId ? null : j.jobId)}
                        title="分开改每一条的金额"
                        className="tabular-nums text-[var(--color-ink-2)] underline decoration-dotted decoration-[var(--color-ink-4)] underline-offset-[3px] hover:text-[var(--color-ink)]"
                      >
                        {formatCny(j.valueCny)}
                        {j.components.some((c) => c.edited) && (
                          <span className="ml-1 text-[10px] text-[var(--color-warning)]">改</span>
                        )}
                      </button>
                    </>
                  ) : showMoney && j.valueCny > 0 ? (
                    ` · ${formatCny(j.valueCny)}`
                  ) : null}
                </span>
              </div>
              <ul className="flex flex-col gap-0.5 pl-1">
                {j.components.map((c, i) => (
                  <li key={`${c.partName}-${c.ts}-${i}`} className="group/fix flex items-center gap-2.5 text-[12.5px] text-[var(--color-ink-2)]">
                    <Thumb src={c.imageUrl} size={20} />
                    {c.pending ? (
                      <span className="text-[var(--color-warning)]">在制{c.stage}</span>
                    ) : (
                      <span className="text-[var(--color-success)]">完成{c.stage}</span>
                    )}
                    <span className="text-[var(--color-ink)]">{c.partName}</span>
                    <span className="tabular-nums text-[var(--color-ink-3)]">×{c.qty}</span>
                    {fixMoney && spread === j.jobId && (
                      <ValueCell
                        className="ml-auto"
                        value={c.valueCny}
                        edited={!!c.edited}
                        editable={canEditLine(c)}
                        onSave={(valueCny) => saveLine(c, valueCny)}
                        onChanged={onChanged}
                      />
                    )}
                    <span className={`${fixMoney && spread === j.jobId ? '' : 'ml-auto '}tabular-nums text-[var(--color-ink-4)]`}>{fmtTs(c.ts)}</span>
                    {canFix && c.partId && !c.shared ? (
                      <FixControls
                        name={actor}
                        deleteHint="删掉这条完成？这一道会退回进行中"
                        onSave={({ name }) =>
                          mutate({ kind: 'fixReportFinish', action: 'rename', jobId: j.jobId, partId: c.partId, stage: c.stage, name })
                        }
                        onDelete={() =>
                          mutate({ kind: 'fixReportFinish', action: 'delete', jobId: j.jobId, partId: c.partId, stage: c.stage })
                        }
                        onChanged={onChanged}
                      />
                    ) : null}
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

// --- 个人报工 -------------------------------------------------------------------

function PersonOutputList({
  persons,
  stage,
  exportName,
  showMoney,
  showRate,
  canFix,
  onChanged,
}: {
  persons: PersonOut[]
  stage: ReportView | null
  /** 文件名里 周期 / 人 / 工段 那一截。 */
  exportName: string
  showMoney: boolean
  showRate: boolean
  canFix: boolean
  onChanged: () => void
}) {
  const [open, setOpen] = useState<string | null>(null)
  if (persons.length === 0) return null
  // 看得到钱的多一列金额 —— 好跟账号那张、下面的班组对账对着看。
  const cols = showMoney ? 'grid-cols-[1fr_120px_110px_110px]' : 'grid-cols-[1fr_120px_110px]'
  return (
    <section>
      <div className="mb-3 flex items-baseline gap-2">
        <h2 className="text-[13px] font-medium tracking-tight text-[var(--color-ink-2)]">个人报工</h2>
        <span className="label text-[var(--color-ink-3)]">{stage ?? PICK_WORKER_STAGES.join(' · ')} · 报工时选的人</span>
        <span className="ml-auto">
          <PersonExportButton persons={persons} showMoney={showMoney} showRate={showRate} name={exportName} />
        </span>
      </div>
      <div className="rounded-[2px] border border-[var(--color-border)] overflow-hidden">
        <div className={`grid ${cols} gap-x-6 border-b border-[var(--color-border)] bg-[var(--color-surface)] px-3 py-2`}>
          <span className="label">姓名</span>
          <span className="label text-right">完成工序</span>
          {showMoney && <span className="label text-right">{valueLabel(showRate)}</span>}
          <span className="label text-right">最后</span>
        </div>
        <ul>
          {persons.map((p) => {
            const active = open === p.name
            return (
              <li key={p.name} className="border-b border-[var(--color-border)] last:border-0">
                <button
                  type="button"
                  onClick={() => setOpen(active ? null : p.name)}
                  aria-expanded={active}
                  className={`grid ${cols} w-full gap-x-6 items-baseline px-3 py-3 text-left transition-colors ${
                    active ? 'bg-[var(--color-active-bg)]' : 'hover:bg-[var(--color-surface)]'
                  }`}
                >
                  <span className="flex items-baseline gap-2 min-w-0">
                    <Caret open={active} />
                    <span className="truncate text-[15px] text-[var(--color-ink)]">{p.name}</span>
                  </span>
                  <span className="text-right tabular-nums">
                    <span className="text-[16px] font-semibold text-[var(--color-ink)]">{NUM.format(p.finishes)}</span>
                    <span className="ml-1.5 text-[11px] text-[var(--color-ink-3)]">· {NUM.format(p.pieces)} 件</span>
                  </span>
                  {showMoney && (
                    <span className="text-right text-[14px] tabular-nums text-[var(--color-ink-2)]">{formatCny(p.valueCny)}</span>
                  )}
                  <span className="text-right label tabular-nums text-[var(--color-ink-3)]">{fmtTs(p.lastTs)}</span>
                </button>
                {active && (
                  <ul className="flex flex-col gap-0.5 bg-[var(--color-surface)] px-3 md:px-5 py-3 border-t border-[var(--color-border)]">
                    {p.items.map((it, i) => (
                      <li key={`${it.jobId}-${it.partName}-${it.at}-${i}`} className="group/fix flex items-baseline gap-2.5 text-[12.5px] text-[var(--color-ink-2)]">
                        <span className="text-[var(--color-success)]">{it.stage}</span>
                        {it.jobId ? (
                          <Link href={`/jobs/${it.jobId}`} className="tabular-nums text-[var(--color-ink-3)] hover:text-[var(--color-ink)] hover:underline">
                            {it.jobNo || '—'}
                          </Link>
                        ) : null}
                        <span className="truncate text-[var(--color-ink)]">{it.partName || '—'}</span>
                        <span className="tabular-nums text-[var(--color-ink-3)]">
                          ×{NUM.format(it.qty)}
                          {it.partQty && it.qty !== it.partQty ? ` / ${NUM.format(it.partQty)}` : ''}
                        </span>
                        <span className="ml-auto shrink-0 tabular-nums text-[var(--color-ink-4)]">{fmtTs(it.at)}</span>
                        {canFix && it.partId ? (
                          <FixControls
                            name={p.name}
                            qty={it.qty}
                            deleteHint="删掉这个人的这一份？"
                            onSave={({ name, qty }) =>
                              mutate({ kind: 'fixPersonShare', partId: it.partId, stage: it.stage, name: p.name, to: name, qty })
                            }
                            onDelete={() =>
                              mutate({ kind: 'fixPersonShare', action: 'delete', partId: it.partId, stage: it.stage, name: p.name })
                            }
                            onChanged={onChanged}
                          />
                        ) : null}
                      </li>
                    ))}
                  </ul>
                )}
              </li>
            )
          })}
        </ul>
      </div>
    </section>
  )
}

// --- 班组对账 -------------------------------------------------------------------
//
// 班组账号 (金属操机、塑料操机那几个) 按 ✓ 时可以选人, 也可以跳过。选了人的那
// 份进个人报工, 跳过的只记在账号上 —— 两张表的数差的就是这一块。这里一个账号
// 一行: 账号报工 = 分到个人 + 没选人, 点开看没选人的是哪几道, 去工单上补分工。
function ReconcileBlock({ rows }: { rows: ReconcileOut[] }) {
  const [open, setOpen] = useState<string | null>(null)
  if (rows.length === 0) return null
  const cols = 'grid-cols-[1fr_120px_120px_120px]'
  return (
    <section>
      <div className="mb-3 flex items-baseline gap-2">
        <h2 className="text-[13px] font-medium tracking-tight text-[var(--color-ink-2)]">班组对账</h2>
        <span className="label text-[var(--color-ink-3)]">账号报工 = 分到个人 + 没选人（按 ✓ 时跳过了）</span>
      </div>
      <div className="rounded-[2px] border border-[var(--color-border)] overflow-hidden">
        <div className={`grid ${cols} gap-x-6 border-b border-[var(--color-border)] bg-[var(--color-surface)] px-3 py-2`}>
          <span className="label">账号</span>
          <span className="label text-right">账号报工</span>
          <span className="label text-right">分到个人</span>
          <span className="label text-right">没选人</span>
        </div>
        <ul>
          {rows.map((r) => {
            const active = open === r.actor
            const rest = Math.round((r.totalCny - r.assignedCny) * 100) / 100
            return (
              <li key={r.actor} className="border-b border-[var(--color-border)] last:border-0">
                <button
                  type="button"
                  onClick={() => setOpen(active ? null : r.actor)}
                  aria-expanded={active}
                  disabled={r.unassigned.length === 0}
                  className={`grid ${cols} w-full gap-x-6 items-baseline px-3 py-3 text-left transition-colors ${
                    active ? 'bg-[var(--color-active-bg)]' : 'hover:bg-[var(--color-surface)]'
                  }`}
                >
                  <span className="flex items-baseline gap-2 min-w-0">
                    {r.unassigned.length > 0 && <Caret open={active} />}
                    <span className="truncate text-[15px] text-[var(--color-ink)]">{r.actor}</span>
                  </span>
                  <span className="text-right text-[14px] font-semibold tabular-nums text-[var(--color-ink)]">{formatCny(r.totalCny)}</span>
                  <span className="text-right text-[14px] tabular-nums text-[var(--color-ink-2)]">{formatCny(r.assignedCny)}</span>
                  <span
                    className={`text-right text-[14px] tabular-nums ${rest > 0 ? 'font-medium text-[var(--color-warning)]' : 'text-[var(--color-ink-3)]'}`}
                  >
                    {rest > 0 ? `${formatCny(rest)} · ${r.unassigned.length} 道` : '—'}
                  </span>
                </button>
                {active && (
                  <ul className="flex flex-col gap-0.5 bg-[var(--color-surface)] px-3 md:px-5 py-3 border-t border-[var(--color-border)]">
                    {r.unassigned.map((it, i) => (
                      <li key={`${it.jobId}-${it.partName}-${it.at}-${i}`} className="flex items-baseline gap-2.5 text-[12.5px] text-[var(--color-ink-2)]">
                        <span className="text-[var(--color-success)]">{it.stage}</span>
                        {it.jobId ? (
                          <Link href={`/jobs/${it.jobId}`} className="tabular-nums text-[var(--color-ink-3)] hover:text-[var(--color-ink)] hover:underline">
                            {it.jobNo || '—'}
                          </Link>
                        ) : null}
                        <span className="truncate text-[var(--color-ink)]">{it.partName || '—'}</span>
                        <span className="tabular-nums text-[var(--color-ink-3)]">×{NUM.format(it.qty)}</span>
                        <span className="tabular-nums text-[var(--color-warning)]">{formatCny(it.valueCny)}</span>
                        <span className="ml-auto shrink-0 tabular-nums text-[var(--color-ink-4)]">{fmtTs(it.at)}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </li>
            )
          })}
        </ul>
      </div>
    </section>
  )
}

// 个人报工导出 —— 一张按人汇总、一张逐条明细。数据就是这张表手上的那份, 不
// 再回去查。钱按这个人报的件数算 (看不到钱的账号不出这一列)。
function PersonExportButton({
  persons,
  showMoney,
  showRate,
  name,
}: {
  persons: PersonOut[]
  showMoney: boolean
  showRate: boolean
  name: string
}) {
  const [busy, setBusy] = useState(false)
  const onExport = async () => {
    if (busy) return
    setBusy(true)
    try {
      const XLSX = await import('xlsx')
      const wb = XLSX.utils.book_new()
      const money = (v: number) => (showMoney ? [Math.round(v * 100) / 100] : [])

      const sHead = ['姓名', '报工次数', '件数', ...(showMoney ? [valueLabel(showRate)] : [])]
      const sBody = persons.map((p) => [p.name, p.finishes, p.pieces, ...money(p.valueCny)])
      const sum = persons.reduce(
        (a, p) => ({ f: a.f + p.finishes, q: a.q + p.pieces, v: toCents(a.v + toCents(p.valueCny)) }),
        { f: 0, q: 0, v: 0 },
      )
      sBody.push([], ['合计', sum.f, Math.round(sum.q * 100) / 100, ...money(sum.v)])
      const sWs = XLSX.utils.aoa_to_sheet([sHead, ...sBody])
      sWs['!cols'] = sHead.map((h) => ({ wch: h === '姓名' ? 14 : 12 }))
      XLSX.utils.book_append_sheet(wb, sWs, '个人汇总')

      const dHead = ['姓名', '工段', '工号', '客户', '零件', '件数', '零件总数', '报工时间', ...(showMoney ? [valueLabel(showRate)] : [])]
      const dBody: (string | number)[][] = []
      persons.forEach((p, pi) => {
        if (pi > 0) dBody.push([])
        for (const it of p.items) {
          dBody.push([p.name, it.stage, it.jobNo, it.customer, it.partName, it.qty, it.partQty || '', fmtTs(it.at), ...money(it.valueCny)])
        }
      })
      const dWs = XLSX.utils.aoa_to_sheet([dHead, ...dBody])
      dWs['!cols'] = dHead.map((h) =>
        h === '客户' || h === '零件' ? { wch: 22 } : h === '工号' ? { wch: 16 } : h === '报工时间' ? { wch: 14 } : { wch: 10 },
      )
      XLSX.utils.book_append_sheet(wb, dWs, '个人明细')

      XLSX.writeFile(wb, `个人报工_${name}.xlsx`)
    } finally {
      setBusy(false)
    }
  }
  return (
    <button
      type="button"
      onClick={onExport}
      disabled={busy}
      title="导出个人报工为 Excel"
      className="inline-flex items-baseline gap-1.5 rounded-[2px] border border-[var(--color-border)] px-2.5 py-[5px] text-[10px] tracking-[0.14em] uppercase text-[var(--color-ink-2)] transition-colors hover:border-[var(--color-border-strong)] hover:text-[var(--color-ink)] disabled:cursor-default disabled:text-[var(--color-ink-4)]"
    >
      <span className="translate-y-[1px]"><DownloadIcon /></span>
      <span>{busy ? '导出中…' : '导出'}</span>
    </button>
  )
}

// --- 改·删一条报工 (商务于海伟) -------------------------------------------------
//
// 行尾两个小字, 悬停才显形。改 = 就地换成输入框 (账号那张只改经手人, 个人那
// 张改人和件数); 删 = 再确认一下。做完整页重新取一遍。

function FixControls({
  name,
  qty,
  deleteHint,
  onSave,
  onDelete,
  onChanged,
}: {
  name: string
  qty?: number
  deleteHint: string
  onSave: (v: { name: string; qty?: number }) => Promise<unknown>
  onDelete: () => Promise<unknown>
  onChanged: () => void
}) {
  const [mode, setMode] = useState<'idle' | 'edit' | 'delete'>('idle')
  const [busy, setBusy] = useState(false)
  const [n, setN] = useState(name)
  const [q, setQ] = useState(qty === undefined ? '' : String(qty))

  const run = async (fn: () => Promise<unknown>, done: string) => {
    if (busy) return
    setBusy(true)
    try {
      await fn()
      showToast(done, 'success')
      setMode('idle')
      onChanged()
    } catch (e) {
      showToast(e instanceof Error ? e.message : '没改成', 'warning')
    } finally {
      setBusy(false)
    }
  }

  const link = 'text-[11px] text-[var(--color-ink-4)] hover:text-[var(--color-ink)] disabled:opacity-40'
  if (mode === 'idle') {
    return (
      <span className="flex shrink-0 gap-2 transition-opacity md:opacity-0 md:group-hover/fix:opacity-100 focus-within:opacity-100">
        <button type="button" onClick={() => setMode('edit')} className={link}>改</button>
        <button type="button" onClick={() => setMode('delete')} className={`${link} hover:text-[var(--color-overdue)]`}>删</button>
      </span>
    )
  }
  if (mode === 'delete') {
    return (
      <span className="flex shrink-0 items-baseline gap-2">
        <span className="text-[11px] text-[var(--color-overdue)]">{deleteHint}</span>
        <button type="button" disabled={busy} onClick={() => run(onDelete, '已删除')} className="text-[11px] font-medium text-[var(--color-overdue)] hover:underline disabled:opacity-40">
          删除
        </button>
        <button type="button" disabled={busy} onClick={() => setMode('idle')} className={link}>取消</button>
      </span>
    )
  }
  const input =
    'h-6 rounded-[2px] border border-[var(--color-border)] bg-[var(--color-bg)] px-1.5 text-[12px] text-[var(--color-ink)] outline-none focus:border-[var(--color-border-strong)]'
  const save = () => {
    const name2 = n.trim()
    const qty2 = Number(q)
    if (!name2 || (qty !== undefined && !(qty2 > 0))) return
    void run(() => onSave(qty === undefined ? { name: name2 } : { name: name2, qty: qty2 }), '已改好')
  }
  return (
    <span className="flex shrink-0 items-center gap-1.5">
      <input
        value={n}
        onChange={(e) => setN(e.target.value)}
        onKeyDown={(e) => e.key === 'Enter' && save()}
        autoFocus
        placeholder="经手人"
        className={`${input} w-[84px]`}
      />
      {qty !== undefined && (
        <input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && save()}
          inputMode="decimal"
          className={`${input} mono w-[56px] text-right`}
        />
      )}
      <button type="button" disabled={busy} onClick={save} className="text-[11px] font-medium text-[var(--color-ink)] hover:underline disabled:opacity-40">
        保存
      </button>
      <button type="button" disabled={busy} onClick={() => setMode('idle')} className={link}>取消</button>
    </span>
  )
}

// --- 改一条的经手金额 (商务于海伟) ---------------------------------------------
//
// 工单那一行的金额 (好几条的摊开后在每条后面)。点一下就地变成输入框, 回车存;
// 清空回车 = 回到系统算的。手改过的数后面带一个「改」字。分了工的、在制的、别人名下分来的那几条
// 金额只是一份, 不在这里改 (lib/report-value)。

function ValueCell({
  value,
  edited,
  editable,
  className = '',
  onSave,
  onChanged,
}: {
  value: number
  edited: boolean
  editable: boolean
  className?: string
  onSave: (valueCny: number | null) => Promise<unknown>
  onChanged: () => void
}) {
  const [editing, setEditing] = useState(false)
  const [v, setV] = useState('')
  const [busy, setBusy] = useState(false)
  const shown = (
    <>
      {formatCny(value)}
      {edited && <span className="ml-1 text-[10px] text-[var(--color-warning)]">改</span>}
    </>
  )
  if (!editable)
    return <span className={`${className} shrink-0 tabular-nums text-[var(--color-ink-3)]`}>{shown}</span>
  if (!editing)
    return (
      <button
        type="button"
        onClick={() => {
          setV(String(Math.round(value * 100) / 100))
          setEditing(true)
        }}
        title="改这一条的金额"
        className={`${className} shrink-0 tabular-nums text-[var(--color-ink-2)] underline decoration-dotted decoration-[var(--color-ink-4)] underline-offset-[3px] hover:text-[var(--color-ink)]`}
      >
        {shown}
      </button>
    )
  const save = async () => {
    if (busy) return
    const t = v.trim()
    const n = Number(t)
    if (t && !(n >= 0)) return
    setBusy(true)
    try {
      await onSave(t ? n : null)
      showToast(t ? '金额已改' : '已回到系统算的金额', 'success')
      setEditing(false)
      onChanged()
    } catch (e) {
      showToast(e instanceof Error ? e.message : '没改成', 'warning')
    } finally {
      setBusy(false)
    }
  }
  return (
    <span className={`${className} flex shrink-0 items-center gap-1.5`}>
      <input
        value={v}
        onChange={(e) => setV(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') void save()
          if (e.key === 'Escape') setEditing(false)
        }}
        autoFocus
        inputMode="decimal"
        placeholder="清空 = 系统算"
        className="mono h-6 w-[88px] rounded-[2px] border border-[var(--color-border)] bg-[var(--color-bg)] px-1.5 text-right text-[12px] text-[var(--color-ink)] outline-none focus:border-[var(--color-border-strong)]"
      />
      <button type="button" disabled={busy} onClick={() => void save()} className="text-[11px] font-medium text-[var(--color-ink)] hover:underline disabled:opacity-40">
        保存
      </button>
      <button type="button" disabled={busy} onClick={() => setEditing(false)} className="text-[11px] text-[var(--color-ink-4)] hover:text-[var(--color-ink)]">
        取消
      </button>
    </span>
  )
}

// --- ② 停留超期 (bottom) ------------------------------------------------------

function StuckBlock({ stage, stuck, stuckDays }: { stage: ReportView; stuck: StuckPart[]; stuckDays: number }) {
  return (
    <section className="mt-4 pt-8 border-t border-[var(--color-border)]">
      <div className="mb-3 flex items-baseline gap-2">
        <h2 className="text-[13px] font-medium tracking-tight text-[var(--color-ink-2)]">停留超期</h2>
        <span className="label text-[var(--color-ink-3)]">
          {stage} · 超过 {stuckDays} 天 · {stuck.length}
        </span>
      </div>
      <ul className="rounded-[2px] border border-[var(--color-border)] overflow-hidden">
        {stuck.map((p) => (
          <li key={p.partId} className="grid grid-cols-[1fr_auto] items-center gap-x-6 border-b border-[var(--color-border)] px-3 py-2.5 last:border-0">
            <div className="flex items-center gap-3 min-w-0">
              <Thumb src={p.imageUrl} size={32} />
              <div className="min-w-0">
                <p className="truncate text-[13px] text-[var(--color-ink)]">
                  {p.partName}
                  {p.partNo && <span className="ml-2 mono text-[11px] text-[var(--color-ink-3)]">{p.partNo}</span>}
                </p>
                <p className="truncate text-[11px] text-[var(--color-ink-3)]">
                  <Link href={`/jobs/${p.jobId}`} className="tabular-nums hover:text-[var(--color-ink)]">
                    {p.jobNo || '—'}
                  </Link>
                  <span className="mx-1.5 text-[var(--color-ink-4)]">·</span>
                  {p.customer}
                </p>
              </div>
            </div>
            <div className="text-right whitespace-nowrap">
              <span className="text-[13px] font-medium tabular-nums text-[var(--color-overdue)]">在此 {p.daysHere} 天</span>
              <span className="ml-3 text-[11px] tabular-nums text-[var(--color-ink-3)]">
                {p.doneQty != null ? `${p.doneQty}/${p.qty}` : `${p.qty} 件`}
              </span>
            </div>
          </li>
        ))}
      </ul>
    </section>
  )
}

// --- controls ----------------------------------------------------------------

// 打磨、丝印合成一个按钮 (lib/report-view) —— 喷漆单独一个。
function StationChips({ current, onSelect }: { current: ReportView | null; onSelect: (s: ReportView | null) => void }) {
  const chips: { label: string; stage: ReportView | null }[] = [
    { label: '全部', stage: null },
    ...REPORT_VIEWS.map((s) => ({ label: s, stage: s })),
  ]
  return (
    <div className="flex flex-wrap items-center gap-1">
      {chips.map(({ label, stage }) => {
        const active = stage === current
        return (
          <button
            key={label}
            type="button"
            onClick={() => onSelect(stage)}
            aria-current={active ? 'true' : undefined}
            className={`whitespace-nowrap rounded-[2px] px-3 py-1.5 text-[13px] transition-colors ${
              active
                ? 'bg-[var(--color-active-bg)] font-medium text-[var(--color-ink)]'
                : 'text-[var(--color-ink-3)] hover:bg-[var(--color-surface)] hover:text-[var(--color-ink)]'
            }`}
          >
            {label}
          </button>
        )
      })}
    </div>
  )
}

function PeriodBar({
  gran,
  readout,
  nextDisabled,
  containsToday,
  onGran,
  onStep,
  onToday,
}: {
  gran: Gran
  readout: string
  nextDisabled: boolean
  containsToday: boolean
  onGran: (g: Gran) => void
  onStep: (dir: number) => void
  onToday: () => void
}) {
  return (
    <div className="flex items-center gap-1.5">
      <div className="inline-flex rounded-[2px] border border-[var(--color-border)] overflow-hidden">
        {(['day', 'week', 'month'] as Gran[]).map((g) => (
          <button
            key={g}
            type="button"
            onClick={() => onGran(g)}
            className={`px-2.5 py-1 text-[12px] transition-colors ${
              gran === g
                ? 'bg-[var(--color-active-bg)] font-medium text-[var(--color-ink)]'
                : 'text-[var(--color-ink-3)] hover:text-[var(--color-ink)]'
            }`}
          >
            {g === 'day' ? '日' : g === 'week' ? '周' : '月'}
          </button>
        ))}
      </div>
      <div className="flex items-center gap-0.5">
        <Step dir={-1} onClick={() => onStep(-1)} />
        <span className="min-w-[120px] text-center text-[13px] font-medium tabular-nums text-[var(--color-ink)]">{readout}</span>
        <Step dir={1} onClick={() => onStep(1)} disabled={nextDisabled} />
      </div>
      {!containsToday && (
        <button
          type="button"
          onClick={onToday}
          className="px-2 py-1 rounded-[2px] text-[12px] text-[var(--color-ink-3)] hover:text-[var(--color-ink)] hover:bg-[var(--color-surface)] transition-colors"
        >
          今天
        </button>
      )}
    </div>
  )
}

function Step({ dir, onClick, disabled }: { dir: number; onClick: () => void; disabled?: boolean }) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      aria-label={dir < 0 ? '上一周期' : '下一周期'}
      className="inline-flex h-7 w-7 items-center justify-center rounded-[2px] text-[var(--color-ink-3)] hover:text-[var(--color-ink)] hover:bg-[var(--color-surface)] disabled:text-[var(--color-ink-4)] disabled:cursor-not-allowed disabled:hover:bg-transparent transition-colors"
    >
      <svg width="14" height="14" viewBox="0 0 14 14" fill="none" aria-hidden="true" className={dir > 0 ? 'rotate-180' : ''}>
        <path d="M8.5 3.5 L5 7 L8.5 10.5" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    </button>
  )
}

// --- 导出报表 ----------------------------------------------------------------

type ExportOrder = {
  jobId: string
  jobNo: string
  customer: string
  amountCny: number
  finishes: number
  pieces: number
  valueCny: number
  components: {
    ts: string
    stage: Stage
    actorName: string
    partName: string
    partNo?: string
    qty: number
    valueCny: number
    unpriced: boolean
    allocated: boolean
    pending?: boolean
  }[]
}

// 金额来源 — where a row's ¥ came from, in one word. 报价 is a real 单价 on the
// part; 摊分 is 订单金额 split across the job's parts (an estimate, 0087);
// 无单价 means there is no money anywhere on the order, so it scores 0.
type ValueSource = '报价' | '摊分' | '无单价' | '混合'
const rowSource = (c: { unpriced: boolean; allocated: boolean }): ValueSource =>
  c.unpriced ? '无单价' : c.allocated ? '摊分' : '报价'
const groupSource = (cs: { unpriced: boolean; allocated: boolean }[]): ValueSource => {
  const kinds = new Set(cs.map(rowSource))
  return kinds.size === 1 ? [...kinds][0] : '混合'
}

function ExportButton({
  stage,
  worker,
  from,
  to,
  showMoney,
  showAmount = false,
  showRate = false,
  hasData,
  stuck,
}: {
  stage: ReportView | null
  /** Selected 经手人 — narrows every sheet to their activity. */
  worker: string | null
  from: string
  to: string
  showMoney: boolean
  showAmount?: boolean
  showRate?: boolean
  hasData: boolean
  stuck: StuckPart[]
}) {
  const [busy, setBusy] = useState(false)
  const disabled = busy || !hasData

  const onExport = async () => {
    if (disabled) return
    setBusy(true)
    try {
      // Fetch the full 工单→component detail (paginated server-side) so a month
      // export is complete, not the flat per-person count.
      const q = new URLSearchParams({ from, to, mode: 'export' })
      if (stage) q.set('stage', stage)
      if (worker) q.set('w', worker)
      const res = await fetch(withBase(`/api/report?${q.toString()}`), { cache: 'no-store' }).then((r) => r.json())
      const orders: ExportOrder[] = res?.ok ? res.orders ?? [] : []

      const XLSX = await import('xlsx')
      const wb = XLSX.utils.book_new()

      // ── 汇总 — the month-end stats PMC reads first. Derived from the same
      // detail so the numbers always reconcile with 报工明细. ────────────────
      // 摊分 is tracked alongside every ¥ total: a monthly number that is 90%
      // estimate must never be readable as if it were 90% quoted.
      const byStage = new Map<Stage, { finishes: number; pieces: number; jobs: Set<string>; workers: Set<string>; valueCny: number; allocCny: number }>()
      const byWorker = new Map<string, { finishes: number; pieces: number; valueCny: number; allocCny: number }>()
      for (const o of orders) {
        for (const c of o.components) {
          // 每一行先落到分, 汇总、合计都是这些行加起来 —— 跟明细一分不差。
          const value = toCents(c.valueCny)
          const alloc = c.allocated ? value : 0
          let s = byStage.get(c.stage)
          if (!s) { s = { finishes: 0, pieces: 0, jobs: new Set(), workers: new Set(), valueCny: 0, allocCny: 0 }; byStage.set(c.stage, s) }
          s.finishes += c.pending ? 0 : 1; s.pieces += c.qty; s.jobs.add(o.jobId); s.workers.add(c.actorName); s.valueCny = toCents(s.valueCny + value); s.allocCny = toCents(s.allocCny + alloc)
          let w = byWorker.get(c.actorName)
          if (!w) { w = { finishes: 0, pieces: 0, valueCny: 0, allocCny: 0 }; byWorker.set(c.actorName, w) }
          w.finishes += c.pending ? 0 : 1; w.pieces += c.qty; w.valueCny = toCents(w.valueCny + value); w.allocCny = toCents(w.allocCny + alloc)
        }
      }

      // 工段汇总 — per-station monthly output (the cross-tab for 全部; one row for
      // a single station). 完成工序 / 经手件数 / 工单数 / 人数 / ¥.
      const stageHead = ['工段', '完成工序', '经手件数', '工单数', '人数', ...(showMoney ? [valueLabel(showRate), '其中摊分'] : [])]
      const stageRows: (string | number)[][] = STAGES.filter((s) => byStage.has(s)).map((s) => {
        const v = byStage.get(s)!
        return [s, v.finishes, v.pieces, v.jobs.size, v.workers.size, ...(showMoney ? [toCents(v.valueCny), toCents(v.allocCny)] : [])]
      })
      const stageTot = stageRows.reduce(
        (a, r) => ({
          f: a.f + Number(r[1]),
          p: a.p + Number(r[2]),
          v: toCents(a.v + (showMoney ? Number(r[5]) : 0)),
          al: toCents(a.al + (showMoney ? Number(r[6]) : 0)),
        }),
        { f: 0, p: 0, v: 0, al: 0 },
      )
      stageRows.push(['合计', stageTot.f, stageTot.p, '', '', ...(showMoney ? [stageTot.v, stageTot.al] : [])])
      const wsStage = XLSX.utils.aoa_to_sheet([stageHead, ...stageRows])
      wsStage['!cols'] = stageHead.map(() => ({ wch: 10 }))
      XLSX.utils.book_append_sheet(wb, wsStage, '工段汇总')

      // 人员汇总 — per-person output (产量 / 计件基数), most productive first.
      const workerRows = [...byWorker.entries()].sort((a, b) => b[1].finishes - a[1].finishes)
      const wHead = ['姓名', '完成工序', '经手件数', ...(showMoney ? [valueLabel(showRate), '其中摊分'] : [])]
      const wBody: (string | number)[][] = workerRows.map(([name, v]) => [
        name,
        v.finishes,
        v.pieces,
        ...(showMoney ? [toCents(v.valueCny), toCents(v.allocCny)] : []),
      ])
      const wTot = workerRows.reduce(
        (a, [, v]) => ({ f: a.f + v.finishes, p: a.p + v.pieces, v: toCents(a.v + v.valueCny), al: toCents(a.al + v.allocCny) }),
        { f: 0, p: 0, v: 0, al: 0 },
      )
      wBody.push(['合计', wTot.f, wTot.p, ...(showMoney ? [toCents(wTot.v), toCents(wTot.al)] : [])])
      const wsWorker = XLSX.utils.aoa_to_sheet([wHead, ...wBody])
      wsWorker['!cols'] = wHead.map((h) => ({ wch: h === '姓名' ? 16 : 10 }))
      XLSX.utils.book_append_sheet(wb, wsWorker, '人员汇总')

      // 工单汇总 — per-order money + output: 订单金额 alongside 完成工序 / 经手件数.
      const ojHead = [
        '工号',
        '客户',
        ...(showAmount ? ['订单金额'] : []),
        '完成工序',
        '经手件数',
        ...(showMoney ? [valueLabel(showRate), '金额来源'] : []),
      ]
      const ojBody: (string | number)[][] = orders.map((o) => [
        o.jobNo,
        o.customer,
        ...(showAmount ? [toCents(o.amountCny)] : []),
        o.finishes,
        o.pieces,
        ...(showMoney ? [toCents(o.valueCny), groupSource(o.components)] : []),
      ])
      const ojTot = orders.reduce(
        (a, o) => ({ amt: toCents(a.amt + toCents(o.amountCny)), f: a.f + o.finishes, p: a.p + o.pieces, v: toCents(a.v + toCents(o.valueCny)) }),
        { amt: 0, f: 0, p: 0, v: 0 },
      )
      ojBody.push([
        '合计',
        '',
        ...(showAmount ? [toCents(ojTot.amt)] : []),
        ojTot.f,
        ojTot.p,
        ...(showMoney ? [toCents(ojTot.v), ''] : []),
      ])
      // 说明 — this is the sheet people open and ask "the order has money, why is
      // 经手金额 zero". Answer it right here, in the same two columns as the
      // table, not in prose. Money-only: without ¥ there is nothing to explain.
      if (showMoney) {
        ojBody.push(
          [],
          ...(showRate ? [['说明', '经手金额 = 零件销售价 × 工序比例（手工 3.5%、打磨 2.5%、喷漆 2.5%，其他工序 5%），每完成一道工序计一次']] : []),
          ['完成工序', '报工次数 — 同一个零件过 编程 和 操机 算 2'],
          ['经手件数', '每过一道工序，该零件的数量算一次'],
          ...(showAmount ? [['订单金额', '该工单的全部合同额，不是本人产出']] : []),
          ['报价', '零件本身有单价 — 准确'],
          ['摊分', '零件没有单价，按 订单金额 ÷ 零件数 估算'],
          ['无单价', '订单也没有金额，记 0'],
        )
      }
      const wsOrder = XLSX.utils.aoa_to_sheet([ojHead, ...ojBody])
      wsOrder['!cols'] = ojHead.map((h) => ({ wch: h === '客户' ? 22 : h === '工号' ? 16 : 10 }))
      XLSX.utils.book_append_sheet(wb, wsOrder, '工单汇总')

      // ── 报工明细 — 工单 foremost, its components spanning underneath. 工号/客户
      // sit on the order's first row; blank on the rest so each order reads as a
      // header with its 零件 listed below it. A blank row separates orders.
      const head = ['工号', '客户', '零件', '料号', '数量', '工段', '经手人', '完成时间', ...(showMoney ? [valueLabel(showRate), '金额来源'] : [])]
      const body: (string | number)[][] = []
      orders.forEach((o, oi) => {
        if (oi > 0) body.push([]) // spacer between orders
        o.components.forEach((c, ci) => {
          body.push([
            ci === 0 ? o.jobNo : '',
            ci === 0 ? o.customer : '',
            c.partName,
            c.partNo ?? '',
            c.qty,
            c.pending ? `${c.stage}（在制）` : c.stage,
            c.actorName,
            fmtTs(c.ts),
            // Always a number — the old '未定价' string sat in the money column
            // and broke SUM over the sheet. 金额来源 carries the caveat instead.
            ...(showMoney ? [toCents(c.valueCny), rowSource(c)] : []),
          ])
        })
      })
      const ws = XLSX.utils.aoa_to_sheet([head, ...body])
      ws['!cols'] = head.map((h) =>
        h === '客户' || h === '零件' ? { wch: 22 } : h === '工号' ? { wch: 16 } : h === '完成时间' ? { wch: 14 } : { wch: 10 },
      )
      XLSX.utils.book_append_sheet(wb, ws, '报工明细')

      if (stage && stuck.length > 0) {
        const sHead = ['工号', '客户', '零件', '料号', '数量', '已完成', '在此天数']
        const sBody = stuck.map((p) => [p.jobNo, p.customer, p.partName, p.partNo ?? '', p.qty, p.doneQty ?? '', p.daysHere])
        const sWs = XLSX.utils.aoa_to_sheet([sHead, ...sBody])
        sWs['!cols'] = sHead.map((h) => ({ wch: h === '客户' || h === '零件' ? 20 : 10 }))
        XLSX.utils.book_append_sheet(wb, sWs, '停留超期')
      }

      const span = from === to ? from : `${from}_${to}`
      XLSX.writeFile(wb, `报工_${worker ?? stage ?? '全部'}_${span}.xlsx`)
    } finally {
      setBusy(false)
    }
  }

  return (
    <button
      type="button"
      onClick={onExport}
      disabled={disabled}
      title={worker ? `导出 ${worker} 本周期报表为 Excel` : '导出本周期报表为 Excel（按工单）'}
      className={`inline-flex items-baseline gap-1.5 rounded-[2px] border px-2.5 py-[5px] text-[10px] tracking-[0.14em] uppercase transition-colors ${
        disabled
          ? 'border-[var(--color-border)] text-[var(--color-ink-4)] cursor-default'
          : 'border-[var(--color-border)] text-[var(--color-ink-2)] hover:border-[var(--color-border-strong)] hover:text-[var(--color-ink)]'
      }`}
    >
      <span className="translate-y-[1px]"><DownloadIcon /></span>
      <span>{busy ? '导出中…' : '导出'}</span>
    </button>
  )
}

// --- small chrome ------------------------------------------------------------

// 经手金额的表头 —— 「按5%」那几个字只给老板和于海伟看 (于海伟 2026-11-05)。
function valueLabel(showRate: boolean): string {
  return showRate ? '经手金额（按工序比例）' : '经手金额'
}

function Totaled({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return (
    <div>
      <p className="text-[24px] md:text-[28px] font-semibold tracking-tight tabular-nums leading-none text-[var(--color-ink)]">
        {value}
        {sub && <span className="ml-2 text-[13px] font-normal text-[var(--color-ink-3)]">{sub}</span>}
      </p>
      <p className="label mt-1.5">{label}</p>
    </div>
  )
}

function Thumb({ src, size = 32 }: { src?: string; size?: number }) {
  const url = proxiedStorageUrl(src)
  return (
    <div
      className="shrink-0 overflow-hidden rounded-[2px] border border-[var(--color-border)] bg-[var(--color-surface)]"
      style={{ height: size, width: size }}
    >
      {url ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={url} alt="" loading="lazy" decoding="async" className="h-full w-full object-contain" />
      ) : null}
    </div>
  )
}

function Caret({ open }: { open: boolean }) {
  return (
    <svg width="10" height="10" viewBox="0 0 12 12" fill="none" aria-hidden="true" className={`shrink-0 text-[var(--color-ink-4)] transition-transform ${open ? 'rotate-90' : ''}`}>
      <path d="M4.5 2.5 L8 6 L4.5 9.5" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}

function DownloadIcon() {
  return (
    <svg width="11" height="11" viewBox="0 0 12 12" fill="none" aria-hidden="true">
      <path d="M6 1.5 V7.5 M3.5 5.5 L6 8 L8.5 5.5" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M1.5 9.5 V10.5 H10.5 V9.5" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}

// --- pure date helpers (YYYY-MM-DD string math, Date.UTC = no tz drift) ------

function pad(n: number) {
  return String(n).padStart(2, '0')
}
function ymd(y: number, mZero: number, d: number): string {
  return new Date(Date.UTC(y, mZero, d)).toISOString().slice(0, 10)
}
function parse(s: string): [number, number, number] {
  const [y, m, d] = s.split('-').map(Number)
  return [y, m, d]
}
function rangeOf(anchor: string, gran: Gran): { from: string; to: string } {
  const [y, m, d] = parse(anchor)
  if (gran === 'day') return { from: anchor, to: anchor }
  if (gran === 'month') return { from: ymd(y, m - 1, 1), to: ymd(y, m, 0) }
  const wd = new Date(Date.UTC(y, m - 1, d)).getUTCDay() // 0=Sun..6=Sat
  const mondayOffset = (wd + 6) % 7
  return { from: ymd(y, m - 1, d - mondayOffset), to: ymd(y, m - 1, d - mondayOffset + 6) }
}
function shift(anchor: string, gran: Gran, delta: number): string {
  const [y, m, d] = parse(anchor)
  if (gran === 'month') return ymd(y, m - 1 + delta, d)
  return ymd(y, m - 1, d + delta * (gran === 'week' ? 7 : 1))
}
function readout(anchor: string, gran: Gran): string {
  const [y, m, d] = parse(anchor)
  if (gran === 'month') return `${y}年${m}月`
  if (gran === 'day') {
    const wd = new Date(`${anchor}T12:00:00+08:00`).toLocaleDateString('zh-CN', { timeZone: 'Asia/Shanghai', weekday: 'short' })
    return `${m}月${d}日 ${wd}`
  }
  const { from, to } = rangeOf(anchor, 'week')
  const [, fm, fd] = parse(from)
  const [, tm, td] = parse(to)
  return `${fm}月${fd}日 – ${tm}月${td}日`
}
function fmtTs(ts: string): string {
  const t = new Date(ts).getTime()
  if (Number.isNaN(t)) return ''
  // Render in factory time (Asia/Shanghai, fixed +08:00 — no DST), not the
  // viewer's browser timezone: shift the instant by +8h and read UTC fields.
  const dt = new Date(t + 8 * 60 * 60 * 1000)
  return `${pad(dt.getUTCMonth() + 1)}-${pad(dt.getUTCDate())} ${pad(dt.getUTCHours())}:${pad(dt.getUTCMinutes())}`
}
