import { currentUser, canSeeReport, canSeeMoney, canSeeReportValue } from '@/lib/auth'
import { PICK_WORKER_STAGES, stageOfRecordedStep, type Stage } from '@/lib/data'
import { isReportView, stagesOfView } from '@/lib/report-view'
import { getPersonSplits, getWorkSplits, workSplitKey } from '@/lib/work-split'
import { shanghaiRangeWindow } from '@/lib/today'
import {
  getWorkerOutput,
  getStationStuck,
  getWorkerTimeline,
  getStationDetailByOrder,
  getPerPieceValues,
  getStageDoneCaps,
  getPersonReconcile,
  getReportActorNames,
  type OrderDetail,
  type WorkerOutputRow,
} from '@/lib/pulse'
import { getAllUsers } from '@/lib/db'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

// 报工 data API — powers the /report client view so switching station / period
// and expanding a person never triggers a full-page navigation.
//
//   GET /api/report?from=&to=[&stage=]            → { people, stuck }       (summary)
//   GET /api/report?from=&to=&w=<name>[&stage=]   → { jobs }                (one worker's drill)
//   GET /api/report?from=&to=&mode=export[&stage=][&w=] → { orders, truncated } (报表)
//   GET /api/report?mode=roster                   → { roster }               (找人 people list)
//
// Viewers: every 商务 + explicitly-granted production users (canSeeReport, e.g.
// 于海伟). ¥ (value_cny) is scrubbed for anyone without money visibility.

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/
const STUCK_DAYS = 5

