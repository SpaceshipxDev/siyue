import 'server-only'
import type { Stage } from './data'
import { STAGES, stageOfRecordedStep } from './data'
import { supabase } from './supabase'
import { today, shanghaiWindow, shanghaiRangeWindow, shiftDate } from './today'
import { getPersonSplits, getWorkSplits, workSplitKey, type WorkShare } from './work-split'
import { applyFamilyValues, getFamilyJobIds, getQualityNames, PROGRAMMING_QTY_CAP, RATED_STAGES } from './part-family'
import { getValueEdits } from './report-value'
import { getGroupMembers } from './report-group'
import { sharedRead } from './shared-read'

// Read shapes for the /pulse (现场) surface. Hits the views from
// migration 0019_pulse_views.sql — nothing here computes; the SQL does.
//
// Both loaders return scalar primitives, never typed-row objects, because
// the page renders them directly without further server-side reshaping.

export type StationWipRow = {
  stage: Stage
  jobsHere: number
  partsHere: number
  /** Parts here whose unit_price_cny AND line_total_cny are both NULL —
   *  the ¥0 contributors. Surfaced on the tile so a ¥0 column reads as
   *  "we don't know" instead of "this stage is worthless." */
  partsUnpriced: number
  wipCny: number
}

export type StationEventKind = 'started' | 'finished'

export type StationEvent = {
  ts: string
  stage: Stage
  kind: StationEventKind
  actorName?: string
  jobId: string
  jobNo: string
  customer: string
  product: string
  partId: string
  partName: string
  partQty: number
  doneQty?: number
}

type AnyRow = Record<string, unknown>

// Tolerate two flavors of "schema lags the app code" so deploys are
// forgiving:
//   • PGRST205 — PostgREST schema cache doesn't know the view (the view
//     itself hasn't been created yet — fresh DB, migration unapplied).
//   • 42703    — Postgres "column does not exist." Hit when an older
//     version of the view IS present but a newer column the loader asks
//     for hasn't been added yet (migration partially applied / pre-update).
// Both degrade to a zero-fallback so the page renders something instead
// of 500'ing. Loud error in dev still surfaces in `next dev` logs.
function isSchemaLagError(e: unknown): boolean {
  if (!e || typeof e !== 'object') return false
  const code = (e as { code?: unknown }).code
  // PGRST205 — unknown table/view; 42703 — unknown column; PGRST202 — unknown
  // RPC; 42883 — function does not exist. All mean "schema lags the code"
  // (migration unapplied / partially applied) and degrade to empty instead
  // of 500'ing the page on a fresh or mid-deploy DB.
  return (
    code === 'PGRST205' ||
    code === '42703' ||
    code === 'PGRST202' ||
    code === '42883'
  )
}

// One row per stage. Guarantees all 9 stages are present (the view itself
// emits all 9, even when empty), so the page can render a fixed-width strip
// without zip-filling on the client.
export async function getStationWip(): Promise<StationWipRow[]> {
  const r = await supabase
    .from('station_wip')
    .select('stage, jobs_here, parts_here, parts_unpriced, wip_cny')
    .order('stage_ord', { ascending: true })
  if (r.error) {
    if (isSchemaLagError(r.error)) {
      // Pre-0019 environment — degrade to all-zeros so the page still
      // renders the strip with placeholder digits instead of a 500.
      return STAGES.map((s) => ({
        stage: s,
        jobsHere: 0,
        partsHere: 0,
        partsUnpriced: 0,
        wipCny: 0,
      }))
    }
    throw r.error
  }
  const byStage = new Map<Stage, StationWipRow>()
  for (const row of (r.data ?? []) as AnyRow[]) {
    const stage = row.stage as Stage
    byStage.set(stage, {
      stage,
      jobsHere: Number(row.jobs_here ?? 0),
      partsHere: Number(row.parts_here ?? 0),
      partsUnpriced: Number(row.parts_unpriced ?? 0),
      wipCny: Number(row.wip_cny ?? 0),
    })
  }
  // Preserve canonical STAGES order regardless of how the rows came back.
  return STAGES.map(
    (s) =>
      byStage.get(s) ?? {
        stage: s,
        jobsHere: 0,
        partsHere: 0,
        partsUnpriced: 0,
        wipCny: 0,
      },
  )
}

// Most recent stage events, optionally filtered to one stage. Limit is the
// number of rows to return, capped to the view's own LIMIT 2000.
export async function getStationEvents(opts?: {
  stage?: Stage
  limit?: number
}): Promise<StationEvent[]> {
  const limit = Math.max(1, Math.min(500, opts?.limit ?? 50))
  let q = supabase
    .from('station_events')
    .select(
      'ts, stage, kind, by_user_id, actor_name, part_id, part_name, part_qty, done_qty, job_id, job_no, customer, product',
    )
    .order('ts', { ascending: false })
    .limit(limit)
  if (opts?.stage) q = q.eq('stage', opts.stage)
  const r = await q
  if (r.error) {
    if (isSchemaLagError(r.error)) return []
    throw r.error
  }
  const out: StationEvent[] = []
  for (const row of (r.data ?? []) as AnyRow[]) {
    out.push({
      ts: row.ts as string,
      stage: row.stage as Stage,
      kind: row.kind as StationEventKind,
      actorName: (row.actor_name as string | null) ?? undefined,
      jobId: row.job_id as string,
      jobNo: (row.job_no as string | null) ?? '',
      customer: (row.customer as string | null) ?? '',
      product: (row.product as string | null) ?? '',
      partId: row.part_id as string,
      partName: (row.part_name as string | null) ?? '',
      partQty: Number(row.part_qty ?? 0),
      doneQty:
        row.done_qty == null ? undefined : Number(row.done_qty),
    })
  }
  return out
}

// === 报工 (worker output) reads — see migration 0025_worker_output.sql ===

// One worker's roll-up within a reporting window.
export type WorkerOutputRow = {
  actorName: string
  /** 完成工序 — count of part-stage completions (报工 taps, NOT distinct parts). */
  finishes: number
  /** 开始 — count of part-stages this worker started (clicked ▶) in the window. */
  starts: number
  /** 经手件数 (件次) — the part's qty counted once PER completion, so a part
   *  crossing 编程 then 操机 contributes its qty twice. Not distinct pieces. */
  pieces: number
  /** ¥ 经手 — throughput value (counted once per finished stage; not revenue). */
  valueCny: number
  /** Completions whose part had no price set — the ¥0 contributors. */
  unpriced: number
  /** 在制 — 这段时间报了、但那道工序还没做完的件数 (见 getPendingPieces)。
   *  跟 pieces 各算各的: 工序一做完, 这几件就挪到 pieces 里去。 */
  pendingPieces: number
  /** Most recent event of either kind — drives the 最后活动 column. */
  lastActiveTs?: string
}

export type WorkerEventKind = 'started' | 'finished'

// One 开始/完成 event in a worker's timeline (the per-worker drill-down).
// Carries the full component detail so the drill-down can render Excel-style
// rows (photo + 料号 + 材料 + 表面处理), matching the components table.
export type WorkerStageEvent = {
  ts: string
  kind: WorkerEventKind
  stage: Stage
  partName: string
  partQty: number
  valueCny: number
  unpriced: boolean
  jobId: string
  jobNo: string
  customer: string
  partNo?: string
  material?: string
  surfaceTreatment?: string
  /** Raw stored image URL — pass through proxiedStorageUrl() before rendering. */
  imageUrl?: string
  partId?: string
  /** 别人名下那一条里分给这个人的一份 —— 改错要去原来那个人名下改。 */
  shared?: boolean
  /** 在制 — 报了几件, 这道工序还没做完。 */
  pending?: boolean
  /** 在制那几件所在零件的总件数 —— 改在制金额时按比例换算成整道的金额。 */
  fullQty?: number
  /** 金额是于海伟手改过的 (lib/report-value)。 */
  edited?: boolean
  /** 这一条分了工, 金额只是这个人那一份 —— 整条的金额去别处改。 */
  split?: boolean
}

