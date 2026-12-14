'use client'

import { useMemo, useState } from 'react'
import Link from 'next/link'
import type { ReactNode } from 'react'
import { formatCny, type OrderLedgerRow, type ProcurementStatus } from '@/lib/data'
import { shiftDate, windowDateBounds, type Granularity } from '@/lib/today'
import { SearchInput } from '@/app/_search'
import { DatePop } from '@/app/_datepop'
import { OrderImportButton } from './_orders_import'
import { mutate } from '@/lib/mutate'
import { showToast } from '@/app/_toast'

// 金额和零件合计对不上 (于海伟 2026-12-08) —— 零件定了价, 订单金额却没跟着合
// 起来 (手填过占位的 0.1、没填、或者零件后来改了价)。差一分以内算对得上。
// 采购 / 外协超标 (于海伟 2026-12-14) —— 这张单的采购或外协金额超过订单额的
// 30%。订单额没定的算不出来, 不标。
const COST_LIMIT = 0.3
function costOver(r: OrderLedgerRow, cost: number): boolean {
  return !!r.amountCny && r.amountCny > 0 && cost > r.amountCny * COST_LIMIT
}
const buyOver = (r: OrderLedgerRow) => costOver(r, r.procurementCny)
const wxOver = (r: OrderLedgerRow) => costOver(r, r.outsourceCny)

function amountMismatch(r: OrderLedgerRow): boolean {
  if (!(r.partsTotalCny && r.partsTotalCny > 0)) return false
  if (r.amountCny == null) return true
  return Math.abs(Math.round(r.amountCny * 100) / 100 - r.partsTotalCny) >= 0.01
}

// 订单 — the money read of the order book, one row per 工单:
//
//   订单额 (hand-typed, 未定 until commerce sets it)
//   − 外协   every block the order paid for — which 厂商, how much
//   − 采购   every 关联工号 buy — what was bought, from whom, how much
//   = 毛利
//
// 后面跟着这张单的钱收到哪一步: 对账 (应收单认过没有) → 开票 → 收款 (记账
// 那本上的数)。
// One payload from getOrderLedgerRows(); everything here — the period, the
// search, the export — is client-side, like the 分期账 next tab over. The
// period is ONE from→to range: 日/周/月 are presets that fill it, the two
// dates are directly editable (→ 自定义), 全部 drops it. Default = this month.
//
// 导出 writes THREE sheets: 订单 (one row per order with its money summary),
// 外协明细 and 采购明细 (the receipts behind the numbers) — so the file
// answers "这单花在哪了" without opening the app.

const PAGE_SIZE = 50

type Gran = Granularity | 'all' | 'custom'

const BUY_STATUS_LABEL: Record<ProcurementStatus, string> = {
  requested: '待审批',
  approved: '待采购',
  ordered: '待到货',
  arrived: '待领料',
  done: '已领料',
  rejected: '已驳回', // never reaches the ledger (filtered server-side)
}