export async function GET(request: Request): Promise<Response> {
  const user = await currentUser()
  if (!user || !canSeeReport(user)) {
    return Response.json({ ok: false, error: 'unauthorized' }, { status: 401 })
  }
  // 经手金额 (lib/auth canSeeReportValue); 订单金额只给商务。
  const showMoney = canSeeReportValue(user)
  const showAmount = canSeeMoney(user)

  const sp = new URL(request.url).searchParams

  // 找人 roster — every selectable 经手人, range-independent (so picking someone
  // with no output *this* window still works). Accounts ∪ anyone who reported in
  // the last year, so deactivated and free-text actors stay searchable.
  if (sp.get('mode') === 'roster') {
    try {
      const [users, actors] = await Promise.all([getAllUsers(), getReportActorNames()])
      const lastByName = new Map(actors.map((a) => [a.name, a.lastActiveTs]))
      const seen = new Set<string>()
      const roster: {
        name: string
        subtitle: string
        active: boolean
        lastActiveTs?: string
      }[] = []
      const push = (name: string, subtitle: string, active: boolean) => {
        if (!name || seen.has(name)) return
        seen.add(name)
        roster.push({ name, subtitle, active, lastActiveTs: lastByName.get(name) })
      }
      // 工段 is deliberately NOT the subtitle: users.default_stage is a landing
      // preference, not what a person does (most floor accounts sit on 工程), so
      // printing it would lie. Only 商务 (a real, reliable role split) is marked;
      // the row's honest identity signal is 最后活动, rendered by the client.
      const label = (u: (typeof users)[number]) => (u.role === 'commerce' ? '商务' : '')
      const byName = (a: { name: string }, b: { name: string }) => a.name.localeCompare(b.name, 'zh-CN')
      // 生产 first (the people 报工 is about), then 商务, then everyone inactive.
      const live = [...users.filter((u) => u.active)].sort(
        (a, b) => Number(a.role === 'commerce') - Number(b.role === 'commerce') || byName(a, b),
      )
      for (const u of live) push(u.name, label(u), true)
      const rest = [...users.filter((u) => !u.active)].sort(byName)
      for (const u of rest) push(u.name, label(u), false)
      // Pure free-text actors with no account at all.
      for (const a of [...actors].sort(byName)) push(a.name, '', false)
      return Response.json({ ok: true, roster }, { headers: { 'cache-control': 'no-store' } })
    } catch (e) {
      const message = e instanceof Error ? e.message : String(e)
      return Response.json({ ok: false, error: message }, { status: 500 })
    }
  }

  const from = sp.get('from')
  const to = sp.get('to')
  if (!from || !to || !ISO_DATE.test(from) || !ISO_DATE.test(to)) {
    return Response.json({ ok: false, error: 'bad range' }, { status: 400 })
  }
  const lo = from <= to ? from : to
  const hi = from <= to ? to : from
  const window = shanghaiRangeWindow(lo, hi)

  // stage 可以是一道工段, 也可以是合起来看的一组 (「打磨·丝印」, lib/report-view)。
  // 一组的: 每道各取一遍, 再按人 / 按工单加起来。
  const stageParam = sp.get('stage')
  const stages: Stage[] | undefined = isReportView(stageParam) ? stagesOfView(stageParam) : undefined
  const stage: Stage | undefined = stages?.length === 1 ? stages[0] : undefined
  const multi = (stages?.length ?? 0) > 1

  const worker = sp.get('w')

  try {
    // 报表 export: 工单-first, components underneath.
    if (sp.get('mode') === 'export') {
      // `w` narrows the 报表 to one 经手人 — the 找人 filter's export.
      const { orders, truncated } = multi
        ? mergeOrders(await Promise.all(stages!.map((s) => getStationDetailByOrder(s, window, worker ?? undefined))))
        : await getStationDetailByOrder(stage, window, worker ?? undefined)
      for (const o of orders) {
        if (!showAmount) o.amountCny = 0
        if (!showMoney) {
          o.valueCny = 0
          for (const c of o.components) c.valueCny = 0
        }
      }
      return Response.json(
        { ok: true, orders, truncated, showMoney },
        { headers: { 'cache-control': 'no-store' } },
      )
    }

    // Per-worker drill-down (expanded inline on the client), grouped by 工单.
    if (worker) {
      const events = (
        await Promise.all(
          (multi ? stages! : [stage]).map((s) =>
            getWorkerTimeline({ actorName: worker, ...window, kind: 'finished', stage: s, limit: 500 }),
          ),
        )
      ).flat()
      const jobMap = new Map<
        string,
        {
          jobId: string
          jobNo: string
          customer: string
          finishes: number
          pieces: number
          valueCny: number
          components: {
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
            fullQty?: number
            edited?: boolean
            split?: boolean
          }[]
        }
      >()
      for (const e of events) {
        let j = jobMap.get(e.jobId)
        if (!j) {
          j = { jobId: e.jobId, jobNo: e.jobNo, customer: e.customer, finishes: 0, pieces: 0, valueCny: 0, components: [] }
          jobMap.set(e.jobId, j)
        }
        if (!e.pending) j.finishes += 1
        j.pieces += e.partQty
        j.valueCny += showMoney ? e.valueCny : 0
        j.components.push({
          ts: e.ts,
          stage: e.stage,
          partName: e.partName,
          qty: e.partQty,
          valueCny: showMoney ? e.valueCny : 0,
          unpriced: e.unpriced,
          imageUrl: e.imageUrl,
          partId: e.partId,
          shared: e.shared,
          pending: e.pending,
          fullQty: e.fullQty,
          edited: showMoney ? e.edited : undefined,
          split: e.split,
        })
      }
      const jobs = [...jobMap.values()].sort((a, b) => b.finishes - a.finishes)
      return Response.json({ ok: true, jobs }, { headers: { 'cache-control': 'no-store' } })
    }

    // Summary: the people list (hero) + stuck (bottom, station-scoped only).
    // 班组对账 (lib/pulse getPersonReconcile) —— 只给看得到钱的人, 只在全部 /
    // 操机 / 车铣 / 喷漆这几种视图上算。
    const wantReconcile = showMoney && !multi && (!stage || PICK_WORKER_STAGES.includes(stage))
    const [people, stuck, persons, reconcile] = await Promise.all([
      multi
        ? Promise.all(stages!.map((s) => getWorkerOutput(window, s))).then(mergeWorkers)
        : getWorkerOutput(window, stage),
      stages
        ? Promise.all(stages.map((s) => getStationStuck(s, STUCK_DAYS))).then((l) => l.flat())
        : Promise.resolve([]),
      multi
        ? Promise.resolve([])
        : !stage || PICK_WORKER_STAGES.includes(stage)
          ? personOutput(window, stage, showMoney)
          : Promise.resolve([]),
      wantReconcile ? getPersonReconcile(window, stage).catch(() => []) : Promise.resolve([]),
    ])
    if (!showMoney) for (const p of people) p.valueCny = 0
    return Response.json(
      { ok: true, people, stuck, stuckDays: STUCK_DAYS, showMoney, persons, reconcile },
      { headers: { 'cache-control': 'no-store' } },
    )
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e)
    return Response.json({ ok: false, error: message }, { status: 500 })
  }
}