// Daily/weekly/monthly scoreboard: one row per worker, sorted by output.
// Aggregation runs in Postgres (worker_output RPC), so a month-wide window
// returns a handful of worker rows, not every finish event.
export async function getWorkerOutput(
  window: {
    from: string
    to: string
  },
  // Optional station filter. Undefined = the global, all-stages scoreboard
  // (报工's original behaviour); a stage re-scopes counts + value to that one
  // station. Resolves to the worker_output() p_stage param (migration 0039).
  stage?: Stage,
): Promise<WorkerOutputRow[]> {
  const r = await supabase.rpc('worker_output', {
    p_from: window.from,
    p_to: window.to,
    p_stage: stage ?? null,
  })
  if (r.error) {
    if (isSchemaLagError(r.error)) return []
    throw r.error
  }
  let out: WorkerOutputRow[] = []
  for (const row of (r.data ?? []) as AnyRow[]) {
    out.push({
      actorName: (row.actor_name as string | null) ?? '—',
      finishes: Number(row.finishes ?? 0),
      starts: Number(row.starts ?? 0),
      pieces: Number(row.pieces ?? 0),
      valueCny: Number(row.value_cny ?? 0),
      unpriced: Number(row.unpriced ?? 0),
      pendingPieces: 0,
      lastActiveTs: (row.last_active as string | null) ?? undefined,
    })
  }

  // 拆件 · 加刀 —— 零件下面 1.1 那几行, 金额按原零件重新分 (lib/part-family)。
  // worker_output 是库里汇总好的, 这里把差额补到按 ✓ 的人头上。
  const famDeltas = await getFamilyDeltas(window, stage)
  for (const r0 of out) {
    const d = famDeltas.get(r0.actorName)
    if (d) r0.valueCny = Math.max(0, Math.round((r0.valueCny + d) * 100) / 100)
  }

  // 分工 — 两个人做的那几道工序, 按报工数量摊回各自头上 (见上面那一段)。
  // 没有分工记录时 getSplitDeltas 直接返回空, 这一段等于不存在。
  const deltas = await getSplitDeltas(window, stage)
  if (deltas.size > 0) {
    const byName = new Map(out.map((r0) => [r0.actorName, r0]))
    for (const [name, d] of deltas) {
      let row = byName.get(name)
      if (!row) {
        // 只在别人名下的工序里分到活的人 — 他自己一条 ✓ 都没按过, 原来的
        // 统计里根本没有他。
        row = {
          actorName: name,
          finishes: 0,
          starts: 0,
          pieces: 0,
          valueCny: 0,
          unpriced: 0,
          pendingPieces: 0,
        }
        byName.set(name, row)
        out.push(row)
      }
      row.finishes = Math.max(0, row.finishes + d.finishes)
      row.pieces = Math.max(0, Math.round((row.pieces + d.pieces) * 100) / 100)
      row.valueCny = Math.max(
        0,
        Math.round((row.valueCny + d.valueCny) * 100) / 100,
      )
    }
    // 分完之后一件不剩、一道工序都不剩的人不该还挂在榜上 (他按的那个 ✓ 整
    // 条给了别人)。开始过工的还留着 —— 那是他真做过的事。
    out = out.filter((r0) => r0.finishes > 0 || r0.pieces > 0 || r0.starts > 0)
  }

  // 在制 — 报了几件但工序还没做完的。件数单列一栏, 不混进完成的件数里; 钱
  // 报了就算, 进经手金额。
  const pending = await getPendingPieces(window, stage)
  if (pending.size > 0) {
    const byName = new Map(out.map((r0) => [r0.actorName, r0]))
    for (const [name, pd] of pending) {
      const qty = pd.pieces
      const value = Math.round(pd.valueCny * 100) / 100
      const row = byName.get(name)
      if (row) {
        row.pendingPieces = qty
        row.valueCny = Math.round((row.valueCny + value) * 100) / 100
        continue
      }
      // 这段时间只报了在制、一道工序都没做完的人 —— 原来的统计里没有他。
      out.push({
        actorName: name,
        finishes: 0,
        starts: 0,
        pieces: 0,
        valueCny: value,
        unpriced: 0,
        pendingPieces: qty,
      })
    }
  }

  return out.sort(
    (a, b) =>
      b.finishes - a.finishes ||
      b.valueCny - a.valueCny ||
      b.pendingPieces - a.pendingPieces,
  )
}

/**
 * 拆件 · 加刀 · 返工单价改了金额的那几条完成, 还有编程按 3 件折的 (lib/part-
 * family) —— 每个按 ✓ 的人该加减多少。
 */
async function getFamilyDeltas(
  window: { from: string; to: string },
  stage?: Stage,
): Promise<Map<string, number>> {
  const out = new Map<string, number>()
  const famSet = await getFamilyJobIds()
  const jobIds = [...famSet]
  // 一个月几十张单、每张几百条 —— 一次少查几张, 再分页, 不撞 1000 行的顶。
  const chunks: string[][] = []
  for (let i = 0; i < jobIds.length; i += 20) chunks.push(jobIds.slice(i, i + 20))
  // 各块互不相干, 每次并发查 6 块 —— 原来一块一块排队, 十几个来回叠起来,
  // 工人首页要多等好几秒。结果仍按块的顺序拼回去, 跟原来一模一样。
  const perChunk: AnyRow[][] = new Array(chunks.length)
  let schemaLag = false
  for (let c = 0; c < chunks.length; c += 6) {
    await Promise.all(
      chunks.slice(c, c + 6).map(async (chunk, k) => {
        const got: AnyRow[] = []
        for (let offset = 0; offset < 20000; offset += 1000) {
          let q = supabase
            .from('worker_stage_events')
            .select('job_id, part_id, stage, actor_name, part_qty, value_cny')
            .eq('kind', 'finished')
            .gte('ts', window.from)
            .lt('ts', window.to)
            .in('job_id', chunk)
            .order('ts', { ascending: true })
            .range(offset, offset + 999)
          if (stage) q = q.eq('stage', stage)
          const r = await q
          if (r.error) {
            if (isSchemaLagError(r.error)) {
              schemaLag = true
              return
            }
            throw r.error
          }
          const batch = (r.data ?? []) as AnyRow[]
          got.push(...batch)
          if (batch.length < 1000) break
        }
        perChunk[c + k] = got
      }),
    )
    if (schemaLag) return out
  }
  const rows: AnyRow[] = perChunk.flat()
  // 编程 —— 哪张单都可能要折 (件数超过 3), 不只是上面那几张; 上面已经捞过的
  // 工单不再重复。
  if (!stage || stage === '编程') {
    for (let offset = 0; offset < 20000; offset += 1000) {
      const r = await supabase
        .from('worker_stage_events')
        .select('job_id, part_id, stage, actor_name, part_qty, value_cny')
        .eq('kind', 'finished')
        .eq('stage', '编程')
        .gt('part_qty', PROGRAMMING_QTY_CAP)
        .gte('ts', window.from)
        .lt('ts', window.to)
        .order('ts', { ascending: true })
        .range(offset, offset + 999)
      if (r.error) {
        if (isSchemaLagError(r.error)) break
        throw r.error
      }
      const batch = (r.data ?? []) as AnyRow[]
      for (const row of batch) if (!famSet.has(row.job_id as string)) rows.push(row)
      if (batch.length < 1000) break
    }
  }
  // 出货 —— 质量的人点的不算钱 (lib/part-family), 把那几条也捞进来扣掉。
  const quality = !stage || stage === '出货' ? [...(await getQualityNames())] : []
  if (quality.length > 0) {
    for (let offset = 0; offset < 20000; offset += 1000) {
      const r = await supabase
        .from('worker_stage_events')
        .select('job_id, part_id, stage, actor_name, part_qty, value_cny')
        .eq('kind', 'finished')
        .eq('stage', '出货')
        .in('actor_name', quality)
        .gte('ts', window.from)
        .lt('ts', window.to)
        .order('ts', { ascending: true })
        .range(offset, offset + 999)
      if (r.error) {
        if (isSchemaLagError(r.error)) break
        throw r.error
      }
      const batch = (r.data ?? []) as AnyRow[]
      for (const row of batch) if (!famSet.has(row.job_id as string)) rows.push(row)
      if (batch.length < 1000) break
    }
  }
  // 手工 · 打磨 · 喷漆 —— 经手金额按各自的比例折 (lib/part-family
  // STAGE_VALUE_RATES), 哪张单都要折; 上面已经捞过的工单不再重复。
  const rated = stage ? RATED_STAGES.filter((s) => s === stage) : RATED_STAGES
  if (rated.length > 0) {
    for (let offset = 0; offset < 50000; offset += 1000) {
      const r = await supabase
        .from('worker_stage_events')
        .select('job_id, part_id, stage, actor_name, part_qty, value_cny')
        .eq('kind', 'finished')
        .in('stage', rated)
        .gt('value_cny', 0)
        .gte('ts', window.from)
        .lt('ts', window.to)
        .order('ts', { ascending: true })
        .range(offset, offset + 999)
      if (r.error) {
        if (isSchemaLagError(r.error)) break
        throw r.error
      }
      const batch = (r.data ?? []) as AnyRow[]
      for (const row of batch) if (!famSet.has(row.job_id as string)) rows.push(row)
      if (batch.length < 1000) break
    }
  }
  // 手改过金额的那几条 (lib/report-value) —— 不在上面捞到的里面的也捞进来,
  // 差额一样补到按 ✓ 的人头上。
  const edits = await getValueEdits()
  const editKeys = Object.keys(edits)
  if (editKeys.length > 0) {
    const seen = new Set(rows.map((r) => workSplitKey(r.part_id as string, r.stage as string)))
    const editParts = [...new Set(editKeys.map((k) => k.split('::')[0]))]
    const got = await fetchInChunks(editParts, async (chunk) => {
      let q = supabase
        .from('worker_stage_events')
        .select('job_id, part_id, stage, actor_name, part_qty, value_cny')
        .eq('kind', 'finished')
        .gte('ts', window.from)
        .lt('ts', window.to)
        .in('part_id', chunk)
      if (stage) q = q.eq('stage', stage)
      const r = await q
      if (r.error) {
        if (isSchemaLagError(r.error)) return []
        throw r.error
      }
      return (r.data ?? []) as AnyRow[]
    })
    for (const row of got) {
      const k = workSplitKey(row.part_id as string, row.stage as string)
      if (!edits[k] || seen.has(k)) continue
      seen.add(k)
      rows.push(row)
    }
  }
  const before = await applyFamilyValues(rows)
  for (const [row, old] of before) {
    const actor = ((row.actor_name as string | null) ?? '—') || '—'
    out.set(actor, (out.get(actor) ?? 0) + Number(row.value_cny ?? 0) - old)
  }
  return out
}

