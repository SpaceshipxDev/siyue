'use client'

import Link from 'next/link'
import { useSearchParams } from 'next/navigation'
import type { ReactNode } from 'react'
import { FINANCE_MONTHS } from '@/lib/finance'

type Month = (typeof FINANCE_MONTHS)[number]
type MonthTab = 'stats' | 'month'

const MONTH_PARAM = { stats: 'sm', month: 'm' } as const

export function useFinanceMonth(tab: MonthTab, currentMonth: string) {
  const selected = useSearchParams().get(MONTH_PARAM[tab])
  const month = FINANCE_MONTHS.find((m) => m === selected) ??
    FINANCE_MONTHS.find((m) => m === currentMonth) ?? FINANCE_MONTHS[0]
  const index = FINANCE_MONTHS.indexOf(month)
  return {
    month,
    previous: FINANCE_MONTHS[(index + 11) % 12],
    next: FINANCE_MONTHS[(index + 1) % 12],
  }
}

export function FinanceMonthLink({
  tab,
  month,
  label,
  className,
  children,
}: {
  tab: MonthTab
  month: Month
  label: string
  className: string
  children: ReactNode
}) {
  const search = `?tab=${tab}&${MONTH_PARAM[tab]}=${month}`
  return (
    <Link
      href={`/finance${search}`}
      prefetch={false}
      aria-label={label}
      className={className}
      onNavigate={(event) => {
        event.preventDefault()
        window.history.pushState(null, '', search)
      }}
    >
      {children}
    </Link>
  )
}
