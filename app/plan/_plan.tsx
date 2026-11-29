'use client'

import { useEffect, useId, useMemo, useRef, useState, useTransition } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { mutate } from '@/lib/mutate'
import { usePersistentState } from '@/app/_persist'
import { showToast } from '@/app/_toast'
import { EditableText, EditableTextArea } from '@/app/_editable'
import type { PlanRow, PlanStage, PlanWorker } from '@/lib/plan'

// 计划 — 五道工序合在一张表里 (于海伟 2026-11-19), 每一格手填。第一列日期,
// 第二列工序, 按计划日期排; 顶上按工序、日期、人员、完成情况筛。
//
// 编程: 日期 · 工序 · 工单号 · 序列号 · 操作人员 · 完成时间 · 备注说明 · 未完成原因
// 操机 / 车铣 / 手工 / 打磨: 序列号换成机台号, 人员后面能标 正面 / 反面 / 别的。
//
// 完成情况: 手填了完成时间就算完成; 没填的看报工 —— 工单在这一道上报完了, 自
// 动算完成, 带上报工的时间和人 (服务端算好的 auto)。顶上按日期、人员、完成情况筛。

/** 报工那一头的完成情况 —— 服务端对着看板 / 零件算好的。 */
export type PlanAuto = {
  state: 'done' | 'partial' | 'none'
  done: number
  total: number
  at?: string
  by?: string
}

type StatusFilter = 'all' | 'open' | 'done'

// 上面那一排筛选 —— 一项一张表。打磨、喷漆、丝印是后道一条线上的活, 合成一项
// 看 (于海伟 2026-11-21); 表处、外协各自一项。
type PlanGroup = { key: string; label: string; stages: PlanStage[] }
const PLAN_GROUPS: PlanGroup[] = [
  { key: '编程', label: '编程', stages: ['编程'] },
  { key: '操机', label: '操机', stages: ['操机'] },
  { key: '车铣', label: '车铣', stages: ['车铣'] },
  { key: '手工', label: '手工', stages: ['手工'] },
  { key: '打磨', label: '打磨 · 喷漆 · 丝印', stages: ['打磨', '喷漆', '丝印'] },
  { key: '表处', label: '表处', stages: ['表处'] },
  { key: '外协', label: '外协', stages: ['外协'] },
]
// 存着的筛选可能是一道工序名 (喷漆), 认回它所在的那一项。
const groupOf = (k: string): PlanGroup | undefined =>
  k ? PLAN_GROUPS.find((g) => g.key === k || g.stages.includes(k as PlanStage)) : undefined

const WEEKDAY = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'] as const

function addDays(iso: string, delta: number): string {
  const [y, m, d] = iso.split('-').map((s) => parseInt(s, 10))
  const dt = new Date(y, m - 1, d + delta)
  const p = (n: number) => String(n).padStart(2, '0')
  return `${dt.getFullYear()}-${p(dt.getMonth() + 1)}-${p(dt.getDate())}`
}

function dayLabel(iso: string): string {
  const [y, m, d] = iso.split('-').map((s) => parseInt(s, 10))
  return `${m}月${d}日 ${WEEKDAY[new Date(y, m - 1, d).getDay()]}`
}