// ── 报工分工 (lib/work-split) ────────────────────────────────────────────
//
// 一道工序两个人做, 系统只认按 ✓ 的那一个 —— 件数和金额全记在他头上。分工记
// 下来之后, 报工统计在算人头时把这一条按报工数量拆开: 记录在案的那个人退掉整
// 条, 每个参与的人按自己的件数进来, 金额按件数比例分。
//
// 不动 part_stages, 也不动 worker_output 那个函数 —— 只在算完之后加一层增减,
// 所以没分工的一条都不受影响, 板子和工单页看到的东西一个字没变。

export type ActorDelta = { finishes: number; pieces: number; valueCny: number }

function bumpDelta(
  map: Map<string, ActorDelta>,
  name: string,
  d: Partial<ActorDelta>,
): void {
  const cur = map.get(name) ?? { finishes: 0, pieces: 0, valueCny: 0 }
  cur.finishes += d.finishes ?? 0
  cur.pieces += d.pieces ?? 0
  cur.valueCny += d.valueCny ?? 0
  map.set(name, cur)
}

export type SplitEvent = {
  partId: string
  stage: Stage
  /** 记录在案的经手人 — 按下 ✓ 的那个账号。 */
  actorName: string
  partQty: number
  valueCny: number
  shares: WorkShare[]
}

/** 窗口里被分工的那几条完成事件, 连同它们记录在案的那个人。 */
async function splitEventsInWindow(
  splits: Record<string, WorkShare[]>,
  window: { from: string; to: string },
  stage?: Stage,
): Promise<SplitEvent[]> {
  const partIds = [...new Set(Object.keys(splits).map((k) => k.split('::')[0]))]
  if (partIds.length === 0) return []
  const rows = await fetchInChunks(partIds, async (chunk) => {
    let q = supabase
      .from('worker_stage_events')
      .select('job_id, part_id, stage, actor_name, part_qty, value_cny')
      .eq('kind', 'finished')
      .gte('ts', window.from)
      .lt('ts', window.to)
      .in('part_id', chunk)
    if (stage) q = q.eq('stage', stage)
    const r = await q
    if (r.error) {
      if (isSchemaLagError(r.error)) return []
      throw r.error
    }
    return (r.data ?? []) as AnyRow[]
  })
  await applyFamilyValues(rows)
  const out: SplitEvent[] = []
  for (const e of rows) {
    const partId = e.part_id as string
    const st = e.stage as Stage
    const shares = splits[workSplitKey(partId, st)]
    if (!shares || shares.length === 0) continue
    out.push({
      partId,
      stage: st,
      actorName: ((e.actor_name as string | null) ?? '—') || '—',
      partQty: Number(e.part_qty ?? 0),
      valueCny: Number(e.value_cny ?? 0),
      shares,
    })
  }
  return out
}

/*
 * 一条被分工的完成事件 → 每个人几件、多少钱。统计、明细、导出都走这一个, 三
 * 处说同一句话。
 *
 * 两个班组做同一个零件: 先做的那个班报了几件, 后做的那个班按 ✓ 收尾。报了数
 * 的按自己的件数算; 剩下没人认领的那几件是按 ✓ 的那个班做的。金额按件数比例
 * 分。认领的件数超过零件总数时按认领的算 (有人多报了)。
 *
 * window: 报了就算 —— 不在这段时间里报的那几件, 已经在报的那天算进「在制」了
 * (getPendingShares), 这里只占着件数 (剩下的照样算按 ✓ 的), 不再给。
 */
export function splitLines(
  actor: string,
  partQty: number,
  valueCny: number,
  shares: WorkShare[],
  window?: { from: string; to: string },
): { name: string; qty: number; valueCny: number }[] {
  const claimed = shares.reduce((s, sh) => s + sh.qty, 0)
  const total = Math.max(partQty, claimed)
  const per = total > 0 ? valueCny / total : 0
  const remainder = Math.max(0, partQty - claimed)
  const qty = new Map<string, number>()
  for (const sh of shares) {
    if (window && sh.at && (sh.at < window.from || sh.at >= window.to)) continue
    qty.set(sh.name, (qty.get(sh.name) ?? 0) + sh.qty)
  }
  if (remainder > 0) qty.set(actor, (qty.get(actor) ?? 0) + remainder)
  return [...qty].map(([name, q]) => ({ name, qty: q, valueCny: q * per }))
}

/** 每个人该加 / 该减多少 — 叠在 worker_output 的结果上。 */
async function getSplitDeltas(
  window: { from: string; to: string },
  stage?: Stage,
): Promise<Map<string, ActorDelta>> {
  const deltas = new Map<string, ActorDelta>()
  const splits = await getWorkSplits()
  if (Object.keys(splits).length === 0) return deltas
  const events = await splitEventsInWindow(splits, window, stage)
  for (const e of events) {
    // 记录在案的那个人先退掉整条, 再按各人的件数进来 (他自己的那一份也在里面)。
    bumpDelta(deltas, e.actorName, {
      finishes: -1,
      pieces: -e.partQty,
      valueCny: -e.valueCny,
    })
    for (const l of splitLines(e.actorName, e.partQty, e.valueCny, e.shares, window)) {
      bumpDelta(deltas, l.name, { finishes: 1, pieces: l.qty, valueCny: l.valueCny })
    }
  }
  return deltas
}

/*
 * 在制报工 —— 报了几件, 但这道工序还没做完。
 *
 * 一道工序做完了才有完成事件, 所以"塑料操机001 吴亦能报了 2 个"在报工统计里
 * 本来一个字都看不到 —— 要等另一个班把剩下的做完按下 ✓, 而那时整条又记在那
 * 个班头上。两个班做同一个产品, 前一个班就这么消失了。
 *
 * 所以报了就算: 件数单列在「在制」里, 钱按件数当场算进经手金额, 落在报的那一
 * 天。工序在同一段时间里做完, 这几件就挪到「完成」那一栏; 做完落在以后, 这几
 * 件已经在报的那天算过了, 完成那天不再算 (splitLines 的 window)。每件只算一次。
 */
export type PendingShare = {
  name: string
  qty: number
  valueCny: number
  at: string
  partId: string
  stage: Stage
  /** 这个零件的一条开始/完成记录 — 零件信息和单价从它上面拿; 没有就算不出钱。 */
  row?: AnyRow
}

export async function getPendingShares(
  window: { from: string; to: string },
  stage?: Stage,
  actorName?: string,
): Promise<PendingShare[]> {
  const splits = await getWorkSplits()
  if (Object.keys(splits).length === 0) return []
  // 这个窗口里已经结算掉的那几条 —— 它们的件数算在"完成"里, 不再算在制。
  const settled = new Set(
    (await splitEventsInWindow(splits, window, stage)).map((e) =>
      workSplitKey(e.partId, e.stage),
    ),
  )
  const picked: PendingShare[] = []
  for (const [key, shares] of Object.entries(splits)) {
    if (settled.has(key)) continue
    const [partId, st] = key.split('::') as [string, Stage]
    if (stage && st !== stage) continue
    for (const sh of shares) {
      if (actorName && sh.name !== actorName) continue
      // 没有时间的是早期手写的分工 — 算不出落在哪一天, 不进在制。
      if (!sh.at || sh.at < window.from || sh.at >= window.to) continue
      picked.push({ name: sh.name, qty: sh.qty, valueCny: 0, at: sh.at, partId, stage: st })
    }
  }
  if (picked.length === 0) return picked

  const priced = await partPriceRows(picked)
  for (const p of picked) {
    const row = priced.get(workSplitKey(p.partId, p.stage))
    if (!row) continue
    p.row = row
    p.valueCny = (p.qty * Number(row.value_cny ?? 0)) / Number(row.part_qty)
  }
  return picked
}