// 合起来看的一组 (打磨·丝印): 每道各算一张榜, 按人加起来。
function mergeWorkers(lists: WorkerOutputRow[][]): WorkerOutputRow[] {
  const by = new Map<string, WorkerOutputRow>()
  const r2 = (n: number) => Math.round(n * 100) / 100
  for (const r of lists.flat()) {
    const m = by.get(r.actorName)
    if (!m) {
      by.set(r.actorName, { ...r })
      continue
    }
    m.finishes += r.finishes
    m.starts += r.starts
    m.pieces = r2(m.pieces + r.pieces)
    m.valueCny = r2(m.valueCny + r.valueCny)
    m.unpriced += r.unpriced
    m.pendingPieces = r2(m.pendingPieces + r.pendingPieces)
    if ((r.lastActiveTs ?? '') > (m.lastActiveTs ?? '')) m.lastActiveTs = r.lastActiveTs
  }
  return [...by.values()].sort(
    (a, b) => b.finishes - a.finishes || b.valueCny - a.valueCny || b.pendingPieces - a.pendingPieces,
  )
}

// 同一组的报表: 同一张工单的几道合成一张, 零件按时间排。
function mergeOrders(parts: { orders: OrderDetail[]; truncated: boolean }[]): { orders: OrderDetail[]; truncated: boolean } {
  const by = new Map<string, OrderDetail>()
  for (const o of parts.flatMap((p) => p.orders)) {
    const m = by.get(o.jobId)
    if (!m) {
      by.set(o.jobId, { ...o, components: [...o.components] })
      continue
    }
    m.finishes += o.finishes
    m.pieces += o.pieces
    m.valueCny += o.valueCny
    m.components.push(...o.components)
  }
  const orders = [...by.values()]
  for (const o of orders) o.components.sort((a, b) => a.ts.localeCompare(b.ts))
  orders.sort((a, b) => a.jobNo.localeCompare(b.jobNo))
  return { orders, truncated: parts.some((p) => p.truncated) }
}

