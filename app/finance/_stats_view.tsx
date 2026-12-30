'use client'

import { formatCny } from '@/lib/data'
import type { FINANCE_MONTHS } from '@/lib/finance'
import { FinanceMonthLink, useFinanceMonth } from './_month_nav'
import type { MonthlyStatsData } from './_stats'

export function MonthlyStatsView({ todayStr, data }: { todayStr: string; data: MonthlyStatsData }) {
  const year = todayStr.slice(0, 4)
  const { month, previous, next } = useFinanceMonth('stats', todayStr.slice(5, 7))
  const { yearTotals, openOut } = data
  const { totals, cash, byDay, byPerson, byCustomer, outTotals, byVendor } = data.months[Number(month) - 1]
  const paidPeak = Math.max(1, ...byCustomer.map((c) => c.paidCny))
  const peak = Math.max(1, ...byPerson.map((s) => s.amountCny))
  const vendorPeak = Math.max(1, ...byVendor.map((s) => s.amountCny))

  return (
    <div>
      {/* 月份 + 两个总数 */}
      <div className="mb-10 flex flex-wrap items-end justify-between gap-x-8 gap-y-5">
        <div>
          <p className="text-[32px] md:text-[36px] font-semibold tracking-tight tabular-nums leading-none text-[var(--color-ink)]">
            {formatCny(totals.amountCny)}
          </p>
          <p className="label mt-3">
            {year}年{Number(month)}月出货
          </p>
          <p className="mt-1 text-[12px] tabular-nums text-[var(--color-ink-3)]">
            {totals.count} 单
            {totals.unpriced > 0 ? ` · 其中 ${totals.unpriced} 单没金额` : ''}
          </p>
        </div>
        <div>
          {/* 回款 —— 出货是做出去多少, 这个是收回来多少。能发工资的是后者。 */}
          <p className="text-[22px] font-semibold tracking-tight tabular-nums leading-none text-[var(--color-success)]">
            {formatCny(cash.paidCny)}
          </p>
          <p className="label mt-2.5">
            {year}年{Number(month)}月回款
          </p>
          <p className="mt-1 text-[12px] tabular-nums text-[var(--color-ink-3)]">
            {cash.count} 笔
            {cash.outstandingCny > 0
              ? ` · 未收合计 ${formatCny(cash.outstandingCny)}`
              : ''}
          </p>
        </div>
        <div>
          <p className="text-[22px] font-semibold tracking-tight tabular-nums leading-none text-[var(--color-ink-2)]">
            {formatCny(yearTotals.amountCny)}
          </p>
          <p className="label mt-2.5">今年累计</p>
          <p className="mt-1 text-[12px] tabular-nums text-[var(--color-ink-3)]">
            {yearTotals.count} 单
          </p>
        </div>
        <div className="ml-auto flex items-center gap-1.5">
          <MonthLink m={previous} label="←" />
          <span className="mono px-1 text-[13px] font-semibold text-[var(--color-ink)]">
            {Number(month)}月
          </span>
          <MonthLink m={next} label="→" />
        </div>
      </div>

      <div className="grid grid-cols-1 gap-8 lg:grid-cols-2">
        {/* 按商务 — 月底真正要看的那张 */}
        <section>
          <h2 className="label mb-3">出货 · 按商务</h2>
          <div className="overflow-hidden rounded-[2px] border border-[var(--color-border)] bg-[var(--color-surface)]">
            {byPerson.length === 0 ? (
              <Empty />
            ) : (
              byPerson.map((s) => (
                <div
                  key={s.key}
                  className="relative border-b border-[var(--color-border)] px-5 py-3 last:border-b-0"
                >
                  {/* 一条极淡的量感条 — 谁多谁少一眼看出, 不用去比数字。 */}
                  <div
                    aria-hidden
                    className="absolute inset-y-0 left-0 bg-[var(--color-active-bg)]"
                    style={{ width: `${(s.amountCny / peak) * 100}%` }}
                  />
                  <div className="relative flex items-baseline gap-3">
                    <span className="truncate text-[14px] font-medium tracking-tight text-[var(--color-ink)]">
                      {s.key}
                    </span>
                    <span className="mono ml-auto shrink-0 text-[12px] text-[var(--color-ink-3)] tabular-nums">
                      {s.count} 单
                      {s.unpriced > 0 ? ` · ${s.unpriced} 无价` : ''}
                    </span>
                    <span className="mono shrink-0 text-[14px] font-semibold tabular-nums text-[var(--color-ink)]">
                      {formatCny(s.amountCny)}
                    </span>
                  </div>
                </div>
              ))
            )}
          </div>
        </section>

        {/* 按出货日期 — 对账用的 */}
        <section>
          <h2 className="label mb-3">出货 · 按日期</h2>
          <div className="overflow-hidden rounded-[2px] border border-[var(--color-border)] bg-[var(--color-surface)]">
            {byDay.length === 0 ? (
              <Empty />
            ) : (
              byDay.map((s) => (
                <div
                  key={s.key}
                  className="flex items-baseline gap-3 border-b border-[var(--color-border)] px-5 py-2.5 last:border-b-0"
                >
                  <span className="mono shrink-0 text-[13px] text-[var(--color-ink)] tabular-nums">
                    {s.key.slice(5)}
                  </span>
                  <span className="mono ml-auto shrink-0 text-[12px] text-[var(--color-ink-3)] tabular-nums">
                    {s.count} 单
                  </span>
                  <span className="mono shrink-0 text-[13.5px] font-medium tabular-nums text-[var(--color-ink)]">
                    {formatCny(s.amountCny)}
                  </span>
                </div>
              ))
            )}
          </div>
        </section>
      </div>

      <p className="mt-5 text-[12px] text-[var(--color-ink-3)]">
        出货金额跟「记账」是同一栏——财务改过的数优先，没改过就按零件单价×出货数算。
        商务按「越侬商务」算，老单没填的记在建单人名下。
      </p>

      {/* ===== 回款 · 按客户 ===== */}
      <div className="mt-12">
        <h2 className="label mb-3">回款 · 按客户</h2>
        <div className="overflow-hidden rounded-[2px] border border-[var(--color-border)] bg-[var(--color-surface)]">
          {byCustomer.length === 0 ? (
            <p className="px-5 py-10 text-center text-[13px] text-[var(--color-ink-3)]">
              这个月没有回款，也没有未收
            </p>
          ) : (
            byCustomer.map((c) => (
              <div
                key={c.customer}
                className="relative border-b border-[var(--color-border)] px-5 py-3 last:border-b-0"
              >
                {/* 淡条按本月回款铺 —— 谁在还钱一眼看出。 */}
                <div
                  aria-hidden
                  className="absolute inset-y-0 left-0 bg-[var(--color-active-bg)]"
                  style={{ width: `${(c.paidCny / paidPeak) * 100}%` }}
                />
                <div className="relative flex flex-wrap items-baseline gap-x-3 gap-y-1">
                  <span className="min-w-0 flex-1 truncate text-[14px] font-medium tracking-tight text-[var(--color-ink)]">
                    {c.customer}
                  </span>
                  {c.paidCny > 0 ? (
                    <>
                      <span className="mono shrink-0 text-[12px] tabular-nums text-[var(--color-ink-3)]">
                        {c.count} 笔
                      </span>
                      <span className="mono w-[104px] shrink-0 text-right text-[14px] font-semibold tabular-nums text-[var(--color-ink)]">
                        {formatCny(c.paidCny)}
                      </span>
                    </>
                  ) : (
                    <span className="mono w-[104px] shrink-0 text-right text-[12px] tabular-nums text-[var(--color-ink-4)]">
                      本月未回
                    </span>
                  )}
                  {/* 还欠多少 —— 只看回款会把"刚好收了一笔大的、但还压着一
                      大堆"的客户误读成好客户, 所以两个数并排。 */}
                  <span
                    className={`mono w-[104px] shrink-0 text-right text-[13px] tabular-nums ${
                      c.outstandingCny > 0
                        ? 'text-[var(--color-warning)]'
                        : 'text-[var(--color-ink-4)]'
                    }`}
                    title="截至今天这家客户已开票还没收齐的钱"
                  >
                    {c.outstandingCny > 0 ? `欠 ${formatCny(c.outstandingCny)}` : '已结清'}
                  </span>
                </div>
              </div>
            ))
          )}
        </div>
        <p className="mt-3 text-[12px] text-[var(--color-ink-3)]">
          回款按「回款时间」归月——这个月收的常常是上个月甚至更早的货款，所以它
          和上面的出货金额不该对得上。「欠」是截至今天该客户所有已开票没收齐的
          钱，不分月份；本月回了钱的排在前面，只欠钱没回款的跟在后面，那一段就
          是催款名单。数跟「记账」表同源。
        </p>
      </div>

      {/* ===== 外协 ===== */}
      <div className="mt-14 border-t border-[var(--color-border)] pt-10">
        <div className="mb-6 flex flex-wrap items-end gap-x-10 gap-y-4">
          <div>
            <p className="text-[26px] font-semibold tracking-tight tabular-nums leading-none text-[var(--color-ink)]">
              {formatCny(outTotals.amountCny)}
            </p>
            <p className="label mt-2.5">
              {Number(month)}月外协结算
            </p>
            <p className="mt-1 text-[12px] tabular-nums text-[var(--color-ink-3)]">
              {outTotals.count} 单
              {outTotals.unpriced > 0
                ? ` · 其中 ${outTotals.unpriced} 单没报价`
                : ''}
            </p>
          </div>
          {openOut.count > 0 && (
            <div>
              <p className="text-[18px] font-semibold tracking-tight tabular-nums leading-none text-[var(--color-warning)]">
                {formatCny(openOut.amountCny)}
              </p>
              <p className="label mt-2.5">还在外面没结</p>
              <p className="mt-1 text-[12px] tabular-nums text-[var(--color-ink-3)]">
                {openOut.count} 单未回齐
              </p>
            </div>
          )}
        </div>

        <h2 className="label mb-3">外协 · 按供应商</h2>
        <div className="overflow-hidden rounded-[2px] border border-[var(--color-border)] bg-[var(--color-surface)]">
          {byVendor.length === 0 ? (
            <p className="px-5 py-10 text-center text-[13px] text-[var(--color-ink-3)]">
              这个月没有结算的外协单
            </p>
          ) : (
            byVendor.map((s) => (
              <div
                key={s.key}
                className="relative border-b border-[var(--color-border)] px-5 py-3 last:border-b-0"
              >
                <div
                  aria-hidden
                  className="absolute inset-y-0 left-0 bg-[var(--color-active-bg)]"
                  style={{ width: `${(s.amountCny / vendorPeak) * 100}%` }}
                />
                <div className="relative flex items-baseline gap-3">
                  <span className="truncate text-[14px] font-medium tracking-tight text-[var(--color-ink)]">
                    {s.key}
                  </span>
                  <span className="mono ml-auto shrink-0 text-[12px] text-[var(--color-ink-3)] tabular-nums">
                    {s.count} 单
                    {s.unpriced > 0 ? ` · ${s.unpriced} 无价` : ''}
                  </span>
                  <span className="mono shrink-0 text-[14px] font-semibold tabular-nums text-[var(--color-ink)]">
                    {formatCny(s.amountCny)}
                  </span>
                </div>
              </div>
            ))
          )}
        </div>

        <p className="mt-5 text-[12px] text-[var(--color-ink-3)]">
          外协按<span className="text-[var(--color-ink-2)]">回件结算日</span>
          计入——整单全部回厂那天才算这个月的成本，跟「月度」页那一行是同一个数。
          发出去还没回齐的单子不算成本，单列在上面。
        </p>
      </div>
    </div>
  )
}

function MonthLink({ m, label }: { m: (typeof FINANCE_MONTHS)[number]; label: string }) {
  return (
    <FinanceMonthLink
      tab="stats"
      month={m}
      label={`${Number(m)}月`}
      className="inline-flex h-7 w-7 items-center justify-center rounded-[2px] border border-[var(--color-border)] text-[13px] text-[var(--color-ink-2)] hover:border-[var(--color-ink)] hover:text-[var(--color-ink)]"
    >
      {label}
    </FinanceMonthLink>
  )
}

function Empty() {
  return (
    <p className="px-5 py-10 text-center text-[13px] text-[var(--color-ink-3)]">
      这个月还没有出货
    </p>
  )
}