// 单价 — 从这个零件已有的开始/完成记录上拿 (经手金额按零件算), 同一道工序
// 的优先。一个零件几道工序、每道两条, 所以一次少查几个零件, 不撞 1000 行。
// 键是 workSplitKey(partId, stage); 一条记录都没有的零件不在里面 (算不出钱)。
async function partPriceRows(keys: { partId: string; stage: string }[]): Promise<Map<string, AnyRow>> {
  const out = new Map<string, AnyRow>()
  const ids = [...new Set(keys.map((k) => k.partId).filter(Boolean))]
  const rows: AnyRow[] = []
  for (let i = 0; i < ids.length; i += 30) {
    const r = await supabase
      .from('worker_stage_events')
      .select(
        'ts, kind, stage, part_id, part_name, part_no, part_qty, value_cny, is_unpriced, is_allocated, job_id, job_no, customer, material, surface_treatment, image_url',
      )
      .in('part_id', ids.slice(i, i + 30))
      .order('ts', { ascending: false })
    if (r.error) {
      if (isSchemaLagError(r.error)) return out
      throw r.error
    }
    rows.push(...((r.data ?? []) as AnyRow[]))
  }
  for (const k of keys) {
    const mine = rows.filter((x) => x.part_id === k.partId && Number(x.part_qty ?? 0) > 0)
    const row = mine.find((x) => x.stage === k.stage) ?? mine[0]
    // 拷一份, 记成要的那一道 —— 拆件 · 加刀的金额是按道算的。
    if (row) out.set(workSplitKey(k.partId, k.stage), { ...row, stage: k.stage })
  }
  await applyFamilyValues([...out.values()])
  return out
}

/** 每件多少钱 (经手金额) — 个人报工按件数算钱用。键是 workSplitKey(partId, stage)。 */
export async function getPerPieceValues(
  keys: { partId: string; stage: string }[],
): Promise<Map<string, number>> {
  const rows = await partPriceRows(keys)
  const out = new Map<string, number>()
  for (const [k, row] of rows) out.set(k, Number(row.value_cny ?? 0) / Number(row.part_qty))
  return out
}

/** 每个人的在制 — 件数, 和按件数算的钱。 */
export async function getPendingPieces(
  window: { from: string; to: string },
  stage?: Stage,
): Promise<Map<string, { pieces: number; valueCny: number }>> {
  const out = new Map<string, { pieces: number; valueCny: number }>()
  for (const p of await getPendingShares(window, stage)) {
    const cur = out.get(p.name) ?? { pieces: 0, valueCny: 0 }
    cur.pieces = Math.round((cur.pieces + p.qty) * 100) / 100
    cur.valueCny += p.valueCny
    out.set(p.name, cur)
  }
  return out
}

// One worker's stage events (开始 + 完成) within a window, newest first.
// Powers the 报工 drill-down. Bounded by `limit` so the read stays cheap.
export async function getWorkerTimeline(opts: {
  actorName: string
  from: string
  to: string
  /** Restrict to one event kind — the 报工 "completed components" view passes
   *  'finished' so the Excel rows are exactly the parts they finished. */
  kind?: WorkerEventKind
  /** Restrict to one station — the per-station 报工 cut filters the drill-down
   *  to the parts this worker finished *at that stage*. */
  stage?: Stage
  limit?: number
}): Promise<WorkerStageEvent[]> {
  const limit = Math.max(1, Math.min(500, opts.limit ?? 200))
  // worker_output excludes NULL-actor rows, so the scoreboard never links to
  // an unattributed worker — a plain equality filter is all we need here.
  let q = supabase
    .from('worker_stage_events')
    .select(
      'ts, kind, stage, part_id, part_name, part_qty, value_cny, is_unpriced, job_id, job_no, customer, part_no, material, surface_treatment, image_url, actor_name',
    )
    .eq('actor_name', opts.actorName)
    .gte('ts', opts.from)
    .lt('ts', opts.to)
    .order('ts', { ascending: false })
    .limit(limit)
  if (opts.kind) q = q.eq('kind', opts.kind)
  if (opts.stage) q = q.eq('stage', opts.stage)
  const r = await q
  if (r.error) {
    if (isSchemaLagError(r.error)) return []
    throw r.error
  }
  const toEvent = (row: AnyRow): WorkerStageEvent => ({
    ts: row.ts as string,
    kind: row.kind as WorkerEventKind,
    stage: row.stage as Stage,
    partName: (row.part_name as string | null) ?? '',
    partQty: Number(row.part_qty ?? 0),
    valueCny: Number(row.value_cny ?? 0),
    unpriced: Boolean(row.is_unpriced),
    jobId: row.job_id as string,
    jobNo: (row.job_no as string | null) ?? '',
    customer: (row.customer as string | null) ?? '',
    partNo: (row.part_no as string | null) ?? undefined,
    material: (row.material as string | null) ?? undefined,
    surfaceTreatment: (row.surface_treatment as string | null) ?? undefined,
    imageUrl: (row.image_url as string | null) ?? undefined,
    partId: (row.part_id as string | null) ?? undefined,
    edited: row.value_edited === true || undefined,
  })
  const raw = (r.data ?? []) as AnyRow[]
  await applyFamilyValues(raw)
  const out: WorkerStageEvent[] = raw.map(toEvent)

  // 分工 — 明细要跟统计说同一句话。两个人做的那道工序: 这个人的那一条按他
  // 自己的件数缩回去 (没他的份就整条拿掉), 记在别人名下、但有他一份的那几
  // 条补进来。没有分工记录时这一段等于不存在。
  const splits = await getWorkSplits()
  if (Object.keys(splits).length === 0) return out

  const sharesOf = (partId: string | undefined, stage: Stage) =>
    partId ? splits[workSplitKey(partId, stage)] : undefined
  // 这个人在一条被分工的完成里那一份 (件数 + 按件数分的钱); 没他的份 = undefined。
  const mineOf = (ev: WorkerStageEvent, actor: string, shares: WorkShare[]) =>
    splitLines(actor, ev.partQty, ev.valueCny, shares, opts).find((l) => l.name === opts.actorName)
  // 钱按这么多件分 (同 splitLines) —— 改这一份的金额时换算回整道。
  const totalOf = (ev: WorkerStageEvent, shares: WorkShare[]) =>
    Math.max(ev.partQty, shares.reduce((s, sh) => s + sh.qty, 0)) || undefined

  const mine: WorkerStageEvent[] = []
  for (const [i, ev] of out.entries()) {
    const partId = (raw[i].part_id as string | null) ?? undefined
    const shares = ev.kind === 'finished' ? sharesOf(partId, ev.stage) : undefined
    if (!shares || shares.length === 0) {
      mine.push(ev)
      continue
    }
    const own = mineOf(ev, opts.actorName, shares)
    if (!own) continue // 这条整条给了别人
    mine.push({
      ...ev,
      split: true,
      fullQty: totalOf(ev, shares),
      partQty: Math.round(own.qty * 100) / 100,
      valueCny: Math.round(own.valueCny * 100) / 100,
    })
  }

  // 记在别人名下、但分给了这个人的那几条。
  const otherPartIds = [
    ...new Set(
      Object.entries(splits)
        .filter(([, shares]) => shares.some((x) => x.name === opts.actorName))
        .map(([k]) => k.split('::')[0]),
    ),
  ]
  if (opts.kind === 'started') return mine

  const extraRows = await fetchInChunks(otherPartIds, async (chunk) => {
    let q2 = supabase
      .from('worker_stage_events')
      .select(
        'ts, kind, stage, part_id, part_name, part_qty, value_cny, is_unpriced, job_id, job_no, customer, part_no, material, surface_treatment, image_url, actor_name',
      )
      .eq('kind', 'finished')
      .neq('actor_name', opts.actorName)
      .gte('ts', opts.from)
      .lt('ts', opts.to)
      .in('part_id', chunk)
    if (opts.stage) q2 = q2.eq('stage', opts.stage)
    const rr = await q2
    if (rr.error) {
      if (isSchemaLagError(rr.error)) return []
      throw rr.error
    }
    return (rr.data ?? []) as AnyRow[]
  })
  await applyFamilyValues(extraRows)
  for (const row of extraRows) {
    const ev = toEvent(row)
    const shares = sharesOf((row.part_id as string | null) ?? undefined, ev.stage)
    if (!shares || shares.length === 0) continue
    const own = mineOf(ev, ((row.actor_name as string | null) ?? '—') || '—', shares)
    if (!own) continue
    mine.push({
      ...ev,
      shared: true,
      fullQty: totalOf(ev, shares),
      partQty: Math.round(own.qty * 100) / 100,
      valueCny: Math.round(own.valueCny * 100) / 100,
    })
  }

  // 报了、工序还没做完的那几件 —— 报了就算, 明细跟统计对得上。
  for (const p of await getPendingShares(opts, opts.stage, opts.actorName)) {
    if (!p.row) continue
    mine.push({
      ...toEvent(p.row),
      ts: p.at,
      stage: p.stage,
      shared: true,
      pending: true,
      partQty: p.qty,
      fullQty: Number(p.row.part_qty ?? 0) || undefined,
      valueCny: Math.round(p.valueCny * 100) / 100,
    })
  }
  return mine
    .sort((a, b) => (a.ts < b.ts ? 1 : a.ts > b.ts ? -1 : 0))
    .slice(0, limit)
}