export function PlanBoard({
  initialStage,
  stages,
  rows,
  auto,
  engPlan,
  jobIds,
  bizOf,
  jobNoteOf,
  names,
  jobNos,
  todayStr,
}: {
  /** 先筛到哪一道 ('' = 全部工序) —— 从 ?s= 带进来的。 */
  initialStage: PlanStage | ''
  stages: PlanStage[]
  rows: PlanRow[]
  auto: Record<string, PlanAuto>
  /** 工程在工单上排的那一道的计划交期 (行 id → 'YYYY-MM-DD' 或带时间)。 */
  engPlan: Record<string, string>
  /** 工单号 (去空格、小写) → 工单 id —— 认得出的工单号点得进去。 */
  jobIds: Record<string, string>
  /** 工单号 (去空格、小写) → 这单的商务。 */
  bizOf: Record<string, string>
  /** 工单上的备注 (工单号小写 → 备注), 只读, 跟着工单同步。 */
  jobNoteOf: Record<string, string>
  names: string[]
  jobNos: string[]
  todayStr: string
}) {
  const router = useRouter()
  const [pending, start] = useTransition()
  // 筛哪一道 ('' = 全部); 记一行时选的工序跟着它走。
  // 筛选记在这个浏览器标签页里 (sessionStorage) —— 点工单号进去看一眼再返回,
  // 还是刚才那一道、那一天、那个人, 也滚回刚才那一行 (于海伟 2026-11-21)。
  const [stageKey, setStageFilter] = usePersistentState<string>('plan:stage', initialStage)
  const group = groupOf(stageKey)
  const stageFilter = group?.key ?? ''
  // 记一行记到哪一道: 没手选过就跟着筛的那一道走。
  const [pickedStage, setPickedStage] = useState<PlanStage | null>(null)
  const stage: PlanStage = pickedStage ?? group?.stages[0] ?? '编程'
  const isProg = stage === '编程'

  // 筛选
  // 默认全部日期 —— 一道工序的计划全在一张表上, 不用一天一天翻, 免得漏 (于海伟
  // 2026-11-19)。要看某一天再点日期。
  const [day, setDay] = usePersistentState<string>('plan:day', '') // '' = 全部日期
  const [person, setPerson] = usePersistentState('plan:person', '')
  const who = person.trim()
  const peopleListId = `plan-people-${useId()}`
  // 默认只看没做完的 —— 做完的 (手填了完成时间, 或者报工报完了) 自己收进「已完成」。
  const [status, setStatus] = usePersistentState<StatusFilter>('plan:status', 'open')

  // 滚动位置 —— 点工单号那一下记下来, 回来时滚回去 (记一次用一次)。
  useEffect(() => {
    let y: number | null = null
    try {
      const raw = sessionStorage.getItem('plan:scroll')
      sessionStorage.removeItem('plan:scroll')
      y = raw ? Number(raw) : null
    } catch {}
    if (!y || !Number.isFinite(y)) return
    // 等筛选从存的那份里恢复、表画出来再滚。
    const t = window.setTimeout(() => window.scrollTo(0, y!), 80)
    return () => window.clearTimeout(t)
  }, [])
  const rememberScroll = () => {
    try {
      sessionStorage.setItem('plan:scroll', String(window.scrollY))
    } catch {}
  }
  const [armDelete, setArmDelete] = useState<string | null>(null)

  // 记一行
  const [date, setDate] = useState(todayStr)
  const [jobNo, setJobNo] = useState('')
  const [extra, setExtra] = useState('') // 序列号 / 机台号
  const [workers, setWorkers] = useState<PlanWorker[]>([])
  const [workerDraft, setWorkerDraft] = useState('') // 打了还没回车的名字
  const [due, setDue] = useState('') // 需求完成 HH:mm

  // 现在几点 —— 过了需求完成时间还没做完的标红。装上之后才算, 每分钟走一次
  // (服务端和浏览器的钟不一样, 先算会对不上)。
  const [nowKey, setNowKey] = useState('')
  useEffect(() => {
    const tick = () => {
      const d = new Date()
      const p = (n: number) => String(n).padStart(2, '0')
      setNowKey(`${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`)
    }
    tick()
    const t = window.setInterval(tick, 60_000)
    return () => window.clearInterval(t)
  }, [])
  const [note, setNote] = useState('')
  const [error, setError] = useState<string | null>(null)

  const isDone = (r: PlanRow) => !!r.doneAt || auto[r.id]?.state === 'done'

  const people = useMemo(
    () => [...new Set(rows.flatMap((r) => r.workers.map((w) => w.name)))].sort((a, b) => a.localeCompare(b, 'zh')),
    [rows],
  )

  // 先按日期、人员筛, 再分没做完 / 做完。
  const base = useMemo(
    () =>
      rows.filter(
        // 人员能手打 —— 打半个名字也筛得出来。
        (r) =>
          (!group || group.stages.includes(r.stage)) &&
          (!day || r.date === day) &&
          (!who || r.workers.some((w) => w.name.includes(who))),
      ),
    [rows, group, day, who],
  )
  const doneCount = base.filter(isDone).length
  const openCount = base.length - doneCount
  const shown = status === 'all' ? base : base.filter((r) => (status === 'done') === isDone(r))

  function add() {
    if (!jobNo.trim()) return setError('先填工单号')
    setError(null)
    start(async () => {
      try {
        await mutate({
          kind: 'addPlanRow',
          input: {
            stage,
            date,
            jobNo: jobNo.trim(),
            ...(isProg ? { seq: extra.trim() } : { machine: extra.trim() }),
            // 打了还没回车的名字也算上。
            workers: [
              ...workers,
              ...splitNames(workerDraft)
                .filter((n) => !workers.some((w) => w.name === n))
                .map((name) => ({ name })),
            ],
            due,
            note: note.trim(),
          },
        })
        setJobNo('')
        setExtra('')
        setWorkers([])
        setWorkerDraft('')
        setDue('')
        setNote('')
        if (day) setDay(date)
        router.refresh()
      } catch (e) {
        setError(e instanceof Error ? e.message : '记不上')
      }
    })
  }

  // 工程排的那一行还没存过 —— 第一次改一格才存成一行 (带着它的 engKey 认回去)。
  const materialize = (r: PlanRow, p: Record<string, unknown>) =>
    mutate({
      kind: 'addPlanRow',
      input: {
        stage: r.stage,
        date: r.date,
        jobNo: r.jobNo,
        engKey: r.engKey,
        ...('date' in p ? { engFollow: false } : null),
        ...p,
      },
    })

  async function patch(id: string, p: Record<string, unknown>) {
    const r = rows.find((x) => x.id === id)
    if (r?.virtual) await materialize(r, p)
    else await mutate({ kind: 'updatePlanRow', rowId: id, patch: p })
    router.refresh()
  }

  function remove(id: string) {
    const r = rows.find((x) => x.id === id)
    start(async () => {
      try {
        if (r?.virtual) await mutate({ kind: 'addPlanRow', input: { stage: r.stage, date: r.date, jobNo: r.jobNo, engKey: r.engKey, dismiss: true } })
        else await mutate({ kind: 'deletePlanRow', rowId: id })
        setArmDelete(null)
        router.refresh()
      } catch (e) {
        showToast(e instanceof Error ? e.message : '删不掉', 'warning')
      }
    })
  }

  const inp =
    'h-9 rounded-[2px] border border-[var(--color-border)] bg-[var(--color-bg)] px-2.5 text-[13px] text-[var(--color-ink)] outline-none placeholder:text-[var(--color-ink-4)] focus:border-[var(--color-border-strong)]'
  // 责任人、预计完成 (于海伟 2026-11-29) 跟在操作人员、需求完成后面。
  const COLS = 'grid-cols-[104px_52px_150px_60px_72px_minmax(0,1.2fr)_72px_76px_88px_minmax(0,1fr)_minmax(0,1fr)_minmax(0,1fr)_28px]'
  const extraLabel = isProg ? '序列号' : stage === '外协' ? '外协厂' : '机台号'
  const chipCls = (on: boolean) =>
    `pb-1 text-[14px] ${
      on
        ? 'border-b-2 border-[var(--color-ink)] font-medium text-[var(--color-ink)]'
        : 'text-[var(--color-ink-3)] hover:text-[var(--color-ink)]'
    }`

  return (
    <div>
      {/* 按工序筛 —— 一张表, 点一道只看那一道; 记一行默认也记到这一道。 */}
      <div className="mb-6 flex flex-wrap items-baseline gap-x-6 gap-y-2">
        <button
          type="button"
          onClick={() => {
            setStageFilter('')
            setPickedStage(null)
          }}
          className={chipCls(stageFilter === '')}
        >
          全部工序
        </button>
        {PLAN_GROUPS.map((g) => (
          <button
            key={g.key}
            type="button"
            onClick={() => {
              setStageFilter(g.key)
              setPickedStage(null)
            }}
            className={chipCls(g.key === stageFilter)}
          >
            {g.label}
          </button>
        ))}
        <Link href="/daily" className="ml-auto text-[12px] text-[var(--color-ink-3)] hover:text-[var(--color-ink)]">
          今日重点 →
        </Link>
      </div>

      {/* 记一行 */}
      <div className="mb-5 rounded-[2px] border border-[var(--color-border)] bg-[var(--color-surface)] px-4 py-4 md:px-5">
        <div className="flex flex-wrap items-center gap-2.5">
          <input
            type="date"
            value={date}
            onChange={(e) => setDate(e.target.value || todayStr)}
            className={`mono ${inp}`}
          />
          <select
            value={stage}
            onChange={(e) => setPickedStage(e.target.value as PlanStage)}
            title="记到哪一道工序"
            className={`${inp} pr-1`}
          >
            {stages.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>
          <input
            value={jobNo}
            onChange={(e) => setJobNo(e.target.value)}
            placeholder="工单号"
            list="plan-jobnos"
            className={`mono ${inp} w-[140px]`}
          />
          <datalist id="plan-jobnos">
            {jobNos.map((j) => (
              <option key={j} value={j} />
            ))}
          </datalist>
          <input
            value={extra}
            onChange={(e) => setExtra(e.target.value)}
            placeholder={extraLabel}
            className={`mono ${inp} w-[84px]`}
          />
          <div className="min-h-9 min-w-[200px] flex-1 rounded-[2px] border border-[var(--color-border)] bg-[var(--color-bg)] px-2 py-1.5">
            <Workers
              value={workers}
              names={names}
              sides={!isProg}
              onChange={async (w) => setWorkers(w)}
              draft={workerDraft}
              onDraft={setWorkerDraft}
            />
          </div>
          <label className={`${inp} flex items-center gap-1.5`} title="几点前要做完 · 可不填">
            <span className="text-[12px] text-[var(--color-ink-4)]">需求完成</span>
            <input
              type="time"
              value={due}
              onChange={(e) => setDue(e.target.value)}
              className="mono bg-transparent text-[13px] text-[var(--color-ink)] outline-none"
            />
          </label>
          <input
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="备注说明"
            onKeyDown={(e) => e.key === 'Enter' && add()}
            className={`${inp} min-w-[140px] flex-1`}
          />
          <button
            type="button"
            onClick={add}
            disabled={pending}
            className="h-9 shrink-0 rounded-[2px] bg-[var(--color-ink)] px-4 text-[13px] font-medium text-[var(--color-surface)] hover:opacity-85 disabled:opacity-50"
          >
            记下
          </button>
        </div>
        {error && <p className="mt-2 text-[12px] text-[var(--color-overdue)]">{error}</p>}
      </div>

      {/* 筛选 */}
      <div className="mb-4 flex flex-wrap items-center gap-x-5 gap-y-3">
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setDay(addDays(day || todayStr, -1))}
            className="h-8 w-8 rounded-[2px] border border-[var(--color-border)] bg-[var(--color-surface)] text-[var(--color-ink-3)] hover:text-[var(--color-ink)]"
          >
            ‹
          </button>
          <span className="min-w-[104px] text-center text-[13px] font-medium text-[var(--color-ink)]">
            {day ? dayLabel(day) : '全部日期'}
          </span>
          <button
            type="button"
            onClick={() => setDay(addDays(day || todayStr, 1))}
            className="h-8 w-8 rounded-[2px] border border-[var(--color-border)] bg-[var(--color-surface)] text-[var(--color-ink-3)] hover:text-[var(--color-ink)]"
          >
            ›
          </button>
          <input
            type="date"
            value={day}
            onChange={(e) => setDay(e.target.value)}
            className="mono ml-1 h-8 rounded-[2px] border border-[var(--color-border)] bg-[var(--color-surface)] px-2 text-[12.5px] text-[var(--color-ink-2)] outline-none"
          />
          {day !== todayStr && (
            <button type="button" onClick={() => setDay(todayStr)} className="ml-1 text-[12px] text-[var(--color-ink-3)] hover:text-[var(--color-ink)]">
              今天
            </button>
          )}
          {day && (
            <button type="button" onClick={() => setDay('')} className="ml-1 text-[12px] text-[var(--color-ink-3)] hover:text-[var(--color-ink)]">
              全部日期
            </button>
          )}
        </div>
        <span className="relative flex items-center">
          <input
            list={peopleListId}
            value={person}
            onChange={(e) => setPerson(e.target.value)}
            onKeyDown={(e) => e.key === 'Escape' && setPerson('')}
            placeholder="全部人员"
            className="h-8 w-[120px] rounded-[2px] border border-[var(--color-border)] bg-[var(--color-surface)] pl-2 pr-6 text-[12.5px] text-[var(--color-ink-2)] outline-none placeholder:text-[var(--color-ink-3)] focus:border-[var(--color-border-strong)]"
          />
          {person && (
            <button
              type="button"
              onClick={() => setPerson('')}
              title="看全部人员"
              className="absolute right-1.5 text-[13px] leading-none text-[var(--color-ink-4)] hover:text-[var(--color-ink)]"
            >
              ×
            </button>
          )}
          <datalist id={peopleListId}>
            {people.map((n) => (
              <option key={n} value={n} />
            ))}
          </datalist>
        </span>
        <div className="flex overflow-hidden rounded-[2px] border border-[var(--color-border)]">
          {(
            [
              ['open', `未完成 ${openCount}`],
              ['done', `已完成 ${doneCount}`],
              ['all', '全部'],
            ] as const
          ).map(([k, label]) => (
            <button
              key={k}
              type="button"
              onClick={() => setStatus(k)}
              className={`h-8 px-3 text-[12.5px] ${
                status === k
                  ? 'bg-[var(--color-ink)] text-[var(--color-surface)]'
                  : 'bg-[var(--color-surface)] text-[var(--color-ink-3)] hover:text-[var(--color-ink)]'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
        {/* 导出 —— 按部门 (工序): 筛了哪一道就导哪一道; 全部工序就一道一张
            工作表。导的就是屏幕上这一批 (日期、人员、完成情况的筛选照算)。 */}
        <button
          type="button"
          onClick={() => exportPlan(shown, group, auto, day, bizOf, jobNoteOf)}
          disabled={shown.length === 0}
          className="ml-auto h-8 rounded-[2px] border border-[var(--color-border)] bg-[var(--color-surface)] px-3 text-[12.5px] text-[var(--color-ink-2)] hover:border-[var(--color-border-strong)] hover:text-[var(--color-ink)] disabled:opacity-40"
        >
          导出
        </button>
      </div>

      {/* 表 */}
      <div className="overflow-hidden rounded-[2px] border border-[var(--color-border)] bg-[var(--color-surface)]">
        <div className={`hidden ${COLS} items-center gap-3 border-b border-[var(--color-border)] bg-[#f5f3ed] px-5 py-2 md:grid`}>
          <span className="label">日期</span>
          <span className="label">工序</span>
          <span className="label">工单号</span>
          <span className="label">商务</span>
          <span className="label">
            {stageFilter === '编程' ? '序列号' : stageFilter === '外协' ? '外协厂' : stageFilter ? '机台号' : '序列号 / 机台'}
          </span>
          <span className="label">操作人员</span>
          <span className="label">责任人</span>
          <span className="label">需求完成</span>
          <span className="label">预计完成</span>
          <span className="label">完成时间</span>
          <span className="label">备注说明</span>
          <span className="label">未完成原因</span>
          <span />
        </div>
        {shown.length === 0 ? (
          <p className="px-5 py-12 text-center text-[13px] text-[var(--color-ink-3)]">
            {rows.length === 0
              ? '还没有计划'
              : status === 'open' && doneCount > 0
                ? '都做完了，在「已完成」里'
                : '没有符合的计划'}
          </p>
        ) : (
          shown.map((r) => {
            const a = auto[r.id]
            const done = isDone(r)
            const rowProg = r.stage === '编程'
            return (
              <div
                key={r.id}
                className={`grid ${COLS} items-start gap-3 border-b border-[var(--color-border)] px-4 py-2.5 last:border-b-0 hover:bg-[#faf8f2] md:px-5 ${
                  done ? 'bg-[color-mix(in_srgb,var(--color-success)_5%,transparent)]' : ''
                }`}
              >
                <input
                  type="date"
                  value={r.date}
                  onChange={(e) => {
                    const v = e.target.value
                    if (v && v !== r.date)
                      patch(r.id, { date: v }).catch((err) => showToast(err instanceof Error ? err.message : '改不了', 'warning'))
                  }}
                  className="mono -ml-1 w-full bg-transparent text-[12.5px] tabular-nums text-[var(--color-ink-2)] outline-none"
                />
                <span className="py-0.5 text-[12.5px] text-[var(--color-ink)]">{r.stage}</span>
                <div className="flex min-w-0 flex-col gap-0.5">
                  {/* 认得出的工单号点进工单; 认不出的 (打错了) 还是能改的一格。 */}
                  {jobIds[r.jobNo.trim().toLowerCase()] ? (
                    <Link
                      // ?from=plan —— 工单页的「返回」认它, 一定回计划 (见 app/_back)。
                      href={`/jobs/${jobIds[r.jobNo.trim().toLowerCase()]}?from=plan`}
                      onClick={rememberScroll}
                      className="mono break-all py-0.5 text-[12.5px] font-medium text-[var(--color-ink)] underline-offset-4 hover:underline"
                    >
                      {r.jobNo}
                    </Link>
                  ) : (
                    <EditableText
                      mono
                      value={r.jobNo}
                      className="text-[12.5px] font-medium text-[var(--color-ink)]"
                      onSave={(v) => patch(r.id, { jobNo: v })}
                    />
                  )}
                  {engPlan[r.id] && (
                    <span
                      className="text-[11px] text-[var(--color-ink-3)]"
                      title="工程在工单上给这一道排的计划交期，自动带进来的"
                    >
                      工程排 {engPlan[r.id].slice(5, 10)}
                      {engPlan[r.id].length > 10 ? ` ${engPlan[r.id].slice(11, 16)}` : ''}
                    </span>
                  )}
                </div>
                <span className="truncate py-0.5 text-[12.5px] text-[var(--color-ink-2)]">
                  {bizOf[r.jobNo.trim().toLowerCase()] || '—'}
                </span>
                <EditableText
                  mono
                  value={rowProg ? r.seq : r.machine}
                  placeholder={stageFilter ? '—' : rowProg ? '序列号' : r.stage === '外协' ? '外协厂' : '机台号'}
                  className="text-[12.5px] text-[var(--color-ink-2)]"
                  onSave={(v) => patch(r.id, rowProg ? { seq: v } : { machine: v })}
                />
                <Workers value={r.workers} names={names} sides={!rowProg} onChange={(w) => patch(r.id, { workers: w })} />
                <EditableText
                  value={r.owner}
                  placeholder="—"
                  className="text-[12.5px] text-[var(--color-ink)]"
                  onSave={(v) => patch(r.id, { owner: v })}
                />
                <input
                  key={r.due ?? ''}
                  type="time"
                  defaultValue={r.due ?? ''}
                  title={!done && r.due && nowKey > `${r.date}T${r.due}` ? '过了需求完成时间还没做完' : '几点前要做完'}
                  onBlur={(e) => {
                    const v = e.target.value
                    if (v !== (r.due ?? ''))
                      patch(r.id, { due: v }).catch((err) => showToast(err instanceof Error ? err.message : '改不了', 'warning'))
                  }}
                  className={`mono -ml-1 w-full bg-transparent text-[12.5px] tabular-nums outline-none ${
                    !done && r.due && nowKey && nowKey > `${r.date}T${r.due}`
                      ? 'font-semibold text-[var(--color-overdue)]'
                      : 'text-[var(--color-ink-2)]'
                  }`}
                />
                <EditableText
                  value={r.eta}
                  placeholder={done ? '—' : '预计几点…'}
                  className="text-[12.5px] text-[var(--color-ink-2)]"
                  onSave={(v) => patch(r.id, { eta: v })}
                />
                <div className="flex min-w-0 flex-col gap-0.5">
                  <EditableText
                    value={r.doneAt}
                    placeholder={a?.state === 'done' ? '' : '填完成时间…'}
                    className={`text-[12.5px] ${r.doneAt ? 'font-medium text-[var(--color-success)]' : 'text-[var(--color-ink-2)]'}`}
                    onSave={async (v) => {
                      await patch(r.id, { doneAt: v })
                      if (v.trim() && status === 'open') showToast('做完了，收进「已完成」里')
                    }}
                  />
                  {!r.doneAt && a && <AutoLine a={a} word={r.stage === '外协' ? '回厂' : '报工'} />}
                </div>
                <div className="flex min-w-0 flex-col gap-0.5">
                  {/* 工单备注 —— 工单上写的那句, 只读, 工单那边改了这里跟着变。 */}
                  {jobNoteOf[r.jobNo.trim().toLowerCase()] && (
                    <p
                      className="whitespace-pre-wrap break-words py-0.5 text-[11.5px] leading-snug text-[var(--color-ink-3)]"
                      title="工单备注 · 在工单上改"
                    >
                      {jobNoteOf[r.jobNo.trim().toLowerCase()]}
                    </p>
                  )}
                  <EditableTextArea
                    value={r.note}
                    placeholder="—"
                    className="text-[12.5px] text-[var(--color-ink-2)]"
                    onSave={(v) => patch(r.id, { note: v })}
                  />
                </div>
                <EditableTextArea
                  value={r.reason}
                  placeholder={done ? '—' : '没做完写原因…'}
                  className="text-[12.5px] text-[var(--color-overdue)]"
                  onSave={(v) => patch(r.id, { reason: v })}
                />
                <span className="text-right">
                  {armDelete === r.id ? (
                    <button
                      type="button"
                      onClick={() => remove(r.id)}
                      disabled={pending}
                      className="text-[11.5px] font-medium text-[var(--color-overdue)] hover:underline disabled:opacity-50"
                    >
                      确认
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setArmDelete(r.id)}
                      className="text-[11.5px] text-[var(--color-ink-4)] hover:text-[var(--color-overdue)]"
                    >
                      删
                    </button>
                  )}
                </span>
              </div>
            )
          })
        )}
      </div>

      <p className="mt-4 text-[12px] text-[var(--color-ink-3)]">
        工程在工单上给哪一道排了计划交期的，自动带进来，标着「工程排」。每一格点一下就能改。完成时间手填了就算完成；没填的看报工——这张单在这一道上报完了也算完成。做完的自动收进「已完成」，点上面「已完成」能看到。编程填了序列号的只看那一个零件；操机、车铣、手工、打磨的人员点一下可以标正面、反面或者写别的。
      </p>
    </div>
  )
}

// 计划导出 —— 一项一张工作表 (打磨·喷漆·丝印 是一张; 筛了一项就只有那一张)。
// 完成情况写成字: 手填的完成时间, 或者报工的结果。
async function exportPlan(
  rows: PlanRow[],
  only: PlanGroup | undefined,
  auto: Record<string, PlanAuto>,
  day: string,
  bizOf: Record<string, string>,
  jobNoteOf: Record<string, string>,
) {
  const XLSX = await import('xlsx')
  const wb = XLSX.utils.book_new()
  const status = (r: PlanRow) => {
    if (r.doneAt) return `已完成 ${r.doneAt}`
    const a = auto[r.id]
    if (!a) return ''
    if (a.state === 'done') return `报工完成${a.at ? ` ${a.at}` : ''}${a.by ? ` · ${a.by}` : ''}`
    if (a.state === 'partial') return `报工 ${a.done}/${a.total}`
    return '报工未开始'
  }
  for (const g of only ? [only] : PLAN_GROUPS) {
    const list = rows.filter((r) => g.stages.includes(r.stage))
    if (list.length === 0) continue
    const st = g.stages[0]
    const head = ['日期', '工序', '工单号', '商务', st === '编程' ? '序列号' : st === '外协' ? '外协厂' : '机台号', '操作人员', '责任人', '需求完成', '预计完成', '完成情况', '备注说明', '未完成原因']
    const body = list.map((r) => [
      r.date,
      r.stage,
      r.jobNo,
      bizOf[r.jobNo.trim().toLowerCase()] ?? '',
      (st === '编程' ? r.seq : r.machine) ?? '',
      r.workers.map((w) => (w.side ? `${w.name}(${w.side})` : w.name)).join('、'),
      r.owner ?? '',
      r.due ?? '',
      r.eta ?? '',
      status(r),
      [jobNoteOf[r.jobNo.trim().toLowerCase()], r.note].filter(Boolean).join('\n'),
      r.reason ?? '',
    ])
    const ws = XLSX.utils.aoa_to_sheet([head, ...body])
    ws['!cols'] = head.map((h) =>
      h === '工单号' ? { wch: 18 } : h === '操作人员' || h === '完成情况' ? { wch: 20 } : h === '备注说明' || h === '未完成原因' ? { wch: 26 } : { wch: 11 },
    )
    XLSX.utils.book_append_sheet(wb, ws, g.stages.join(''))
  }
  XLSX.writeFile(wb, `计划_${only ? only.stages.join('') : '全部工序'}_${day || '全部日期'}.xlsx`)
}

// 外协那一行说的是外协单回厂了几张, 不是报工。
function AutoLine({ a, word = '报工' }: { a: PlanAuto; word?: string }) {
  if (a.state === 'done') {
    return (
      <span className="text-[11.5px] text-[var(--color-success)]">
        ✓ {word}完成{a.at ? ` ${a.at}` : ''}
        {a.by ? ` · ${a.by}` : ''}
      </span>
    )
  }
  if (a.state === 'partial') {
    return (
      <span className="text-[11.5px] tabular-nums text-[var(--color-warning)]">
        {word} {a.done}/{a.total}
      </span>
    )
  }
  return <span className="text-[11.5px] text-[var(--color-ink-4)]">{word === '回厂' ? '还没回厂' : '报工未开始'}</span>
}

// 一次打好几个人: 逗号、顿号、空格、分号都算分隔。
function splitNames(t: string): string[] {
  return [...new Set(t.split(/[,，、;；\s]+/).map((x) => x.trim()).filter(Boolean))]
}

// 操作人员 —— 多选; 操机那几张表每个人后面能标 正面 / 反面 / 别的。
//
// 直接打字: 一个名字回车, 或者逗号 / 空格隔开一次打几个; 下面提示厂里的人名,
// 点一个加一个; 名单上没有的照样能打 (临时工、外来帮忙的), 提示里第一行就是
// 「＋加 某某」。
// 录入那一行的输入框是外面管着的 (draft / onDraft), 点「记下」时还没回车的
// 那几个名字也一起带上。
// 提示是自己画的, 不用浏览器自带的下拉 (datalist) —— 那个一弹出来就打断拼音
// 输入法, 用起来像只能挑不能打。拼音还在打 (候选框开着) 的时候, 回车、空格
// 也是输入法的, 不当成「加上」(于海伟 2026-10-19)。
function Workers({
  value,
  names,
  sides,
  onChange,
  draft: outerDraft,
  onDraft,
}: {
  value: PlanWorker[]
  names: string[]
  sides: boolean
  onChange: (next: PlanWorker[]) => Promise<void>
  draft?: string
  onDraft?: (v: string) => void
}) {
  const [innerDraft, setInnerDraft] = useState('')
  const draft = outerDraft ?? innerDraft
  const setDraft = onDraft ?? setInnerDraft
  const [open, setOpen] = useState<string | null>(null)
  const [other, setOther] = useState('')
  const composing = useRef(false)
  const inputRef = useRef<HTMLInputElement>(null)
  // 提示框贴着输入框, 用 fixed 定位 —— 表格外面一层 overflow-hidden, 底下几行
  // 往下弹会被裁掉。
  const [at, setAt] = useState<{ left: number; top: number } | null>(null)
  const place = () => {
    const r = inputRef.current?.getBoundingClientRect()
    if (r) setAt({ left: r.left, top: r.bottom + 4 })
  }
  useEffect(() => {
    if (!at) return
    const close = () => setAt(null)
    window.addEventListener('scroll', close, true)
    window.addEventListener('resize', close)
    return () => {
      window.removeEventListener('scroll', close, true)
      window.removeEventListener('resize', close)
    }
  }, [at])
  const q = draft.trim()
  const hints = names
    .filter((n) => !value.some((w) => w.name === n) && (!q || n.includes(q)))
    .slice(0, 8)
  const fresh = q && !names.includes(q) && !value.some((w) => w.name === q) ? q : ''

  const save = (next: PlanWorker[]) =>
    onChange(next).catch((e) => showToast(e instanceof Error ? e.message : '改不了', 'warning'))

  const commit = (text: string) => {
    setDraft('')
    const add = splitNames(text).filter((n) => !value.some((w) => w.name === n))
    if (add.length > 0) void save([...value, ...add.map((name) => ({ name }))])
  }
  // 从提示里点的 —— 整个名字原样加, 「编程004 毛伟超」中间有空格也不拆开。
  const pick = (name: string) => {
    setDraft('')
    if (!value.some((w) => w.name === name)) void save([...value, { name }])
  }
  const setSide = (name: string, side: string) => {
    setOpen(null)
    setOther('')
    void save(value.map((w) => (w.name === name ? (side ? { name, side } : { name }) : w)))
  }
  const removeName = (name: string) => {
    setOpen(null)
    void save(value.filter((w) => w.name !== name))
  }

  return (
    <span className="flex flex-wrap items-center gap-1">
      {value.map((w) => (
        <span key={w.name} className="relative">
          <button
            type="button"
            onClick={() => (sides ? setOpen(open === w.name ? null : w.name) : removeName(w.name))}
            title={sides ? '点一下标正面 / 反面 / 别的' : '点一下去掉'}
            className="inline-flex items-baseline gap-1 rounded-[2px] border border-[var(--color-border)] bg-[var(--color-surface)] px-1.5 py-0.5 text-[12px] text-[var(--color-ink)] hover:border-[var(--color-border-strong)]"
          >
            {w.name}
            {w.side && <span className="text-[11px] text-[var(--color-warning)]">{w.side}</span>}
          </button>
          {sides && open === w.name && (
            <span className="absolute left-0 top-full z-20 mt-1 flex w-[168px] flex-col gap-1.5 rounded-[2px] border border-[var(--color-border-strong)] bg-[var(--color-surface)] p-2 shadow-[0_6px_20px_rgba(0,0,0,0.12)]">
              <span className="flex gap-1.5">
                {['正面', '反面'].map((sd) => (
                  <button
                    key={sd}
                    type="button"
                    onClick={() => setSide(w.name, sd)}
                    className={`flex-1 rounded-[2px] border px-2 py-1 text-[12px] ${
                      w.side === sd
                        ? 'border-[var(--color-ink)] text-[var(--color-ink)]'
                        : 'border-[var(--color-border)] text-[var(--color-ink-2)] hover:border-[var(--color-border-strong)]'
                    }`}
                  >
                    {sd}
                  </button>
                ))}
              </span>
              <input
                autoFocus
                value={other}
                onChange={(e) => setOther(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && other.trim()) setSide(w.name, other.trim())
                  if (e.key === 'Escape') setOpen(null)
                }}
                placeholder="其他 · 回车"
                className="h-7 rounded-[2px] border border-[var(--color-border)] bg-[var(--color-bg)] px-2 text-[12px] outline-none"
              />
              <span className="flex justify-between">
                {w.side ? (
                  <button type="button" onClick={() => setSide(w.name, '')} className="text-[11.5px] text-[var(--color-ink-3)] hover:text-[var(--color-ink)]">
                    不标
                  </button>
                ) : (
                  <span />
                )}
                <button type="button" onClick={() => removeName(w.name)} className="text-[11.5px] text-[var(--color-ink-4)] hover:text-[var(--color-overdue)]">
                  去掉这个人
                </button>
              </span>
            </span>
          )}
        </span>
      ))}
      <input
        ref={inputRef}
        value={draft}
        placeholder={value.length === 0 ? '选或打姓名 · 可多人' : '＋加人'}
        onFocus={place}
        onCompositionStart={() => (composing.current = true)}
        onCompositionEnd={(e) => {
          composing.current = false
          const v = e.currentTarget.value
          if (/[,，、;；\s]$/.test(v)) commit(v)
        }}
        onChange={(e) => {
          const v = e.target.value
          if (!at) place()
          if (composing.current) return setDraft(v)
          // 打了分隔符 (逗号、空格…) 就把前面的名字加上。
          if (/[,，、;；\s]$/.test(v)) return commit(v)
          setDraft(v)
        }}
        onKeyDown={(e) => {
          if (composing.current || e.nativeEvent.isComposing || e.keyCode === 229) return
          if (e.key === 'Enter') {
            e.preventDefault()
            commit(draft)
          }
          if (e.key === 'Escape') setAt(null)
          // 录入那一行里退格能删掉最后一个人; 表里已经存下的不这么删, 免得手滑。
          if (e.key === 'Backspace' && onDraft && !draft && value.length > 0)
            removeName(value[value.length - 1].name)
        }}
        onBlur={() => {
          setAt(null)
          if (!composing.current && draft.trim()) commit(draft)
        }}
        className={`h-6 min-w-[64px] flex-1 bg-transparent px-1 text-[12px] text-[var(--color-ink)] outline-none placeholder:text-[var(--color-ink-4)] ${
          value.length === 0 ? 'w-[120px]' : 'w-[64px]'
        }`}
      />
      {at && (fresh || hints.length > 0) && (
        <span
          style={{ left: at.left, top: at.top }}
          className="fixed z-40 flex max-h-[260px] w-[200px] flex-col overflow-y-auto rounded-[2px] border border-[var(--color-border-strong)] bg-[var(--color-surface)] py-1 shadow-[0_6px_20px_rgba(0,0,0,0.12)]"
        >
          {fresh && (
            <button
              type="button"
              // 按下就加 —— 等到 click, 输入框已经失焦把字先存走了。
              onMouseDown={(e) => {
                e.preventDefault()
                pick(fresh)
              }}
              className="px-2.5 py-1.5 text-left text-[12.5px] text-[var(--color-ink)] hover:bg-[#f5f3ed]"
            >
              ＋加「{fresh}」
            </button>
          )}
          {hints.map((n) => (
            <button
              key={n}
              type="button"
              onMouseDown={(e) => {
                e.preventDefault()
                pick(n)
              }}
              className="px-2.5 py-1.5 text-left text-[12.5px] text-[var(--color-ink-2)] hover:bg-[#f5f3ed] hover:text-[var(--color-ink)]"
            >
              {n}
            </button>
          ))}
        </span>
      )}
    </span>
  )
}
