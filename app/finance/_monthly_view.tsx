'use client'

import Link from 'next/link'
import { formatCny } from '@/lib/data'
import { CATEGORY_LABEL, EXPENSE_CATEGORIES } from '@/lib/expenses'
import { FinanceMonthLink, useFinanceMonth } from './_month_nav'
import type { MonthlyCashflowData } from './_monthly'

export function MonthlyCashflowView({ todayStr, months }: { todayStr: string; months: MonthlyCashflowData }) {
  const year = todayStr.slice(0, 4)
  const currentMonth = todayStr.slice(5, 7)
  const { month, previous, next } = useFinanceMonth('month', currentMonth)
  const isCurrent = month === currentMonth
  const { collectedCny, collectedCount, byCategory, outsourceCny, outsourceCount, procurementCny, procurementCount } =
    months[Number(month) - 1]
  const manualTotal = EXPENSE_CATEGORIES.reduce((s, c) => s + byCategory[c], 0)
  const totalOut = manualTotal + outsourceCny + procurementCny
  const net = collectedCny - totalOut
  const monthLabel = `${year}年 ${parseInt(month, 10)}月`
  const pct = (n: number) => (totalOut > 0 ? `${Math.round((n / totalOut) * 100)}%` : '—')

  return (
    <div>
      {/* Month navigator — same affordance as /month. */}
      <div className="flex items-center justify-center gap-10 mb-16">
        <FinanceMonthLink
          tab="month"
          month={previous}
          label="上月"
          className="text-[20px] text-[var(--color-ink-3)] hover:text-[var(--color-ink)] px-3 py-1"
        >
          ‹
        </FinanceMonthLink>
        <h1 className="text-[36px] font-semibold tracking-tight text-[var(--color-ink)] tabular-nums">
          {monthLabel}
          {!isCurrent && (
            <span className="ml-3 align-middle text-[12px] tracking-[0.22em] text-[var(--color-ink-3)] uppercase">
              历史
            </span>
          )}
        </h1>
        <FinanceMonthLink
          tab="month"
          month={next}
          label="下月"
          className="text-[20px] text-[var(--color-ink-3)] hover:text-[var(--color-ink)] px-3 py-1"
        >
          ›
        </FinanceMonthLink>
      </div>

      <div className="grid grid-cols-3 gap-12 mb-16 text-center">
        <Stat
          label="回款收入"
          value={formatCny(collectedCny)}
          sub={collectedCount > 0 ? `${collectedCount} 笔回款` : '本月暂无回款'}
          tone="success"
        />
        <Stat
          label="总支出"
          value={formatCny(totalOut)}
          sub="台账 + 外协 + 采购"
        />
        <Stat
          label="净现金流"
          value={formatCny(net)}
          sub="回款 − 支出"
          tone={net >= 0 ? 'success' : 'overdue'}
        />
      </div>

      {/* Breakdown — one row per category, system joins marked 自动. */}
      <div className="max-w-[640px] mx-auto">
        <table className="w-full border-collapse">
          <tbody>
            {EXPENSE_CATEGORIES.map((c) =>
              byCategory[c] > 0 ? (
                <tr key={c} className="border-b border-[var(--color-border)]">
                  <td className="py-2.5 text-[14px] text-[var(--color-ink)]">
                    {CATEGORY_LABEL[c]}
                  </td>
                  <td className="py-2.5 text-right mono text-[14px] text-[var(--color-ink)] tabular-nums">
                    {formatCny(byCategory[c])}
                  </td>
                  <td className="py-2.5 pl-6 text-right label tabular-nums w-[64px]">
                    {pct(byCategory[c])}
                  </td>
                </tr>
              ) : null,
            )}
            <tr className="border-b border-[var(--color-border)]">
              <td className="py-2.5 text-[14px] text-[var(--color-ink)]">
                外协
                <span className="ml-2 label text-[var(--color-ink-4)]">
                  自动 · 本月已结 {outsourceCount} 单
                </span>
              </td>
              <td className="py-2.5 text-right mono text-[14px] text-[var(--color-ink)] tabular-nums">
                {formatCny(outsourceCny)}
              </td>
              <td className="py-2.5 pl-6 text-right label tabular-nums">{pct(outsourceCny)}</td>
            </tr>
            <tr className="border-b border-[var(--color-border)]">
              <td className="py-2.5 text-[14px] text-[var(--color-ink)]">
                <Link href="/procurement" className="hover:underline underline-offset-2 decoration-[var(--color-border-strong)]">
                  采购
                </Link>
                <span className="ml-2 label text-[var(--color-ink-4)]">
                  自动 · 本月下单 {procurementCount} 笔
                </span>
              </td>
              <td className="py-2.5 text-right mono text-[14px] text-[var(--color-ink)] tabular-nums">
                {formatCny(procurementCny)}
              </td>
              <td className="py-2.5 pl-6 text-right label tabular-nums">{pct(procurementCny)}</td>
            </tr>
            <tr className="border-b border-[var(--color-border-strong)]">
              <td className="py-3 text-[14px] font-semibold text-[var(--color-ink)]">支出合计</td>
              <td className="py-3 text-right mono text-[14px] font-semibold text-[var(--color-ink)] tabular-nums">
                {formatCny(totalOut)}
              </td>
              <td />
            </tr>
            <tr>
              <td className="py-3 text-[14px] font-semibold text-[var(--color-ink)]">
                净额 <span className="label font-normal text-[var(--color-ink-4)]">收入 − 支出</span>
              </td>
              <td
                className={`py-3 text-right mono text-[15px] font-semibold tabular-nums ${
                  net >= 0 ? 'text-[var(--color-success)]' : 'text-[var(--color-overdue)]'
                }`}
              >
                {formatCny(net)}
              </td>
              <td />
            </tr>
          </tbody>
        </table>

        <p className="mt-6 text-[12px] leading-relaxed text-[var(--color-ink-3)]">
          回款 ≠ 开票 — 此页只算实际到账。外协按回件结算日、采购按下单日计入，
          非银行付款日；台账类别在「支出」页逐笔记录。
        </p>
      </div>
    </div>
  )
}

function Stat({
  label,
  value,
  sub,
  tone,
}: {
  label: string
  value: string
  sub: string
  tone?: 'success' | 'overdue'
}) {
  const valueColor =
    tone === 'success'
      ? 'text-[var(--color-success)]'
      : tone === 'overdue'
        ? 'text-[var(--color-overdue)]'
        : 'text-[var(--color-ink)]'
  return (
    <div>
      <p className={`text-[30px] md:text-[34px] font-semibold tracking-tight tabular-nums leading-none ${valueColor}`}>
        {value}
      </p>
      <p className="label mt-3">{label}</p>
      <p className="text-[12px] text-[var(--color-ink-3)] mt-1 tabular-nums">{sub}</p>
    </div>
  )
}