// Everyone who has ever reported work in the last `days` — the historic half
// of 报工's 找人 roster. The users table holds current accounts; this catches
// free-text actors and people whose account was since deactivated, so a search
// for 张三 still finds his March output. One worker_output aggregate (a handful
// of rows back), not an event scan.
export async function getReportActorNames(days = 365): Promise<{ name: string; lastActiveTs?: string }[]> {
  const to = today()
  const from = shiftDate(to, 'day', -days)
  const rows = await getWorkerOutput(shanghaiRangeWindow(from, to))
  return rows
    .filter((r) => r.actorName && r.actorName !== '—')
    .map((r) => ({ name: r.actorName, lastActiveTs: r.lastActiveTs }))
}

// Today's 报工 scoreboard for one station — the station-axis cut of
// worker_output(): one row per worker, ranked by finishes, counting only their
// work *at this stage*, over the factory-local current day. Powers the
// per-station 报工 block embedded on the dashboard station tab; the full ranged
// view (any date range, drill-downs) lives at /report?stage=<stage>.
export async function getStationOutput(stage: Stage): Promise<WorkerOutputRow[]> {
  const window = shanghaiWindow(today(), 'day')
  return getWorkerOutput(window, stage)
}

// One worker's own numbers — today + this ISO week — for the personal "今日
// 产出" headline a floor worker sees the moment they land on their home view.
// Two worker_output() reads (factory-local day + week), each filtered down to
// this actor's row. Deliberately ALL-stages (no p_stage): it's "everything you
// pushed through today," not just your home station, so a worker who pitched in
// elsewhere still sees their full contribution.
export type WorkerSelfStats = {
  /** 完成工序 today — count of part-stage completions (报工 taps). */
  todayFinishes: number
  /** Physical pieces across today's completions. */
  todayPieces: number
  /** ¥ 经手 today — value that flowed through their hands. */
  todayValueCny: number
  /** Today's completions whose part had no price set (the ¥0 contributors). */
  todayUnpriced: number
  /** 完成工序 this week (Mon–Sun). */
  weekFinishes: number
  weekPieces: number
  /** 这个账号上用别的报工人名字报过工的人 —— 一起算进来了 (见下)。 */
  members: string[]
  /** 写下来的组员 (lib/report-group); null = 不是工位账号, 没有组。 */
  listed: string[] | null
}

// 今日产出那张卡。groupUserId 给了的话 (工位账号), 写下来的组员 (lib/
// report-group) 的产出一起算 —— 于海伟 2026-11-11: 杨炫增在金属操机001高发祥
// 这个组, 他报的工在这个组的汇总里没有。
//
// 不再去翻 station_events 找"这个账号上还有谁报过工": 那张视图很重, 而车间
// 每报一次工首页就刷新一次, 一天成千上万遍, 把整个系统拖慢了 (2026-11-12)。
export async function getWorkerSelfStats(
  actorName: string,
  groupUserId?: string,
): Promise<WorkerSelfStats> {
  const t = today()
  const week = shanghaiWindow(t, 'week')
  const dayWindow = shanghaiWindow(t, 'day')
  // 全厂今天 / 本周的报工汇总对每个人都一样 —— 车间每个账号打开首页都要,
  // 同时来的一起等、十秒内共用, 一有报工就重算 (于海伟 2026-12-01: 系统慢)。
  const output = (w: { from: string; to: string }) =>
    sharedRead(`worker-output:${w.from}:${w.to}`, 10_000, () => getWorkerOutput(w), {
      followWrites: true,
    })
  const [dayRows, weekRows, listed] = await Promise.all([
    output(dayWindow),
    output(week),
    groupUserId ? getGroupMembers(groupUserId).catch(() => []) : Promise.resolve([]),
  ])
  const members = listed.filter((n) => n !== actorName)
  const names = new Set([actorName, ...members])
  // 是不是这个组的人 —— 组员名单上的, 或者就是账号名里的那个人 ("金属操机001
  // 高发祥" 里的高发祥, 没写进组员也算自己组的)。
  const inGroup = (n: string) => names.has(n) || (n.length >= 2 && actorName.includes(n))
  const sum = (
    rows: WorkerOutputRow[],
    k: 'finishes' | 'pieces' | 'valueCny' | 'unpriced',
  ) => rows.filter((r) => names.has(r.actorName)).reduce((a, r) => a + r[k], 0)
  // 几个人一起做的 (操机、车铣、喷漆按 ✓ 时选了几个人): 账号统计整条记在按 ✓
  // 的人头上, 这里按各人的件数挪 —— 别组的人做的那份扣出去, 本组的人在别组账
  // 号上做的那份算进来 (于海伟 2026-11-26)。读不到就照原样。
  const moved = await personGroupDelta(dayWindow, inGroup).catch(() => ({ pieces: 0, valueCny: 0 }))
  return {
    todayFinishes: sum(dayRows, 'finishes'),
    todayPieces: Math.max(0, Math.round((sum(dayRows, 'pieces') + moved.pieces) * 100) / 100),
    todayValueCny: Math.max(0, Math.round((sum(dayRows, 'valueCny') + moved.valueCny) * 100) / 100),
    todayUnpriced: sum(dayRows, 'unpriced'),
    weekFinishes: sum(weekRows, 'finishes'),
    weekPieces: sum(weekRows, 'pieces'),
    members,
    listed: groupUserId ? listed : null,
  }
}

/*
 * 个人报工 (操机、车铣、喷漆选的人) 对一个组的今日产出该加减多少。
 *
 * 账号统计 (worker_output) 把一道工序整条记在按 ✓ 的人头上; 个人报工记着这
 * 一道其实是谁、各做了几件。按 ✓ 的在组里、做的人不在 —— 那几件和钱扣出去;
 * 按 ✓ 的不在组里、做的人在 —— 加进来。钱按这一条完成的金额按件数算; 喷漆的
 * 底漆面漆 (操机的正反面) 各是那一道的一半。
 */
async function personGroupDelta(
  window: { from: string; to: string },
  inGroup: (name: string) => boolean,
): Promise<{ pieces: number; valueCny: number }> {
  const out = { pieces: 0, valueCny: 0 }
  // 这一段对谁都一样, 首页每次刷新都要 —— 同时来的一起等, 十秒内共用, 一有写
  // 就重算 (lib/shared-read)。
  const events = await sharedRead(
    `person-events:${window.from}`,
    10_000,
    () => loadPersonEvents(window),
    { followWrites: true },
  )
  for (const e of events) {
    const presserIn = inGroup(e.actor)
    for (const sh of e.shares) {
      if (presserIn === inGroup(sh.name)) continue
      const sign = presserIn ? -1 : 1
      out.pieces += sign * sh.qty
      out.valueCny += sign * sh.qty * e.per
    }
  }
  return out
}

type PersonEvent = { actor: string; per: number; shares: { name: string; qty: number }[] }