export function OrderLedger({
  rows,
  todayStr,
  canImport = false,
}: {
  rows: OrderLedgerRow[]
  todayStr: string
  /** 导入 —— 记开票收款的那一档 (商务)。 */
  canImport?: boolean
}) {
  const [gran, setGran] = useState<Gran>('month')
  const [anchor, setAnchor] = useState(todayStr)
  const [custom, setCustom] = useState<{ from: string; to: string }>(() =>
    windowDateBounds(todayStr, 'month'),
  )
  const [q, setQ] = useState('')
  const [onlyMismatch, setOnlyMismatch] = useState(false)
  const [onlyBuyOver, setOnlyBuyOver] = useState(false)
  const [onlyWxOver, setOnlyWxOver] = useState(false)
  const [page, setPage] = useState(1)
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set())

  const bounds =
    gran === 'all'
      ? null
      : gran === 'custom'
        ? custom
        : windowDateBounds(anchor, gran)

  // Search haystack per row — 工号/客户/产品 plus every vendor, 品名 and
  // supplier inside, so "旺发" finds the orders that used that vendor.
  const hays = useMemo(() => {
    const m = new Map<string, string>()
    for (const r of rows) {
      m.set(
        r.jobId,
        [
          r.jobNo,
          r.customer,
          r.product,
          ...r.outsource.map((o) => `${o.vendorName} ${o.activity ?? ''} ${o.docNo ?? ''}`),
          ...r.buys.map((b) => `${b.item} ${b.supplier ?? ''}`),
          ...r.receivableNos,
          ...r.money.map((m) => `${m.invoiceNo ?? ''} ${m.poNo ?? ''}`),
        ]
          .join(' ')
          .toLowerCase(),
      )
    }
    return m
  }, [rows])

  // Cheap enough to run per render (string compares over ~a few thousand
  // rows) — no memo, so the deps can't go stale.
  const query = q.trim().toLowerCase()
  const inScope = rows.filter((r) => {
    if (bounds && (r.createdDate < bounds.from || r.createdDate > bounds.to))
      return false
    if (query && !(hays.get(r.jobId) ?? '').includes(query)) return false
    return true
  })
  const mismatchCount = inScope.filter(amountMismatch).length
  const buyOverCount = inScope.filter(buyOver).length
  const wxOverCount = inScope.filter(wxOver).length
  const filtered = inScope.filter(
    (r) =>
      (!onlyMismatch || amountMismatch(r)) &&
      (!onlyBuyOver || buyOver(r)) &&
      (!onlyWxOver || wxOver(r)),
  )

  // Rollup over the FILTERED set — the stats always describe what the sheet
  // below shows (and what 导出 will write). 毛利 only sums 已定价 orders, but
  // their 成本 still includes every 外协/采购 receipt.
  const totals = { amount: 0, unpriced: 0, outsource: 0, procurement: 0, margin: 0, priced: 0 }
  // 钱走到哪一步了 —— 已对账 / 已开票 / 已收款各几单 (于海伟 2026-11-04)。
  const steps = { settled: 0, invoiced: 0, paid: 0 }
  for (const r of filtered) {
    if (r.settle) steps.settled += 1
    if (r.invoicedCny > 0 || r.money.some((m) => m.kind === 'invoice')) steps.invoiced += 1
    if (r.paidCny > 0 || r.money.some((m) => m.kind === 'payment')) steps.paid += 1
    totals.outsource += r.outsourceCny
    totals.procurement += r.procurementCny
    if (r.amountCny == null) {
      totals.unpriced += 1
    } else {
      totals.amount += r.amountCny
      totals.margin += r.amountCny - r.outsourceCny - r.procurementCny
      totals.priced += 1
    }
  }

  const safePage = Math.min(page, Math.max(1, Math.ceil(filtered.length / PAGE_SIZE)))
  const display = filtered.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE)

  const setPeriod = (g: Gran) => {
    setGran(g)
    setPage(1)
  }
  const step = (dir: number) => {
    setPage(1)
    if (gran === 'custom') {
      // Slide the custom window by its own span (inclusive days).
      const span =
        Math.round(
          (Date.parse(custom.to) - Date.parse(custom.from)) / 86400000,
        ) + 1
      setCustom({
        from: shiftDate(custom.from, 'day', dir * span),
        to: shiftDate(custom.to, 'day', dir * span),
      })
      return
    }
    if (gran !== 'all') setAnchor((a) => shiftDate(a, gran, dir))
  }
  const setCustomEdge = (edge: 'from' | 'to', value: string) => {
    if (!value) return
    const base = bounds ?? { from: value, to: value }
    let next = { ...base, [edge]: value }
    // Inverted pick (从 after 到 or vice versa) → collapse to that single day.
    if (next.from > next.to) next = { from: value, to: value }
    setCustom(next)
    setGran('custom')
    setPage(1)
  }
  const containsToday =
    !bounds || (todayStr >= bounds.from && todayStr <= bounds.to)

  return (
    <div>
      {/* The four numbers the boss actually asks for, scoped to the period. */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-x-8 gap-y-10 mb-14">
        <Stat
          label="订单"
          value={String(filtered.length)}
          sub={totals.unpriced > 0 ? `其中 ${totals.unpriced} 单价格未定` : '全部已定价'}
          sub2={`已对账 ${steps.settled} · 已开票 ${steps.invoiced} · 已收款 ${steps.paid}`}
        />
        <Stat label="订单额" value={formatCny(totals.amount)} sub="已定价订单合计" />
        <Stat
          label="成本"
          value={formatCny(totals.outsource + totals.procurement)}
          sub={`外协 ${formatCny(totals.outsource)} · 采购 ${formatCny(totals.procurement)}`}
        />
        <Stat
          label="毛利"
          value={formatCny(totals.margin)}
          sub={`按已定价 ${totals.priced} 单 · 订单额 − 外协 − 采购`}
          tone={totals.margin < 0 ? 'overdue' : undefined}
        />
      </div>

      {/* Period + search + export — one control row. */}
      <div className="flex flex-wrap items-center gap-x-6 gap-y-4 mb-6">
        <div className="inline-flex rounded-[2px] border border-[var(--color-border)] overflow-hidden">
          {(
            [
              ['day', '日'],
              ['week', '周'],
              ['month', '月'],
              ['all', '全部'],
            ] as [Gran, string][]
          ).map(([g, label]) => (
            <button
              key={g}
              type="button"
              onClick={() => setPeriod(g)}
              className={`px-2.5 py-1 text-[12px] transition-colors ${
                gran === g
                  ? 'bg-[var(--color-active-bg)] font-medium text-[var(--color-ink)]'
                  : 'text-[var(--color-ink-3)] hover:text-[var(--color-ink)]'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        {bounds && (
          <div className="flex items-center gap-0.5">
            <Step dir={-1} onClick={() => step(-1)} />
            <span className="inline-flex items-center gap-1 text-[13px] tabular-nums">
              <DatePop
                value={bounds.from}
                onChange={(v) => setCustomEdge('from', v)}
                formatLabel={dateLabel(todayStr)}
                hideIcon
              />
              <span className="text-[var(--color-ink-4)]">–</span>
              <DatePop
                value={bounds.to}
                onChange={(v) => setCustomEdge('to', v)}
                formatLabel={dateLabel(todayStr)}
                hideIcon
              />
            </span>
            <Step dir={1} onClick={() => step(1)} />
            {!containsToday && (
              <button
                type="button"
                onClick={() => {
                  setGran(gran === 'custom' || gran === 'all' ? 'month' : gran)
                  setAnchor(todayStr)
                  setPage(1)
                }}
                className="ml-1 px-2 py-1 rounded-[2px] text-[12px] text-[var(--color-ink-3)] hover:text-[var(--color-ink)] hover:bg-[var(--color-surface)] transition-colors"
              >
                本月
              </button>
            )}
          </div>
        )}

        <div className="ml-auto flex items-center gap-6">
          {/* 外协超过订单额 30% 的单 —— 有才露出来, 点一下只看它们。 */}
          {(wxOverCount > 0 || onlyWxOver) && (
            <button
              type="button"
              onClick={() => {
                setOnlyWxOver((v) => !v)
                setPage(1)
              }}
              title="外协金额超过订单额 30% 的单"
              className={`rounded-[2px] border px-2.5 py-1 text-[12.5px] ${
                onlyWxOver
                  ? 'border-[var(--color-ink)] bg-[var(--color-ink)] text-[var(--color-surface)]'
                  : 'border-[var(--color-border-strong)] text-[var(--color-overdue)] hover:border-[var(--color-ink)]'
              }`}
            >
              外协超30% {wxOverCount}
            </button>
          )}
          {/* 采购超过订单额 30% 的单 —— 有才露出来, 点一下只看它们。 */}
          {(buyOverCount > 0 || onlyBuyOver) && (
            <button
              type="button"
              onClick={() => {
                setOnlyBuyOver((v) => !v)
                setPage(1)
              }}
              title="采购金额超过订单额 30% 的单"
              className={`rounded-[2px] border px-2.5 py-1 text-[12.5px] ${
                onlyBuyOver
                  ? 'border-[var(--color-ink)] bg-[var(--color-ink)] text-[var(--color-surface)]'
                  : 'border-[var(--color-border-strong)] text-[var(--color-overdue)] hover:border-[var(--color-ink)]'
              }`}
            >
              采购超30% {buyOverCount}
            </button>
          )}
          {/* 金额和零件合计对不上的单 —— 有才露出来, 点一下只看它们。 */}
          {(mismatchCount > 0 || onlyMismatch) && (
            <button
              type="button"
              onClick={() => {
                setOnlyMismatch((v) => !v)
                setPage(1)
              }}
              title="订单金额和零件单价加起来的数对不上的单"
              className={`rounded-[2px] border px-2.5 py-1 text-[12.5px] ${
                onlyMismatch
                  ? 'border-[var(--color-ink)] bg-[var(--color-ink)] text-[var(--color-surface)]'
                  : 'border-[var(--color-border-strong)] text-[var(--color-warning)] hover:border-[var(--color-ink)]'
              }`}
            >
              金额≠零件合计 {mismatchCount}
            </button>
          )}
          <SearchInput
            q={q}
            setQ={(v) => {
              setQ(v)
              setPage(1)
            }}
            placeholder="搜索 · 工号 / 客户 / 产品 / 厂商"
          />
          {canImport && <OrderImportButton rows={rows} todayStr={todayStr} />}
          <ExportButton rows={filtered} bounds={bounds} todayStr={todayStr} />
        </div>
      </div>

      {/* The sheet. 订单额 is the row's one big number; 成本 carries its own
          外协/采购 split in the panel, one click down. */}
      <div className="overflow-x-auto rounded-[2px] border border-[var(--color-border)] bg-[var(--color-surface)]">
        <table className="w-full border-collapse">
          <thead>
            <tr className="border-b border-[var(--color-border)]">
              <Th>下单</Th>
              <Th>工号</Th>
              <Th>客户</Th>
              <Th>产品</Th>
              <Th className="text-right">订单额</Th>
              <Th className="text-right">外协</Th>
              <Th className="text-right">采购</Th>
              <Th className="text-right">毛利</Th>
              <Th>对账</Th>
              <Th className="text-right">开票</Th>
              <Th className="text-right pr-4">收款</Th>
            </tr>
          </thead>
          <tbody>
            {display.map((r) => (
              <OrderRow
                key={r.jobId}
                row={r}
                open={expanded.has(r.jobId)}
                onToggle={() =>
                  setExpanded((prev) => {
                    const next = new Set(prev)
                    if (next.has(r.jobId)) next.delete(r.jobId)
                    else next.add(r.jobId)
                    return next
                  })
                }
              />
            ))}
            {display.length === 0 && (
              <tr>
                <td
                  colSpan={11}
                  className="py-20 text-center text-[13px] text-[var(--color-ink-3)]"
                >
                  {onlyWxOver || onlyBuyOver
                    ? `这个时间段没有${onlyWxOver && onlyBuyOver ? '外协和采购都' : onlyWxOver ? '外协' : '采购'}超过订单额 30% 的单`
                    : onlyMismatch
                    ? '这个时间段的单金额都和零件合计对得上'
                    : query
                      ? '没有匹配的订单'
                      : '这个时间段没有订单'}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      {filtered.length > 0 && (
        <div className="mt-5 flex items-center justify-between">
          <p className="label tabular-nums">
            {(safePage - 1) * PAGE_SIZE + 1}–
            {Math.min(safePage * PAGE_SIZE, filtered.length)} / 共 {filtered.length} 单
          </p>
          {filtered.length > PAGE_SIZE && (
            <div className="flex items-center gap-1">
              <PageBtn
                label="上一页"
                disabled={safePage <= 1}
                onClick={() => setPage(safePage - 1)}
              />
              <PageBtn
                label="下一页"
                disabled={safePage * PAGE_SIZE >= filtered.length}
                onClick={() => setPage(safePage + 1)}
              />
            </div>
          )}
        </div>
      )}
    </div>
  )
}

// One order. The row is a summary at rest; the click opens the receipts —
// never a mutation on the scan path (this whole tab is read-only).
function OrderRow({
  row,
  open,
  onToggle,
}: {
  row: OrderLedgerRow
  open: boolean
  onToggle: () => void
}) {
  const margin =
    row.amountCny == null
      ? undefined
      : row.amountCny - row.outsourceCny - row.procurementCny
  // 毛利亏了整行标红, 毛利率不到 30% 整行标橙 —— 扫一眼就知道哪几单要看
  // (于海伟 2026-10-22)。订单额没定或者是 0 的算不出毛利率, 不标。
  const rate = margin != null && row.amountCny ? margin / row.amountCny : undefined
  const tone =
    margin != null && margin < 0 ? 'loss' : rate != null && rate < 0.3 ? 'thin' : undefined
  return (
    <>
      <tr
        onClick={onToggle}
        className={`border-b border-[var(--color-border)] cursor-pointer transition-colors ${
          tone === 'loss'
            ? 'bg-[color-mix(in_srgb,var(--color-overdue)_14%,transparent)] hover:bg-[color-mix(in_srgb,var(--color-overdue)_20%,transparent)]'
            : tone === 'thin'
              ? 'bg-[color-mix(in_srgb,#e07a1f_16%,transparent)] hover:bg-[color-mix(in_srgb,#e07a1f_22%,transparent)]'
              : `hover:bg-[var(--color-active-bg)] ${open ? 'bg-[var(--color-active-bg)]' : ''}`
        }`}
      >
        <Td className="whitespace-nowrap text-[12px] text-[var(--color-ink-3)] tabular-nums">
          {mmdd(row.createdDate)}
        </Td>
        {/* 工号 · 客户 · 产品 各收在一个宽度里, 长的打省略号 (移上去看全) ——
            不然一个长工号就把右边的对账 / 开票 / 收款挤出页面。 */}
        <Td>
          <div
            title={row.jobNo}
            className="mono max-w-[140px] truncate text-[13px] text-[var(--color-ink)]"
          >
            {row.jobNo || '—'}
          </div>
        </Td>
        <Td>
          <div
            title={row.customer}
            className="max-w-[130px] truncate text-[13px] text-[var(--color-ink-2)]"
          >
            {row.customer}
          </div>
        </Td>
        <Td>
          <div
            title={row.product}
            className="max-w-[120px] truncate text-[13px] text-[var(--color-ink-2)]"
          >
            {row.product}
          </div>
        </Td>
        <Td className="text-right whitespace-nowrap">
          {row.amountCny == null ? (
            <span className="text-[12px] text-[var(--color-ink-4)]">未定</span>
          ) : (
            <span className="text-[14px] font-semibold tabular-nums text-[var(--color-ink)]">
              {formatCny(row.amountCny)}
            </span>
          )}
          {amountMismatch(row) && <MergeAmount row={row} />}
        </Td>
        <Td className="text-right whitespace-nowrap">
          <CostCell amount={row.outsourceCny} count={row.outsource.length} />
          {wxOver(row) && <OverShare cost={row.outsourceCny} amount={row.amountCny!} what="外协" />}
        </Td>
        <Td className="text-right whitespace-nowrap">
          <CostCell amount={row.procurementCny} count={row.buys.length} />
          {buyOver(row) && <OverShare cost={row.procurementCny} amount={row.amountCny!} what="采购" />}
        </Td>
        <Td className="text-right whitespace-nowrap">
          {margin == null ? (
            <span className="text-[12px] text-[var(--color-ink-4)]">—</span>
          ) : (
            <span
              title={rate != null ? `毛利率 ${Math.round(rate * 100)}%` : undefined}
              className={`text-[13px] font-medium tabular-nums ${
                tone === 'loss'
                  ? 'text-[var(--color-overdue)]'
                  : tone === 'thin'
                    ? 'text-[#b85c0a]'
                    : 'text-[var(--color-ink)]'
              }`}
            >
              {formatCny(margin)}
            </span>
          )}
        </Td>
        <Td className="whitespace-nowrap">
          <SettleText row={row} />
        </Td>
        <Td className="text-right whitespace-nowrap">
          <MoneyCell row={row} kind="invoice" amount={row.invoicedCny} />
        </Td>
        <Td className="text-right pr-4 whitespace-nowrap">
          <MoneyCell row={row} kind="payment" amount={row.paidCny} />
        </Td>
      </tr>
      {open && (
        <tr className="border-b border-[var(--color-border)]">
          <td colSpan={11} className="px-3 pb-5 pt-1">
            <ReceiptsPanel row={row} margin={margin} />
          </td>
        </tr>
      )}
    </>
  )
}

// 对账 —— 已回款 (认下这张单的应收单都收清了) / 已对账 / 还没对。
function SettleText({ row }: { row: OrderLedgerRow }) {
  if (row.settle === 'paid')
    return <span className="text-[12px] text-[var(--color-success)]">已回款</span>
  if (row.settle === 'reconciled')
    return <span className="text-[12px] text-[var(--color-info)]">已对账</span>
  return <span className="text-[12px] text-[var(--color-ink-4)]">—</span>
}

// 开票 / 收款 格 —— 免收的单两格都写免收, 没有记录就是一横; 记了但没填金
// 额的 (看板上一点「已回款」, 订单额还没定) 写已开票 / 已收款。
function MoneyCell({
  row,
  kind,
  amount,
}: {
  row: OrderLedgerRow
  kind: 'invoice' | 'payment'
  amount: number
}) {
  if (row.free)
    return <span className="text-[12px] text-[var(--color-ink-4)]">免收</span>
  if (amount === 0)
    return row.money.some((m) => m.kind === kind) ? (
      <span className="text-[12px] text-[var(--color-ink-2)]">
        {kind === 'invoice' ? '已开票' : '已收款'}
      </span>
    ) : (
      <span className="text-[12px] text-[var(--color-ink-4)]">—</span>
    )
  return (
    <span className="text-[13px] tabular-nums text-[var(--color-ink-2)]">
      {formatCny(amount)}
    </span>
  )
}

// 外协 / 采购超过订单额 30% —— 金额下面红字标出占了几成。
function OverShare({ cost, amount, what }: { cost: number; amount: number; what: string }) {
  return (
    <div
      title={`${what}金额超过订单额的 30%`}
      className="mt-0.5 text-[11.5px] font-medium tabular-nums text-[var(--color-overdue)]"
    >
      占订单 {Math.round((cost / amount) * 100)}%
    </div>
  )
}

// 外协/采购 cell: the number when there's spend, the count greyed when the
// lines exist but nothing is priced yet, a dash when there's nothing at all.
function CostCell({ amount, count }: { amount: number; count: number }) {
  if (count === 0)
    return <span className="text-[12px] text-[var(--color-ink-4)]">—</span>
  if (amount === 0)
    return (
      <span className="text-[12px] text-[var(--color-ink-4)]">{count} 笔未定价</span>
    )
  return (
    <span className="text-[13px] tabular-nums text-[var(--color-ink-2)]">
      {formatCny(amount)}
    </span>
  )
}

// Per-厂 rollup of an order's 外协 spend — several blocks to the same vendor
// collapse into one slice. Drives the panel's 分厂 subtotal line and the
// export's 外协(分厂) column, in first-dispatch order.
type VendorSlice = { name: string; amountCny: number; unpriced: number }

function vendorSlices(row: OrderLedgerRow): VendorSlice[] {
  const m = new Map<string, VendorSlice>()
  for (const o of row.outsource) {
    let s = m.get(o.vendorName)
    if (!s) {
      s = { name: o.vendorName, amountCny: 0, unpriced: 0 }
      m.set(o.vendorName, s)
    }
    if (o.amountCny == null) s.unpriced += 1
    else s.amountCny += o.amountCny
  }
  return [...m.values()]
}

// '科恒 ¥700' / '科恒 ¥700 (含1笔未定价)' / '科恒 未定价' — one slice as text.
function sliceText(s: VendorSlice): string {
  if (s.amountCny === 0 && s.unpriced > 0) return `${s.name} 未定价`
  return `${s.name} ${formatCny(s.amountCny)}${s.unpriced > 0 ? ` (含${s.unpriced}笔未定价)` : ''}`
}

// The receipts behind the row: every 外协 block and every 采购 buy, each with
// its own money line, plus the derived total. Read-only by design.
function ReceiptsPanel({
  row,
  margin,
}: {
  row: OrderLedgerRow
  margin: number | undefined
}) {
  const slices = vendorSlices(row)
  return (
    <div className="pl-1 md:pl-6">
      <div className="grid gap-x-14 gap-y-6 md:grid-cols-2 items-start">
        <section>
          <p className="label mb-2">外协 · {row.outsource.length} 笔</p>
          {row.outsource.length === 0 ? (
            <p className="text-[12px] text-[var(--color-ink-4)]">无外协</p>
          ) : (
            <ul className="space-y-1.5">
              {row.outsource.map((o) => (
                <li key={o.blockId} className="flex items-baseline gap-3 text-[13px]">
                  <span className="text-[var(--color-ink)]">{o.vendorName}</span>
                  {o.activity && (
                    <span className="text-[12px] text-[var(--color-ink-3)]">{o.activity}</span>
                  )}
                  <span className="text-[12px] text-[var(--color-ink-4)] tabular-nums">
                    {mmdd(o.sentDate)}
                    {o.docNo ? ` · ${o.docNo}` : ''}
                  </span>
                  <span className="ml-auto tabular-nums text-[var(--color-ink-2)]">
                    {o.amountCny == null ? (
                      <span className="text-[12px] text-[var(--color-ink-4)]">未定价</span>
                    ) : (
                      formatCny(o.amountCny)
                    )}
                  </span>
                </li>
              ))}
            </ul>
          )}
          {/* 分厂小计 — only earns its line when the order actually split
              across vendors; a single-厂 order's total IS its block list. */}
          {slices.length > 1 && (
            <p className="mt-2.5 pt-2 border-t border-[var(--color-border)] text-[12px] text-[var(--color-ink-3)] tabular-nums">
              {slices.map((s, i) => (
                <span key={s.name}>
                  {i > 0 && <span className="text-[var(--color-ink-4)]"> · </span>}
                  {s.name}{' '}
                  <span className="text-[var(--color-ink-2)] font-medium">
                    {s.amountCny === 0 && s.unpriced > 0 ? '未定价' : formatCny(s.amountCny)}
                  </span>
                </span>
              ))}
            </p>
          )}
        </section>
        <section>
          <p className="label mb-2">采购 · {row.buys.length} 笔</p>
          {row.buys.length === 0 ? (
            <p className="text-[12px] text-[var(--color-ink-4)]">无关联采购</p>
          ) : (
            <ul className="space-y-1.5">
              {row.buys.map((b) => (
                <li key={b.id} className="flex items-baseline gap-3 text-[13px]">
                  <span className="text-[var(--color-ink)] max-w-[220px] truncate">{b.item}</span>
                  {b.supplier && (
                    <span className="text-[12px] text-[var(--color-ink-3)] max-w-[140px] truncate">
                      {b.supplier}
                    </span>
                  )}
                  <span className="text-[12px] text-[var(--color-ink-4)] tabular-nums">
                    {b.qty != null && b.unitPriceCny != null
                      ? `${b.qty} × ${formatCny(b.unitPriceCny)}`
                      : BUY_STATUS_LABEL[b.status]}
                  </span>
                  <span className="ml-auto tabular-nums text-[var(--color-ink-2)]">
                    {b.totalCny == null ? (
                      <span className="text-[12px] text-[var(--color-ink-4)]">未定价</span>
                    ) : (
                      formatCny(b.totalCny)
                    )}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
      <MoneyTrail row={row} />
      <div className="mt-4 flex items-baseline gap-5 text-[12px] text-[var(--color-ink-3)]">
        <span className="tabular-nums">
          订单额 {row.amountCny == null ? '未定' : formatCny(row.amountCny)} − 外协{' '}
          {formatCny(row.outsourceCny)} − 采购 {formatCny(row.procurementCny)} ={' '}
          <span
            className={`font-medium ${
              margin != null && margin < 0
                ? 'text-[var(--color-overdue)]'
                : 'text-[var(--color-ink)]'
            }`}
          >
            毛利 {margin == null ? '未定' : formatCny(margin)}
          </span>
        </span>
        <Link
          href={`/jobs/${row.jobId}`}
          onClick={(e) => e.stopPropagation()}
          className="ml-auto text-[12px] text-[var(--color-ink-3)] hover:text-[var(--color-ink)] underline underline-offset-2 decoration-[var(--color-border-strong)] transition-colors"
        >
          打开工单 →
        </Link>
      </div>
    </div>
  )
}

// 对账 → 开票 → 收款 —— 这张单的钱一笔一笔走到哪了。开票、收款是记账那本
// 上记的 (红冲掉的不列), 对账是应收那边审批过的应收单。
function MoneyTrail({ row }: { row: OrderLedgerRow }) {
  const unpaid = row.invoicedCny - row.paidCny
  return (
    <section className="mt-6 pt-4 border-t border-[var(--color-border)]">
      <div className="flex flex-wrap items-baseline gap-x-5 gap-y-1 mb-2">
        <p className="label">对账 · 开票 · 收款</p>
        <span className="text-[12px] text-[var(--color-ink-3)]">
          {row.settle
            ? `${row.settle === 'paid' ? '已回款' : '已对账'} · ${row.receivableNos.join('、')}`
            : '还没对账'}
        </span>
        {row.free ? (
          <span className="ml-auto text-[12px] text-[var(--color-ink-3)]">免收</span>
        ) : (
          <span className="ml-auto text-[12px] text-[var(--color-ink-3)] tabular-nums">
            开票 {formatCny(row.invoicedCny)} · 收款 {formatCny(row.paidCny)}
            {unpaid > 0 && (
              <span className="text-[var(--color-ink)] font-medium">
                {' '}· 未收 {formatCny(unpaid)}
              </span>
            )}
          </span>
        )}
      </div>
      {row.money.length === 0 ? (
        <p className="text-[12px] text-[var(--color-ink-4)]">记账上还没有开票、收款</p>
      ) : (
        <ul className="space-y-1.5">
          {row.money.map((m) => (
            <li key={m.id} className="flex items-baseline gap-3 text-[13px]">
              <span className="w-[44px] shrink-0 text-[12px] text-[var(--color-ink-4)] tabular-nums">
                {mmdd(m.date)}
              </span>
              <span className="text-[var(--color-ink)]">
                {m.kind === 'invoice' ? '开票' : '收款'}
              </span>
              <span className="text-[12px] text-[var(--color-ink-3)] truncate">
                {[m.invoiceNo && `发票 ${m.invoiceNo}`, m.poNo && `订单号 ${m.poNo}`]
                  .filter(Boolean)
                  .join(' · ')}
              </span>
              <span className="ml-auto tabular-nums text-[var(--color-ink-2)]">
                {m.amountCny ? (
                  formatCny(m.amountCny)
                ) : (
                  <span className="text-[12px] text-[var(--color-ink-4)]">金额未填</span>
                )}
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}

// === 导出 — the current filtered view, receipts included ====================

function ExportButton({
  rows,
  bounds,
  todayStr,
}: {
  rows: OrderLedgerRow[]
  bounds: { from: string; to: string } | null
  todayStr: string
}) {
  const [busy, setBusy] = useState(false)
  const disabled = busy || rows.length === 0

  const onExport = async () => {
    if (disabled) return
    setBusy(true)
    try {
      const XLSX = await import('xlsx')
      const num = (n: number | null | undefined): number | string =>
        typeof n === 'number' && Number.isFinite(n) ? n : ''

      // Sheet 1 — one row per order. Raw numbers so 财务 can SUM the columns;
      // 订单额 stays blank (not 0) on a 未定 order so averages don't lie.
      const orderHead = [
        '下单日期',
        '工号',
        '客户',
        '产品',
        '订单额',
        '外协成本',
        '采购成本',
        '成本合计',
        '毛利',
        '外协分厂', // per-厂 money, e.g. 科恒 ¥700、旺发 ¥1,200
        '交期',
        '对账',
        '应收单号',
        '开票',
        '收款',
        // 系统外开票收款填在这三格, 改完导回来 (./_orders_import)。
        '开票日期',
        '发票号',
        '收款日期',
      ]
      const lastDate = (r: OrderLedgerRow, kind: 'invoice' | 'payment') =>
        r.money
          .filter((m) => m.kind === kind)
          .reduce((d, m) => (m.date > d ? m.date : d), '')
      const orderBody = rows.map((r) => [
        r.createdDate,
        r.jobNo,
        r.customer,
        r.product,
        num(r.amountCny),
        num(r.outsourceCny || undefined),
        num(r.procurementCny || undefined),
        num(r.outsourceCny + r.procurementCny || undefined),
        r.amountCny == null
          ? ''
          : r.amountCny - r.outsourceCny - r.procurementCny,
        vendorSlices(r).map(sliceText).join('、'),
        r.dueDate,
        r.settle === 'paid' ? '已回款' : r.settle === 'reconciled' ? '已对账' : '',
        r.receivableNos.join('、'),
        r.free ? '免收' : num(r.invoicedCny || undefined),
        r.free ? '免收' : num(r.paidCny || undefined),
        lastDate(r, 'invoice'),
        r.money.flatMap((m) => (m.invoiceNo ? [m.invoiceNo] : [])).join('、'),
        lastDate(r, 'payment'),
      ])

      // Sheet 2 — 外协 receipts, one row per block.
      const wxHead = ['工号', '客户', '产品', '厂商', '工序', '寄出日期', '外协单号', '金额']
      const wxBody = rows.flatMap((r) =>
        r.outsource.map((o) => [
          r.jobNo,
          r.customer,
          r.product,
          o.vendorName,
          o.activity ?? '',
          o.sentDate,
          o.docNo ?? '',
          num(o.amountCny),
        ]),
      )

      // Sheet 3 — 采购 receipts, one row per buy.
      const cgHead = ['工号', '客户', '产品', '品名', '供应商', '数量', '单价', '金额', '状态', '采购日期']
      const cgBody = rows.flatMap((r) =>
        r.buys.map((b) => [
          r.jobNo,
          r.customer,
          r.product,
          b.item,
          b.supplier ?? '',
          num(b.qty),
          num(b.unitPriceCny),
          num(b.totalCny),
          BUY_STATUS_LABEL[b.status],
          b.orderDate,
        ]),
      )

      const wb = XLSX.utils.book_new()
      const sheet = (head: string[], body: (string | number)[][], widths: number[]) => {
        const ws = XLSX.utils.aoa_to_sheet([head, ...body])
        ws['!cols'] = widths.map((wch) => ({ wch }))
        return ws
      }
      XLSX.utils.book_append_sheet(
        wb,
        sheet(orderHead, orderBody, [11, 16, 20, 22, 10, 10, 10, 10, 10, 32, 11, 8, 16, 10, 10, 11, 16, 11]),
        '订单',
      )
      XLSX.utils.book_append_sheet(
        wb,
        sheet(wxHead, wxBody, [16, 20, 22, 16, 10, 11, 18, 10]),
        '外协明细',
      )
      XLSX.utils.book_append_sheet(
        wb,
        sheet(cgHead, cgBody, [16, 20, 22, 24, 16, 7, 9, 10, 9, 11]),
        '采购明细',
      )

      const span = bounds ? `${bounds.from}_${bounds.to}` : `全部_${todayStr}`
      XLSX.writeFile(wb, `订单账_${span}.xlsx`)
    } finally {
      setBusy(false)
    }
  }

  return (
    <button
      type="button"
      onClick={onExport}
      disabled={disabled}
      title="导出当前筛选的订单 (含外协/采购明细)"
      className={`inline-flex items-center gap-1.5 text-[13px] transition-colors whitespace-nowrap ${
        disabled
          ? 'text-[var(--color-ink-4)] cursor-default'
          : 'text-[var(--color-ink-3)] hover:text-[var(--color-ink)]'
      }`}
    >
      {busy ? '导出中…' : '导出 Excel'}
      <span aria-hidden className="text-[14px] leading-none">↓</span>
    </button>
  )
}

// === Small pieces ===========================================================

function Stat({
  label,
  value,
  sub,
  sub2,
  tone,
}: {
  label: string
  value: string
  sub: string
  sub2?: string
  tone?: 'overdue'
}) {
  return (
    <div>
      <p
        className={`text-[32px] md:text-[36px] font-semibold tracking-tight tabular-nums leading-none ${
          tone === 'overdue' ? 'text-[var(--color-overdue)]' : 'text-[var(--color-ink)]'
        }`}
      >
        {value}
      </p>
      <p className="label mt-3">{label}</p>
      <p className="text-[12px] text-[var(--color-ink-3)] mt-1 tabular-nums">{sub}</p>
      {sub2 && <p className="text-[12px] text-[var(--color-ink-2)] mt-0.5 tabular-nums">{sub2}</p>}
    </div>
  )
}

function Th({ children, className = '' }: { children: ReactNode; className?: string }) {
  return (
    <th className={`label font-medium px-3 py-3 text-left whitespace-nowrap ${className}`}>
      {children}
    </th>
  )
}

function Td({ children, className = '' }: { children: ReactNode; className?: string }) {
  return <td className={`px-3 py-2.5 align-middle ${className}`}>{children}</td>
}

function Step({ dir, onClick }: { dir: number; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={dir < 0 ? '上一周期' : '下一周期'}
      className="inline-flex h-7 w-7 items-center justify-center rounded-[2px] text-[var(--color-ink-3)] hover:text-[var(--color-ink)] hover:bg-[var(--color-surface)] transition-colors"
    >
      <svg
        width="14"
        height="14"
        viewBox="0 0 14 14"
        fill="none"
        aria-hidden="true"
        className={dir > 0 ? 'rotate-180' : ''}
      >
        <path
          d="M8.5 3.5 L5 7 L8.5 10.5"
          stroke="currentColor"
          strokeWidth="1.4"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    </button>
  )
}

function PageBtn({
  label,
  disabled,
  onClick,
}: {
  label: string
  disabled: boolean
  onClick: () => void
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className={`px-2.5 py-1 rounded-[2px] border text-[12px] transition-colors ${
        disabled
          ? 'border-[var(--color-border)] text-[var(--color-ink-4)] cursor-default'
          : 'border-[var(--color-border)] text-[var(--color-ink-2)] hover:border-[var(--color-border-strong)] hover:text-[var(--color-ink)]'
      }`}
    >
      {label}
    </button>
  )
}

// '2026-08-05' → '8月5日' (year shown only when it differs from today's).
function dateLabel(todayStr: string): (iso: string) => string {
  const curYear = todayStr.slice(0, 4)
  return (iso: string) => {
    const [y, m, d] = iso.split('-')
    const base = `${parseInt(m, 10)}月${parseInt(d, 10)}日`
    return y === curYear ? base : `${y}年${base}`
  }
}

function mmdd(iso: string): string {
  if (!/^\d{4}-\d{2}-\d{2}/.test(iso)) return iso
  return iso.slice(5, 10)
}

// 订单额下面那一小行 —— 零件合计是多少, 点一下把订单金额改成它 (跟工单财务页
// 那个按钮同一件事)。改完页面自己刷新, 这一单就不在「对不上」里了。
function MergeAmount({ row }: { row: OrderLedgerRow }) {
  const [busy, setBusy] = useState(false)
  return (
    <div
      className="mt-0.5 flex items-center justify-end gap-1.5 text-[11.5px]"
      onClick={(e) => e.stopPropagation()}
    >
      <span className="tabular-nums text-[var(--color-warning)]">零件 {formatCny(row.partsTotalCny ?? 0)}</span>
      <button
        type="button"
        disabled={busy}
        onClick={() => {
          setBusy(true)
          mutate({ kind: 'updateJob', jobId: row.jobId, patch: { amountCny: row.partsTotalCny } })
            .then(() => showToast(`${row.jobNo} 金额改成 ${formatCny(row.partsTotalCny ?? 0)}`, 'success'))
            .catch((e) => showToast(e instanceof Error ? e.message : '改不了', 'warning'))
            .finally(() => setBusy(false))
        }}
        className="text-[var(--color-ink-2)] underline underline-offset-2 hover:text-[var(--color-ink)] disabled:opacity-50"
      >
        {busy ? '改…' : '用它'}
      </button>
    </div>
  )
}
