import {
  blockClosedAt,
  blockAmountCny,
  procurementTotalCny,
} from '@/lib/data'
import {
  getExpenses,
  getFinanceRows,
  getOutsourceBlockRows,
  getProcurements,
} from '@/lib/db'
import { categoryTotalsForMonth } from '@/lib/expenses'
import { closedInMonth, FINANCE_MONTHS } from '@/lib/finance'
import { MonthlyCashflowView } from './_monthly_view'

// 月度 — the cashflow answer the boss actually wants from 财务:
// 这个月收了多少钱，花了多少钱，剩多少。
//
// 收入 = 回款 (cash that actually arrived — NOT 开票, NOT order amounts).
// 支出 = 手工台账 (the 7 categories) + two read-time joins rendered as 自动:
//   外协 — closed outsource blocks, keyed by 回件结算日 (same read as /month)
//   采购 — purchases keyed by 下单日
// The joins are accrual dates, not bank dates — labeled honestly on screen.
// Nothing here is stored twice; edit the source and this page follows.

export async function MonthlyCashflow({ todayStr }: { todayStr: string }) {
  const months = await loadMonthlyCashflow(todayStr.slice(0, 4))
  return <MonthlyCashflowView todayStr={todayStr} months={months} />
}

export type MonthlyCashflowData = Awaited<ReturnType<typeof loadMonthlyCashflow>>

async function loadMonthlyCashflow(year: string) {
  const [financeRows, expenses, blockRows, procurements] = await Promise.all([
    getFinanceRows(),
    getExpenses(),
    getOutsourceBlockRows(),
    getProcurements(),
  ])

  const datedBlocks = blockRows.map(({ block }) => ({ block, closedAt: blockClosedAt(block) }))

  return FINANCE_MONTHS.map((month) => {
    const ym = `${year}-${month}`
    // 收入 — 回款 landing in the picked month.
    let collectedCny = 0
    let collectedCount = 0
    for (const r of financeRows) {
      if (r.paymentDate?.startsWith(ym)) {
        collectedCny += r.paymentAmountCny ?? 0
        collectedCount += 1
      }
    }

    // 手工支出 by category.
    const byCategory = categoryTotalsForMonth(expenses, ym)

    // 外协 — blocks fully returned in the picked month (accrual on closure).
    let outsourceCny = 0
    let outsourceCount = 0
    for (const { block, closedAt } of datedBlocks) {
      if (!closedAt || !closedInMonth(closedAt, month)) continue
      // 单头总价优先, 没填就按件小计 —— 和台账、对账单一个口径。
      outsourceCny += blockAmountCny(block) ?? 0
      outsourceCount += 1
    }

    // 采购 — purchases ordered in the picked month. Rows that haven't been
    // ordered yet (待审批 / 待采购) and 驳回 rows aren't spend.
    let procurementCny = 0
    let procurementCount = 0
    for (const p of procurements) {
      if (
        p.status === 'requested' ||
        p.status === 'approved' ||
        p.status === 'rejected'
      )
        continue
      if (!p.orderDate.startsWith(ym)) continue
      const t = procurementTotalCny(p)
      if (typeof t === 'number') procurementCny += t
      procurementCount += 1
    }

    return {
      collectedCny,
      collectedCount,
      byCategory,
      outsourceCny,
      outsourceCount,
      procurementCny,
      procurementCount,
    }
  })
}