// 这段时间里完成的、选过人的那几条 —— 按 ✓ 的是谁、每件多少钱、各人几件。
// 只查这段时间里报过的那几个零件: 全部个人报工有上千条, 以前每次刷新首页都整
// 份拿去库里一批一批查, 系统就慢了 (于海伟 2026-12-01)。
async function loadPersonEvents(window: { from: string; to: string }): Promise<PersonEvent[]> {
  const inWindow = (at?: string) => !!at && at >= window.from && at < window.to
  const entries = (await getPersonSplits()).filter((e) => e.shares.some((sh) => inWindow(sh.at)))
  if (entries.length === 0) return []
  // 零件::工序 → 各人几件 (小步折成那一道的一半)。
  const byKey = new Map<string, { name: string; qty: number }[]>()
  for (const e of entries) {
    const step = stageOfRecordedStep(e.stage)
    const k = workSplitKey(e.partId, step ?? e.stage)
    const list = byKey.get(k) ?? []
    for (const sh of e.shares) list.push({ name: sh.name, qty: step ? sh.qty / 2 : sh.qty })
    byKey.set(k, list)
  }
  const partIds = [...new Set(entries.map((e) => e.partId))]
  const rows = await fetchInChunks(partIds, async (chunk) => {
    const r = await supabase
      .from('worker_stage_events')
      .select('job_id, part_id, stage, actor_name, part_qty, value_cny')
      .eq('kind', 'finished')
      .gte('ts', window.from)
      .lt('ts', window.to)
      .in('part_id', chunk)
    if (r.error) {
      if (isSchemaLagError(r.error)) return []
      throw r.error
    }
    return (r.data ?? []) as AnyRow[]
  })
  await applyFamilyValues(rows)
  const out: PersonEvent[] = []
  for (const e of rows) {
    const shares = byKey.get(workSplitKey(e.part_id as string, e.stage as string))
    if (!shares) continue
    const partQty = Number(e.part_qty ?? 0)
    // 几个人填的件数加起来超过零件数 —— 按比例缩回去 (跟报工统计一个口径)。
    const claimed = shares.reduce((t, sh) => t + sh.qty, 0)
    const scale = partQty > 0 && claimed > partQty ? partQty / claimed : 1
    out.push({
      actor: ((e.actor_name as string | null) ?? '').trim(),
      per: partQty > 0 ? Number(e.value_cny ?? 0) / partQty : 0,
      shares: scale === 1 ? shares : shares.map((sh) => ({ ...sh, qty: sh.qty * scale })),
    })
  }
  return out
}

// Formatter for event timestamps. Mirrors the floor-friendly compact form:
//   < 1 min ago     → 刚刚
//   < 60 min ago    → N 分钟前
//   < 24 h, today   → HH:MM
//   prior day(s)    → MM-DD HH:MM
//
// Pure / deterministic given (ts, now); page can pass an explicit `now` so
// SSR and the (eventual) client refresh agree on the rendered string.
export function formatEventTs(ts: string, now: Date = new Date()): string {
  const d = new Date(ts)
  if (Number.isNaN(d.getTime())) return ''
  const diffMs = now.getTime() - d.getTime()
  const diffMin = Math.floor(diffMs / 60_000)
  if (diffMin < 1) return '刚刚'
  if (diffMin < 60) return `${diffMin} 分钟前`
  // Clock parts in factory time (Asia/Shanghai, fixed +08:00 — no DST), not
  // the machine's local timezone: shift the instant by +8h, read UTC fields.
  const SH = 8 * 60 * 60 * 1000
  const sd = new Date(d.getTime() + SH)
  const sn = new Date(now.getTime() + SH)
  const sameDay =
    sd.getUTCFullYear() === sn.getUTCFullYear() &&
    sd.getUTCMonth() === sn.getUTCMonth() &&
    sd.getUTCDate() === sn.getUTCDate()
  const hh = String(sd.getUTCHours()).padStart(2, '0')
  const mm = String(sd.getUTCMinutes()).padStart(2, '0')
  if (sameDay) return `${hh}:${mm}`
  const mo = String(sd.getUTCMonth() + 1).padStart(2, '0')
  const dd = String(sd.getUTCDate()).padStart(2, '0')
  return `${mo}-${dd} ${hh}:${mm}`
}

// === 报工 per-station cockpit reads (the /report?stage=<X> view) ===
//
// One station answers three questions a human actually asks standing at it:
//   ① 停留超期 — which components have been sitting here too long (bottleneck)
//   ② 本工段人员 — who worked here this period, and (drill) exactly what they did
//   ③ 流经工单 — which jobs flowed through here this period
// All derived from part_stages; ② + ③ share ONE query (worker_stage_events),
// grouped in JS so the client can expand people → jobs → components instantly
// without a round-trip. Cascade back-fills are excluded upstream in the view /
// RPC (migration 0071), so a shipper no longer pollutes a station's numbers.

/** A component that has been sitting in_progress at a station past the age cut. */
export type StuckPart = {
  partId: string
  partName: string
  partNo?: string
  jobId: string
  jobNo: string
  customer: string
  qty: number
  doneQty?: number
  /** ISO instant work began at this stage. */
  startedAt: string
  /** Whole days since startedAt (floor), for the "在此 N 天" tag. */
  daysHere: number
  imageUrl?: string
}

// Split an id list into chunks so a `.in(col, ids)` never overflows undici's
// ~16KB request-header limit (see project memory / getOutsourceBlockRows).
async function fetchInChunks<T>(
  ids: string[],
  run: (chunk: string[]) => Promise<T[]>,
): Promise<T[]> {
  const CHUNK = 100
  const out: T[] = []
  for (let i = 0; i < ids.length; i += CHUNK) {
    out.push(...(await run(ids.slice(i, i + CHUNK))))
  }
  return out
}

/**
 * 班组对账 (于海伟 2026-12-09: 金属操机、塑料操机几个账号, 个人报工金额和班组
 * 对不上) —— 这段时间每个账号在操机 / 车铣 / 喷漆上完成的那几道: 账号记了多少
 * 钱, 其中按 ✓ 时选了人、分到个人的有多少, 剩下的就是「没选人」(跳过了), 只
 * 记在账号上。没选人的逐条列出来, 好去补。只列用过「选人」的账号 (班组账号)。
 *
 * 分到个人的那份跟个人报工同一个口径: 几个人填的件数加起来最多算到零件数; 喷
 * 漆的底漆、面漆各是那一道的一半。
 */
export type ReconcileItem = {
  jobId: string
  jobNo: string
  partName: string
  stage: string
  qty: number
  valueCny: number
  at: string
}
export type ReconcileRow = {
  actor: string
  totalCny: number
  assignedCny: number
  unassigned: ReconcileItem[]
}

export async function getPersonReconcile(
  window: { from: string; to: string },
  stage?: Stage,
): Promise<ReconcileRow[]> {
  const stages = stage ? [stage] : ['操机', '车铣', '喷漆']
  const [entries, workSplits] = await Promise.all([getPersonSplits(), getWorkSplits()])
  // 零件::工序 → 分到个人的件数 (小步折一半)。
  const claimed = new Map<string, number>()
  for (const e of entries) {
    const step = stageOfRecordedStep(e.stage)
    const k = workSplitKey(e.partId, step ?? e.stage)
    const q = e.shares.reduce((t, sh) => t + sh.qty, 0) * (step ? 0.5 : 1)
    claimed.set(k, (claimed.get(k) ?? 0) + q)
  }
  const rows: AnyRow[] = []
  for (let offset = 0; offset < 50000; offset += 1000) {
    const r = await supabase
      .from('worker_stage_events')
      .select('ts, job_id, job_no, part_id, part_name, stage, actor_name, part_qty, value_cny')
      .eq('kind', 'finished')
      .in('stage', stages)
      .gte('ts', window.from)
      .lt('ts', window.to)
      .order('ts', { ascending: true })
      .range(offset, offset + 999)
    if (r.error) {
      if (isSchemaLagError(r.error)) break
      throw r.error
    }
    const batch = (r.data ?? []) as AnyRow[]
    rows.push(...batch)
    if (batch.length < 1000) break
  }
  await applyFamilyValues(rows)
  const byActor = new Map<string, ReconcileRow>()
  const picking = new Set<string>() // 用过「选人」的账号
  for (const e of rows) {
    const actor = ((e.actor_name as string | null) ?? '—').trim() || '—'
    let a = byActor.get(actor)
    if (!a) {
      a = { actor, totalCny: 0, assignedCny: 0, unassigned: [] }
      byActor.set(actor, a)
    }
    const partQty = Number(e.part_qty ?? 0)
    const k = workSplitKey(e.part_id as string, e.stage as string)
    // 之前几天边做边报、账号那天已经算过的件数 —— 这段时间里账号只算剩下的,
    // 个人也一样 (跟报工统计同一个口径)。
    const earlier = (workSplits[k] ?? [])
      .filter((sh) => !!sh.at && sh.at < window.from)
      .reduce((t, sh) => t + sh.qty, 0)
    const left = Math.max(0, partQty - earlier)
    const per = partQty > 0 ? Number(e.value_cny ?? 0) / partQty : 0
    const value = per * left
    const got = Math.min(claimed.get(k) ?? 0, left)
    const assigned = per * got
    a.totalCny += value
    a.assignedCny += assigned
    if (got > 0) picking.add(actor)
    const rest = value - assigned
    if (rest > 0.005)
      a.unassigned.push({
        jobId: (e.job_id as string) ?? '',
        jobNo: (e.job_no as string | null) ?? '',
        partName: (e.part_name as string | null) ?? '',
        stage: e.stage as string,
        qty: Math.round((left - got) * 100) / 100,
        valueCny: Math.round(rest * 100) / 100,
        at: e.ts as string,
      })
  }
  return [...byActor.values()]
    .filter((a) => picking.has(a.actor))
    .map((a) => ({
      ...a,
      totalCny: Math.round(a.totalCny * 100) / 100,
      assignedCny: Math.round(a.assignedCny * 100) / 100,
      unassigned: a.unassigned.sort((x, y) => y.at.localeCompare(x.at)),
    }))
    .sort((x, y) => y.totalCny - x.totalCny)
}