// 个人报工 —— 操机、喷漆报工时选的人 (lib/work-split 个人那一份), 按人汇总。
// 落在哪一天看选人那一刻。账号那张表不受它影响。
type PersonItem = {
  partId: string
  jobId: string
  jobNo: string
  customer: string
  partName: string
  stage: string
  qty: number
  partQty: number
  at: string
  /** 经手金额 — 这个人这几件按件数算的钱 (看不到钱的账号是 0)。 */
  valueCny: number
}
type PersonRow = { name: string; finishes: number; pieces: number; valueCny: number; lastTs: string; items: PersonItem[] }
async function personOutput(
  window: { from: string; to: string },
  stage: Stage | undefined,
  showMoney: boolean,
): Promise<PersonRow[]> {
  const [entries, workSplits] = await Promise.all([getPersonSplits(), getWorkSplits()])
  // 每件多少钱 —— 底漆、面漆是喷漆里的小步 (还有操机试过的正面、反面), 价钱按那一道拿。
  const eventStage = (st: string) => stageOfRecordedStep(st) ?? st
  const inWindow = (at?: string) => !!at && at >= window.from && at < window.to
  // 候选: 这一道的、最近报过的 (完成的那一道落在哪天要看完成时间, 先放宽三个月捞)。
  const since = new Date(Date.parse(window.from) - 90 * 86400000).toISOString()
  const candidates = entries.filter(
    (e) => (!stage || eventStage(e.stage) === stage) && e.shares.some((sh) => !!sh.at && sh.at >= since),
  )
  const caps = await getStageDoneCaps(
    candidates.map((e) => ({ partId: e.partId, stage: eventStage(e.stage) })),
  )
  // 跟账号那张表同一个口径 (于海伟 2026-12-05 / 12-09: 个人报工比账号多):
  //   做完的那一道 —— 按点完成那天算 (账号就是这么算的), 不按选人那天: 事后补
  //     选人不会跑到别的月份。之前几天边做边报、账号那天已经算过的件数扣掉。
  //   还在做的 —— 报了几件按报的那天算, 最多算到已报的件数。
  //   撤销回去没报数的 —— 不算。几个人填的件数加起来超过上限的按比例缩回去。
  type Placed = { e: (typeof candidates)[number]; scale: number; anchor?: string }
  const placed: Placed[] = []
  for (const e of candidates) {
    const key = workSplitKey(e.partId, eventStage(e.stage))
    const c = caps.get(key)
    if (!c) continue
    const claimed = e.shares.reduce((t, sh) => t + sh.qty, 0)
    if (!(claimed > 0)) continue
    if (c.done) {
      if (!inWindow(c.finishedAt)) continue
      const earlier = (workSplits[key] ?? [])
        .filter((sh) => !!sh.at && sh.at < window.from)
        .reduce((t, sh) => t + sh.qty, 0)
      const cap = Math.max(0, (e.part?.qty ?? claimed) - earlier)
      if (cap > 0) placed.push({ e, scale: Math.min(1, cap / claimed), anchor: c.finishedAt })
    } else if (c.doneQty > 0) {
      placed.push({ e, scale: Math.min(1, c.doneQty / claimed) })
    }
  }
  const per = showMoney
    ? await getPerPieceValues(placed.map(({ e }) => ({ partId: e.partId, stage: eventStage(e.stage) })))
    : new Map<string, number>()
  const byName = new Map<string, PersonRow>()
  // 底漆、面漆 / 正面、反面是分开记的 —— 选「喷漆」/「操机」时一起列出来。
  for (const { e, scale, anchor } of placed) {
    for (const raw of e.shares) {
      const at = anchor ?? raw.at
      if (!at || !inWindow(at)) continue
      const sh = { ...raw, at, qty: Math.round(raw.qty * scale * 100) / 100 }
      if (!(sh.qty > 0)) continue
      let p = byName.get(sh.name)
      if (!p) {
        p = { name: sh.name, finishes: 0, pieces: 0, valueCny: 0, lastTs: sh.at, items: [] }
        byName.set(sh.name, p)
      }
      p.finishes += 1
      p.pieces = Math.round((p.pieces + sh.qty) * 100) / 100
      // 两小步是那一道 (5%) 的两半 —— 平分, 各拿一半, 合起来还是一道。
      const share = stageOfRecordedStep(e.stage) ? 0.5 : 1
      const value = Math.round(sh.qty * (per.get(workSplitKey(e.partId, eventStage(e.stage))) ?? 0) * share * 100) / 100
      p.valueCny = Math.round((p.valueCny + value) * 100) / 100
      if (sh.at > p.lastTs) p.lastTs = sh.at
      p.items.push({
        partId: e.partId,
        jobId: e.part?.jobId ?? '',
        jobNo: e.part?.jobNo ?? '',
        customer: e.part?.customer ?? '',
        partName: e.part?.name ?? '',
        stage: e.stage,
        qty: sh.qty,
        partQty: e.part?.qty ?? 0,
        at: sh.at,
        valueCny: value,
      })
    }
  }
  const out = [...byName.values()]
  for (const p of out) p.items.sort((a, b) => b.at.localeCompare(a.at))
  return out.sort((a, b) => b.pieces - a.pieces || b.finishes - a.finishes)
}
