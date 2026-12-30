import {
  blockClosedAt,
  blockAmountCny,
} from '@/lib/data'
import { getFinanceRows, getOutsourceBlockRows, getVendors } from '@/lib/db'
import { shanghaiDay } from '@/lib/today'
import {
  FINANCE_MONTHS,
  cashByCustomer,
  cashTotals,
  closedInMonth,
  outsourceStatsByVendor,
  outsourceTotals,
  shipStatsByDay,
  shipStatsBySalesperson,
  shipTotals,
  shipmentsInPeriod,
  type OutsourceStatRow,
} from '@/lib/finance'
import { MonthlyStatsView } from './_stats_view'

// 统计 — 这个月钱进来多少 (出货), 外协出去多少, 各自摊到谁头上.
//
// 一个月份切一次, 两段一起动: 老板月底问的从来不是"出货多少"或"外协多少",
// 而是这两个数摆在一起的样子。
//
// 出货 —
//
// 一份数据回答三个问题, 而且没有一个字是重新录的: 出货单开出来的那一刻这页就
// 变了。金额取的是记账表上那一栏 (财务改过的数优先, 没改过就是零件单价 × 出
// 货数算出来的), 所以这页和记账表永远是同一个数, 不会各说各话。
//
// 商务按「越侬商务」算 — 那是导入时必填、这单归谁的那个名字。老单没这个字段,
// 退回建单人。
//
// 按天那半边是给对账用的 (哪天出了什么), 按人那半边是给月底看的 (谁出的多)。
// 两边的合计必然相等, 因为是同一批单子的两种切法。

export async function MonthlyStats({ todayStr }: { todayStr: string }) {
  const data = await loadMonthlyStats(todayStr.slice(0, 4))
  return <MonthlyStatsView todayStr={todayStr} data={data} />
}

export type MonthlyStatsData = Awaited<ReturnType<typeof loadMonthlyStats>>

async function loadMonthlyStats(year: string) {
  const [all, blockRows, vendors] = await Promise.all([
    getFinanceRows(),
    getOutsourceBlockRows(),
    getVendors(),
  ])

  const shipDays = new Map<string, string>()
  const shipDay = (iso: string) => {
    const known = shipDays.get(iso)
    if (known !== undefined) return known
    const day = shanghaiDay(iso)
    shipDays.set(iso, day)
    return day
  }
  const yearRows = shipmentsInPeriod(all, year, shipDay)
  const yearTotals = shipTotals(yearRows)

  // 外协 — 同「月度」口径: 单头总价, 加急单退回按件小计; 记在回件结算日。
  const vendorName = new Map(vendors.map((v) => [v.id, v.name]))
  const outAll: OutsourceStatRow[] = blockRows.map((r) => {
    const amount = blockAmountCny(r.block)
    const priced = amount != null
    return {
      amountCny: amount ?? 0,
      closedAt: blockClosedAt(r.block),
      vendorName: vendorName.get(r.block.vendorId) ?? r.block.vendorId,
      priced,
    }
  })
  const openOut = outsourceTotals(outAll.filter((r) => !r.closedAt))

  // 浏览器只收到汇总，切月不用重读工单和出货明细。
  const months = FINANCE_MONTHS.map((month) => {
    const ym = `${year}-${month}`
    const rows = shipmentsInPeriod(yearRows, ym, shipDay)
    const outMonth = outAll.filter((r) => r.closedAt && closedInMonth(r.closedAt, month))
    return {
      totals: shipTotals(rows),
      byDay: shipStatsByDay(rows, shipDay),
      byPerson: shipStatsBySalesperson(rows),
      cash: cashTotals(all, ym),
      byCustomer: cashByCustomer(all, ym),
      outTotals: outsourceTotals(outMonth),
      byVendor: outsourceStatsByVendor(outMonth),
    }
  })

  return { months, yearTotals, openOut }
}