/**
 * 这几个零件的这几道现在做到哪了 —— 个人报工统计用 (于海伟 2026-12-05: 11 月操
 * 机个人报工比账号多)。键是 workSplitKey(partId, stage), 值是这一道还算数的件
 * 数上限: 做完了是零件数 (partQty 由调用方给), 进行中是已经报了的件数, 没开
 * 始 / 撤销回去没报数的是 0。没有这一道的零件不在里面。
 */
export async function getStageDoneCaps(
  keys: { partId: string; stage: string }[],
): Promise<Map<string, { done: boolean; doneQty: number; finishedAt?: string }>> {
  const out = new Map<string, { done: boolean; doneQty: number; finishedAt?: string }>()
  const want = new Set(keys.map((k) => workSplitKey(k.partId, k.stage)))
  const stages = [...new Set(keys.map((k) => k.stage))]
  const ids = [...new Set(keys.map((k) => k.partId))]
  if (ids.length === 0) return out
  const rows = await fetchInChunks(ids, async (chunk) => {
    const r = await supabase
      .from('part_stages')
      .select('part_id, stage, status, done_qty, finished_at')
      .in('part_id', chunk)
      .in('stage', stages)
    if (r.error) {
      if (isSchemaLagError(r.error)) return []
      throw r.error
    }
    return (r.data ?? []) as AnyRow[]
  })
  for (const r of rows) {
    const k = workSplitKey(r.part_id as string, r.stage as string)
    if (!want.has(k)) continue
    out.set(k, { done: r.status === 'done', doneQty: Number(r.done_qty ?? 0), finishedAt: (r.finished_at as string | null) ?? undefined })
  }
  return out
}

// Components stuck in_progress at `stage` for at least `minDays`, longest first.
// Bounded — a station rarely has more than a few dozen genuinely stuck parts.
export async function getStationStuck(
  stage: Stage,
  minDays: number,
  now: Date = new Date(),
): Promise<StuckPart[]> {
  const cutoffIso = new Date(now.getTime() - minDays * 86_400_000).toISOString()
  const ps = await supabase
    .from('part_stages')
    .select('part_id, started_at, done_qty')
    .eq('stage', stage)
    .eq('status', 'in_progress')
    .lt('started_at', cutoffIso)
    .order('started_at', { ascending: true })
    .limit(300)
  if (ps.error) {
    if (isSchemaLagError(ps.error)) return []
    throw ps.error
  }
  const rows = (ps.data ?? []) as AnyRow[]
  if (rows.length === 0) return []

  const partIds = rows.map((r) => r.part_id as string)
  const parts = await fetchInChunks(partIds, async (chunk) => {
    const r = await supabase
      .from('parts')
      .select('id, name, qty, part_no, image_url, job_id')
      .in('id', chunk)
    if (r.error) throw r.error
    return (r.data ?? []) as AnyRow[]
  })
  const partById = new Map(parts.map((p) => [p.id as string, p]))

  const jobIds = [...new Set(parts.map((p) => p.job_id as string))]
  const jobs = await fetchInChunks(jobIds, async (chunk) => {
    const r = await supabase
      .from('jobs')
      .select('id, job_no, customer')
      .in('id', chunk)
    if (r.error) throw r.error
    return (r.data ?? []) as AnyRow[]
  })
  const jobById = new Map(jobs.map((j) => [j.id as string, j]))

  const out: StuckPart[] = []
  for (const row of rows) {
    const p = partById.get(row.part_id as string)
    if (!p) continue
    const j = jobById.get(p.job_id as string)
    const startedAt = row.started_at as string
    const daysHere = Math.floor(
      (now.getTime() - new Date(startedAt).getTime()) / 86_400_000,
    )
    out.push({
      partId: p.id as string,
      partName: (p.name as string | null) ?? '部件',
      partNo: (p.part_no as string | null) ?? undefined,
      jobId: p.job_id as string,
      jobNo: (j?.job_no as string | null) ?? '',
      customer: (j?.customer as string | null) ?? '',
      qty: Number(p.qty ?? 0),
      doneQty: row.done_qty == null ? undefined : Number(row.done_qty),
      startedAt,
      daysHere,
      imageUrl: (p.image_url as string | null) ?? undefined,
    })
  }
  return out
}

// --- ② 本工段人员 + drill-down, and ③ 流经工单 — one query, grouped in JS ---

export type StationComponent = {
  ts: string
  partName: string
  partNo?: string
  qty: number
  valueCny: number
  unpriced: boolean
  imageUrl?: string
  jobId: string
  jobNo: string
  customer: string
}

/** One job's worth of a worker's finishes at this station (drill-down group). */
export type StationWorkerJob = {
  jobId: string
  jobNo: string
  customer: string
  finishes: number
  pieces: number
  valueCny: number
  components: StationComponent[]
}

export type StationWorker = {
  actorName: string
  finishes: number
  pieces: number
  valueCny: number
  unpriced: number
  lastActiveTs?: string
  jobs: StationWorkerJob[]
}

/** ③ A job that flowed through this station in the window. */
export type StationFlowJob = {
  jobId: string
  jobNo: string
  customer: string
  finishes: number
  pieces: number
  valueCny: number
  /** Distinct workers who finished a part of this job here. */
  workers: number
}

export type StationFinishes = {
  workers: StationWorker[]
  jobs: StationFlowJob[]
  totals: { finishes: number; pieces: number; valueCny: number; unpriced: number }
  /** True if the raw event cap was hit (some finishes omitted from drill-downs). */
  truncated: boolean
}

// Every finish event at `stage` within the window, grouped into the per-worker
// (→ per-job → per-component) tree the cockpit renders, plus the per-job flow
// list and headline totals. Reads worker_stage_events (历史上被级联补出来的
// 完成已排除, 见 0071; 级联本身已取消); capped so a huge month can't ship an
// unbounded payload to the client.
export async function getStationFinishes(
  stage: Stage,
  window: { from: string; to: string },
): Promise<StationFinishes> {
  const CAP = 3000
  const r = await supabase
    .from('worker_stage_events')
    .select(
      'ts, actor_name, part_name, part_qty, value_cny, is_unpriced, job_id, job_no, customer, part_no, image_url',
    )
    .eq('kind', 'finished')
    .eq('stage', stage)
    .gte('ts', window.from)
    .lt('ts', window.to)
    .order('ts', { ascending: false })
    .limit(CAP + 1)
  if (r.error) {
    if (isSchemaLagError(r.error)) {
      return { workers: [], jobs: [], totals: { finishes: 0, pieces: 0, valueCny: 0, unpriced: 0 }, truncated: false }
    }
    throw r.error
  }
  const all = (r.data ?? []) as AnyRow[]
  const truncated = all.length > CAP
  const events = truncated ? all.slice(0, CAP) : all
  // 编程站: 件数超过 3 的按 3 件折; 出货站: 质量的人点的不算钱 (lib/part-
  // family), 跟报工统计说同一个数。
  if (stage === '编程' || stage === '出货') {
    for (const e of events) e.stage = stage
    await applyFamilyValues(events)
  }

  // Worker → job → components, plus the flat per-job flow rollup.
  const workerMap = new Map<string, StationWorker>()
  const jobMap = new Map<string, StationFlowJob & { _actors: Set<string> }>()
  let tf = 0
  let tp = 0
  let tv = 0
  let tu = 0

  for (const e of events) {
    const actor = ((e.actor_name as string | null) ?? '—') || '—'
    const jobId = e.job_id as string
    const jobNo = (e.job_no as string | null) ?? ''
    const customer = (e.customer as string | null) ?? ''
    const qty = Number(e.part_qty ?? 0)
    const value = Number(e.value_cny ?? 0)
    const unpriced = Boolean(e.is_unpriced)
    const ts = e.ts as string

    tf += 1
    tp += qty
    tv += value
    if (unpriced) tu += 1

    // worker
    let w = workerMap.get(actor)
    if (!w) {
      w = { actorName: actor, finishes: 0, pieces: 0, valueCny: 0, unpriced: 0, lastActiveTs: ts, jobs: [] }
      workerMap.set(actor, w)
    }
    w.finishes += 1
    w.pieces += qty
    w.valueCny += value
    if (unpriced) w.unpriced += 1
    if (!w.lastActiveTs || ts > w.lastActiveTs) w.lastActiveTs = ts
    let wj = w.jobs.find((x) => x.jobId === jobId)
    if (!wj) {
      wj = { jobId, jobNo, customer, finishes: 0, pieces: 0, valueCny: 0, components: [] }
      w.jobs.push(wj)
    }
    wj.finishes += 1
    wj.pieces += qty
    wj.valueCny += value
    wj.components.push({
      ts,
      partName: (e.part_name as string | null) ?? '部件',
      partNo: (e.part_no as string | null) ?? undefined,
      qty,
      valueCny: value,
      unpriced,
      imageUrl: (e.image_url as string | null) ?? undefined,
      jobId,
      jobNo,
      customer,
    })

    // job flow
    let jf = jobMap.get(jobId)
    if (!jf) {
      jf = { jobId, jobNo, customer, finishes: 0, pieces: 0, valueCny: 0, workers: 0, _actors: new Set() }
      jobMap.set(jobId, jf)
    }
    jf.finishes += 1
    jf.pieces += qty
    jf.valueCny += value
    jf._actors.add(actor)
  }

  const workers = [...workerMap.values()].sort((a, b) => b.finishes - a.finishes || b.valueCny - a.valueCny)
  for (const w of workers) w.jobs.sort((a, b) => b.finishes - a.finishes)
  const jobs: StationFlowJob[] = [...jobMap.values()]
    .map(({ _actors, ...j }) => ({ ...j, workers: _actors.size }))
    .sort((a, b) => b.finishes - a.finishes)

  return { workers, jobs, totals: { finishes: tf, pieces: tp, valueCny: tv, unpriced: tu }, truncated }
}

// --- 报表 export detail — 工单-first, components underneath ------------------
//
// The useful 报表: for the stage + window, every finished component grouped by
// its 工单 (YNMX order foremost), so the export reads order → 零件 rows with
// 数量 / 工段 / 经手人 / 完成时间. Paginated (PostgREST caps a single response at
// ~1000 rows) so a full month is complete, not silently truncated at 1000.

export type OrderComponent = {
  ts: string
  stage: Stage
  actorName: string
  partName: string
  partNo?: string
  qty: number
  valueCny: number
  unpriced: boolean
  /** 摊分 (0087) — no 单价 on this part, so its value is the order total split
   *  across the job's parts. An estimate, and the 导出 says so per row. */
  allocated: boolean
  /** 在制 — 报了几件, 这道工序还没做完 (报了就算钱)。 */
  pending?: boolean
}
export type OrderDetail = {
  jobId: string
  jobNo: string
  customer: string
  /** 订单金额 — the order's contract value (jobs.amount_cny), NOT throughput. */
  amountCny: number
  finishes: number
  pieces: number
  valueCny: number
  components: OrderComponent[]
}

export async function getStationDetailByOrder(
  stage: Stage | undefined,
  window: { from: string; to: string },
  // Optional 经手人 filter — 报工's person search exports one worker's activity
  // for the window (day/week/month) instead of the whole factory's.
  actorName?: string,
): Promise<{ orders: OrderDetail[]; truncated: boolean }> {
  const PAGE = 1000
  const CAP = 20000 // safety ceiling on the export payload
  const rows: AnyRow[] = []
  for (let offset = 0; offset < CAP; offset += PAGE) {
    let q = supabase
      .from('worker_stage_events')
      .select(
        'ts, actor_name, stage, part_id, part_name, part_no, part_qty, value_cny, is_unpriced, is_allocated, job_id, job_no, customer',
      )
      .eq('kind', 'finished')
      .gte('ts', window.from)
      .lt('ts', window.to)
      .order('job_no', { ascending: true })
      .order('ts', { ascending: true })
      .range(offset, offset + PAGE - 1)
    if (stage) q = q.eq('stage', stage)
    if (actorName) q = q.eq('actor_name', actorName)
    const r = await q
    if (r.error) {
      if (isSchemaLagError(r.error)) break
      throw r.error
    }
    const batch = (r.data ?? []) as AnyRow[]
    rows.push(...batch)
    if (batch.length < PAGE) break
  }
  const truncated = rows.length >= CAP

  // 分工 — 报表要跟统计说同一句话: 两个人做的那道工序拆成两行, 各自的件数和
  // 按件数分下来的金额。没有分工记录时这一段等于不存在。
  const splits = await getWorkSplits()
  const sharesOf = (e: AnyRow) => {
    const partId = (e.part_id as string | null) ?? undefined
    if (!partId) return undefined
    const shares = splits[workSplitKey(partId, e.stage as Stage)]
    return shares && shares.length > 0 ? shares : undefined
  }
  if (Object.keys(splits).length > 0 && actorName) {
    // 一个人的报表: 记在别人名下、但分给了他的那几条也要进来。
    const otherPartIds = [
      ...new Set(
        Object.entries(splits)
          .filter(([, shares]) => shares.some((x) => x.name === actorName))
          .map(([k]) => k.split('::')[0]),
      ),
    ]
    if (otherPartIds.length > 0) {
      const extra = await fetchInChunks(otherPartIds, async (chunk) => {
        let q2 = supabase
          .from('worker_stage_events')
          .select(
            'ts, actor_name, stage, part_id, part_name, part_no, part_qty, value_cny, is_unpriced, is_allocated, job_id, job_no, customer',
          )
          .eq('kind', 'finished')
          .neq('actor_name', actorName)
          .gte('ts', window.from)
          .lt('ts', window.to)
          .in('part_id', chunk)
        if (stage) q2 = q2.eq('stage', stage)
        const rr = await q2
        if (rr.error) {
          if (isSchemaLagError(rr.error)) return []
          throw rr.error
        }
        return (rr.data ?? []) as AnyRow[]
      })
      rows.push(...extra)
    }
  }

  // 拆件 · 加刀 —— 按原零件的经手金额重新分 (lib/part-family)。
  await applyFamilyValues(rows)

  // 一条原始事件 → 一到多条报表行 (谁 · 几件 · 多少钱)。
  type Line = { e: AnyRow; actor: string; qty: number; valueCny: number; ts?: string; stage?: Stage; pending?: boolean }
  const lines: Line[] = []
  for (const e of rows) {
    const own = ((e.actor_name as string | null) ?? '—') || '—'
    const shares = sharesOf(e)
    if (!shares) {
      if (actorName && own !== actorName) continue
      lines.push({
        e,
        actor: own,
        qty: Number(e.part_qty ?? 0),
        valueCny: Number(e.value_cny ?? 0),
      })
      continue
    }
    for (const l of splitLines(own, Number(e.part_qty ?? 0), Number(e.value_cny ?? 0), shares, window)) {
      if (actorName && l.name !== actorName) continue
      lines.push({
        e,
        actor: l.name,
        qty: Math.round(l.qty * 100) / 100,
        valueCny: Math.round(l.valueCny * 100) / 100,
      })
    }
  }
  // 报了、工序还没做完的那几件 —— 报了就算, 报表跟统计对得上。
  for (const p of await getPendingShares(window, stage, actorName)) {
    if (!p.row) continue
    lines.push({
      e: p.row,
      actor: p.name,
      qty: p.qty,
      valueCny: Math.round(p.valueCny * 100) / 100,
      ts: p.at,
      stage: p.stage,
      pending: true,
    })
  }

  const map = new Map<string, OrderDetail>()
  for (const line of lines) {
    const e = line.e
    const jobId = e.job_id as string
    let o = map.get(jobId)
    if (!o) {
      o = {
        jobId,
        jobNo: (e.job_no as string | null) ?? '',
        customer: (e.customer as string | null) ?? '',
        amountCny: 0,
        finishes: 0,
        pieces: 0,
        valueCny: 0,
        components: [],
      }
      map.set(jobId, o)
    }
    const qty = line.qty
    const val = line.valueCny
    if (!line.pending) o.finishes += 1
    o.pieces += qty
    o.valueCny += val
    o.components.push({
      ts: line.ts ?? (e.ts as string),
      stage: line.stage ?? (e.stage as Stage),
      pending: line.pending,
      actorName: line.actor,
      partName: (e.part_name as string | null) ?? '部件',
      partNo: (e.part_no as string | null) ?? undefined,
      qty,
      valueCny: val,
      unpriced: Boolean(e.is_unpriced),
      allocated: Boolean(e.is_allocated),
    })
  }
  // Attach each order's 订单金额 (jobs.amount_cny) — one chunked lookup.
  const jobIds = [...map.keys()]
  const amountRows = await fetchInChunks(jobIds, async (chunk) => {
    const r = await supabase.from('jobs').select('id, amount_cny').in('id', chunk)
    if (r.error) {
      if (isSchemaLagError(r.error)) return []
      throw r.error
    }
    return (r.data ?? []) as AnyRow[]
  })
  const amtById = new Map(amountRows.map((a) => [a.id as string, Number(a.amount_cny ?? 0)]))
  for (const o of map.values()) o.amountCny = amtById.get(o.jobId) ?? 0

  const orders = [...map.values()].sort((a, b) =>
    a.jobNo < b.jobNo ? -1 : a.jobNo > b.jobNo ? 1 : 0,
  )
  return { orders, truncated }
}
