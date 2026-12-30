import Link from 'next/link'
import { redirect } from 'next/navigation'
import { Suspense } from 'react'
import {
  canEditCanteen,
  canSeeCanteen,
  canSettleAccounts,
  canSeeExpenses,
  canSeeOrderLedger,
  canSeeReport,
  requireOrderLedgerViewer,
  type AuthUser,
} from '@/lib/auth'
import { getReceivables } from '@/lib/receivable'
import { getPayables } from '@/lib/payable'
import { getLoans } from '@/lib/loan'
import { getExpenses, getFenqiData, getOrderLedgerRows } from '@/lib/db'
import { getVouchersForExpenses } from '@/lib/voucher-file'
import { getHrMonths } from '@/lib/hr'
import { isPayrollMonth } from '@/lib/payroll'
import {
  getPayrollMonths,
  getPayrollSheet,
  getSalaryChanges,
  getSalaryPeople,
  loadPayroll,
} from '@/lib/payroll-store'
import { today } from '@/lib/today'
import { formatCny } from '@/lib/data'
import {
  applyExpenseFilters,
  expenseCounts,
  expenseTotals,
  isExpenseFilter,
  payeesForCategory,
  prevMonth,
  rowsToCopy,
  EXPENSE_CATEGORIES,
  type ExpenseCategory,
  type ExpenseFilter,
} from '@/lib/expenses'
import { TopBar } from '../_ui'
import { FenqiLedger } from './_fenqi'
import { BossMoney } from './_boss'
import { ExpenseLedger } from './_expense_ledger'
import { MonthlyCashflow } from './_monthly'
import { OrderLedger } from './_orders'
import { getExtSettles } from '@/lib/ext-settle'
import { PayrollBoard } from './_payroll'
import { RaiseLedger } from './_raises'
import { SettleBoard, type SettleRow } from './_settle'
import { LoanBoard } from './_loans'
import { MonthlyStats } from './_stats'
import { CanteenBoard } from './_canteen'
import { getCanteenMonth } from '@/lib/canteen'
import { FinanceLinkLabel } from './_link_feedback'

export const dynamic = 'force-dynamic'

const PAGE_SIZE = 25

// 财务 — one route, five reads of the same money:
//   订单 (tab=orders, default) every confirmed order with its full cost story —
//                            订单额 − 外协 − 采购 = 毛利, month-scoped, with the
//                            receipts one click down and a 3-sheet 导出.
//   应收 (tab=receivable)     对账单审批通过后落下的应收单, 一张一行, 下面
//                            一笔一笔记回款 (lib/receivable)。对账 → 审批 →
//                            应收 → 回款, 一条线读到底。
//   应付 (tab=payable)        外协对账单确认后落下的应付单, 下面一笔一笔记
//                            付款, 每笔挂一张付款凭证 (lib/payable)。跟应收
//                            对称, 同一个页面样子 (./_settle)。
//   记账 (tab=ar)             the clerk's 分期账 — her Excel, columns and all,
//                            where 开票/收款 installments are appended and every
//                            剩余 derives itself (lib/fenqi). Rows are born from
//                            出货 automatically.
//   看钱 (tab=money)         the boss's read — 4 plain-speak totals + the
//                            per-customer 谁压着钱 wall. Same derived rows.
//   统计 (tab=stats)         这个月进来多少 (出货: 按商务 / 按日期) 和外协出去
//                            多少 (按供应商), 一个月份切换管两段。金额分别与
//                            记账表和月度页同源
//   支出 (tab=expense)       money out — the boss's 7 manual categories
//   借款 (tab=loan)          员工借款: 人事那边批下来的转到这里 —— 放款,
//                            然后每月发工资自动扣回, 扣完自动关闭 (lib/loan)。
//                            跟工资同一档人看。
//   工资 (tab=payroll)       一人一行的月度工资表 — 考勤读自人事, 月休4天的
//                            制度写在页头, 发放一键记进支出台账
//   月度 (tab=month)         回款收入 − 支出 = 净现金流, by month
// 订单 opens to every 商务 plus the canSeeOrderLedger allowlist (于海伟's
// production account). 记账 + 看钱 stay commerce-wide. 支出/月度 carry
// per-person payroll, so they're gated to the boss + designated finance users
// (users.is_finance).

type FinanceTab =
  | 'orders'
  | 'receivable'
  | 'payable'
  | 'ar'
  | 'money'
  | 'stats'
  | 'expense'
  | 'payroll'
  | 'loan'
  | 'raise'
  | 'month'
  | 'canteen'

export default async function FinancePage({
  searchParams,
}: {
  searchParams: Promise<{
    tab?: string
    q?: string
    filter?: string
    cat?: string
    page?: string
    pm?: string
    cm?: string
    open?: string
  }>
}) {
  const user = await requireOrderLedgerViewer()
  const params = await searchParams
  const isCommerce = user.role === 'commerce'
  const showExpenses = canSeeExpenses(user)
  // 食堂 —— 老板和于海伟 (lib/auth canSeeCanteen)。
  const showCanteen = canSeeCanteen(user)

  const tab: FinanceTab =
    params.tab === 'ar' ||
    params.tab === 'receivable' ||
    params.tab === 'payable' ||
    params.tab === 'stats' ||
    params.tab === 'expense' ||
    params.tab === 'payroll' ||
    params.tab === 'loan' ||
    params.tab === 'raise' ||
    params.tab === 'month' ||
    params.tab === 'canteen' ||
    params.tab === 'money'
      ? (params.tab as FinanceTab)
      : 'orders'
  // Deep link to a tab beyond the user's grant → land on 订单. Two separate
  // grants, checked separately: 记账/看钱 are commerce-wide, while 支出/工资/
  // 月度 go by canSeeExpenses — which a production account can hold by name
  // (于海伟 settles payroll from his 工程 login).
  if (
    (tab === 'ar' || tab === 'money' || tab === 'receivable' || tab === 'payable') &&
    !isCommerce
  )
    redirect('/finance')
  if (
    (tab === 'expense' ||
      tab === 'payroll' ||
      tab === 'loan' ||
      tab === 'raise' ||
      tab === 'month') &&
    !showExpenses
  )
    redirect('/finance')
  if (tab === 'canteen' && !showCanteen) redirect('/finance')

  const todayStr = today()
  const month = todayStr.slice(0, 7) // 'YYYY-MM'
  const monthLabel = `${parseInt(month.slice(5), 10)}月`

  const subtitle =
    tab === 'orders'
      ? '订单'
      : tab === 'receivable'
      ? '应收'
      : tab === 'payable'
      ? '应付'
      : tab === 'ar'
        ? '分期账'
        : tab === 'money'
          ? '看钱'
          : tab === 'stats'
            ? '出货 · 外协'
            : tab === 'expense'
            ? '支出台账'
            : tab === 'payroll'
              ? '工资'
              : tab === 'loan'
              ? '员工借款'
              : tab === 'raise'
                ? '调薪记录'
                : tab === 'canteen'
                  ? '食堂采购'
                  : '月度现金流'

  return (
    <div className="flex-1 flex flex-col">
      <TopBar
        title="财务"
        subtitle={subtitle}
        currentTab="财务"
        role={user.role}
        defaultStage={user.defaultStage}
        userName={user.name}
        canSeeReport={canSeeReport(user)}
        canSeeFinance={canSeeOrderLedger(user)}
      />
      <main className="mx-auto w-full max-w-[1240px] px-5 md:px-10 py-10 md:py-14 flex-1">
        <FinanceTabs
          tab={tab}
          isCommerce={isCommerce}
          showExpenses={showExpenses}
          showCanteen={showCanteen}
        />
        {tab === 'orders' && <OrdersTab todayStr={todayStr} canImport={isCommerce} />}
        {tab === 'receivable' && (
          <ReceivableTab user={user} todayStr={todayStr} openId={params.open} />
        )}
        {tab === 'payable' && (
          <PayableTab user={user} todayStr={todayStr} openId={params.open} />
        )}
        {tab === 'ar' && (
          <FenqiTab
            q={params.q ?? ''}
            todayStr={todayStr}
            month={month}
            monthLabel={monthLabel}
          />
        )}
        {tab === 'money' && (
          <MoneyTab todayStr={todayStr} month={month} monthLabel={monthLabel} />
        )}
        {tab === 'expense' && (
          <ExpenseTab params={params} month={month} monthLabel={monthLabel} userName={user.name} />
        )}
        {tab === 'stats' && (
          <Suspense fallback={<FinanceLoading />}>
            <MonthlyStats todayStr={todayStr} />
          </Suspense>
        )}
        {tab === 'payroll' && <PayrollTab pm={params.pm} thisMonth={month} />}
        {tab === 'loan' && <LoanTab user={user} todayStr={todayStr} />}
        {tab === 'raise' && <RaiseTab todayStr={todayStr} />}
        {tab === 'month' && (
          <Suspense fallback={<FinanceLoading />}>
            <MonthlyCashflow todayStr={todayStr} />
          </Suspense>
        )}
        {tab === 'canteen' && (
          <CanteenTab
            month={/^\d{4}-\d{2}$/.test(params.cm ?? '') ? params.cm! : month}
            todayStr={todayStr}
            canEdit={canEditCanteen(user)}
          />
        )}
      </main>
    </div>
  )
}

function FinanceLoading() {
  return <p className="py-10 text-center text-[13px] text-[var(--color-ink-3)]" role="status">加载中…</p>
}

// Sub-tab row — same underline-active text-toggle idiom as the ledger filters.
// Server-rendered links so the gate stays on the server. A production grantee
// (于海伟) sees only 订单; the rest of the book stays commerce-wide.
function FinanceTabs({
  tab,
  isCommerce,
  showExpenses,
  showCanteen,
}: {
  tab: FinanceTab
  isCommerce: boolean
  showExpenses: boolean
  showCanteen: boolean
}) {
  // 对账 lives on its own route (/duizhang — it renders a printable sheet, not
  // a ledger), but it belongs in this row: it's the last step of the same money
  // story. Its key never matches a FinanceTab, so it simply never reads active.
  const tabs: { key: string; href: string; label: string }[] = [
    { key: 'orders', href: '/finance', label: '订单' },
    // 统计 is the 订单额 / 外协额 this page already shows, sliced by month and
    // by owner — so it rides with 订单 rather than behind the commerce-only wall.
    { key: 'stats', href: '/finance?tab=stats', label: '统计' },
    { key: 'duizhang', href: '/duizhang', label: '对账' },
    ...(isCommerce
      ? ([
          // 应收 · 应付 紧跟在 对账 后面 —— 对账单认下来就落在这里, 是同一
          // 条线的下一步。
          { key: 'receivable', href: '/finance?tab=receivable', label: '应收' },
          { key: 'payable', href: '/finance?tab=payable', label: '应付' },
          { key: 'ar', href: '/finance?tab=ar', label: '记账' },
          { key: 'money', href: '/finance?tab=money', label: '看钱' },
        ] as { key: string; href: string; label: string }[])
      : []),
    ...(showExpenses
      ? ([
          { key: 'expense', href: '/finance?tab=expense', label: '支出' },
          { key: 'payroll', href: '/finance?tab=payroll', label: '工资' },
          { key: 'loan', href: '/finance?tab=loan', label: '借款' },
          { key: 'raise', href: '/finance?tab=raise', label: '调薪' },
          { key: 'month', href: '/finance?tab=month', label: '月度' },
        ] as { key: string; href: string; label: string }[])
      : []),
    ...(showCanteen ? [{ key: 'canteen', href: '/finance?tab=canteen', label: '食堂' }] : []),
  ]
  return (
    <div role="tablist" aria-label="财务视图" className="flex items-baseline gap-x-7 mb-12">
      {tabs.map((t) => {
        const active = t.key === tab
        return (
          <Link
            key={t.key}
            href={t.href}
            role="tab"
            aria-selected={active}
            className={`pb-1 border-b transition-colors text-[15px] tracking-tight ${
              active
                ? 'border-[var(--color-ink)] font-semibold text-[var(--color-ink)]'
                : 'border-transparent font-medium text-[var(--color-ink-3)] hover:text-[var(--color-ink-2)] hover:border-[var(--color-border-strong)]'
            }`}
          >
            <FinanceLinkLabel>{t.label}</FinanceLinkLabel>
          </Link>
        )
      })}
    </div>
  )
}

// === 应收 — 对账单审批后落下的应收单 + 回款 ===

async function ReceivableTab({
  user,
  todayStr,
  openId,
}: {
  user: AuthUser
  todayStr: string
  openId?: string
}) {
  const rows: SettleRow[] = (await getReceivables()).map(({ customer, ...r }) => ({
    ...r,
    party: customer,
  }))
  return (
    <SettleBoard
      kind="receivable"
      rows={rows}
      todayStr={todayStr}
      canEdit={canSettleAccounts(user)}
      openId={openId}
    />
  )
}

// === 食堂 — 按日期记的采购, 一天一个小计, 一个月一个合计 (lib/canteen) ===

async function CanteenTab({
  month,
  todayStr,
  canEdit,
}: {
  month: string
  todayStr: string
  canEdit: boolean
}) {
  const rows = await getCanteenMonth(month).catch(() => [])
  return <CanteenBoard month={month} rows={rows} todayStr={todayStr} canEdit={canEdit} />
}

// === 借款 — 员工借款: 申请 → 审批 → 放款 → 还款 ===

async function LoanTab({ user, todayStr }: { user: AuthUser; todayStr: string }) {
  // 只有批下来的转到财务 —— 待审批和驳回的留在「人事 · 借款」。
  const loans = (await getLoans()).filter((l) => l.decision === 'approved')
  return <LoanBoard loans={loans} todayStr={todayStr} canSettle={canSettleAccounts(user)} />
}

// === 应付 — 外协对账单确认后落下的应付单 + 付款 (带凭证) ===

async function PayableTab({
  user,
  todayStr,
  openId,
}: {
  user: AuthUser
  todayStr: string
  openId?: string
}) {
  const rows: SettleRow[] = (await getPayables()).map(({ vendor, ...r }) => ({
    ...r,
    party: vendor,
  }))
  return (
    <SettleBoard
      kind="payable"
      rows={rows}
      todayStr={todayStr}
      canEdit={canSettleAccounts(user)}
      openId={openId}
    />
  )
}

// === 订单 — every order's money story (one payload, client-driven) ===

async function OrdersTab({ todayStr, canImport }: { todayStr: string; canImport: boolean }) {
  const [rows, ext] = await Promise.all([
    getOrderLedgerRows(),
    getExtSettles().catch(() => ({}) as Awaited<ReturnType<typeof getExtSettles>>),
  ])
  // 系统外对账 (lib/ext-settle) —— 系统里没对账的单, 用导进来的那一条。
  for (const r of rows) {
    const m = ext[r.jobId]
    if (!m || r.settle) continue
    r.settle = m.status
    r.extSettle = true
    if (m.no && !r.receivableNos.includes(m.no)) r.receivableNos = [...r.receivableNos, m.no]
  }
  return <OrderLedger rows={rows} todayStr={todayStr} canImport={canImport} />
}

// === 记账 — the 分期账 ledger (her surface; one payload, client-driven) ===

async function FenqiTab({
  q,
  todayStr,
  month,
  monthLabel,
}: {
  q: string
  todayStr: string
  month: string
  monthLabel: string
}) {
  const data = await getFenqiData()
  return (
    <FenqiLedger
      data={data}
      todayStr={todayStr}
      month={month}
      monthLabel={monthLabel}
      initialQ={q}
    />
  )
}

// === 看钱 — the boss's read of the same book ===

async function MoneyTab({
  todayStr,
  month,
  monthLabel,
}: {
  todayStr: string
  month: string
  monthLabel: string
}) {
  const data = await getFenqiData()
  return (
    <BossMoney data={data} todayStr={todayStr} month={month} monthLabel={monthLabel} />
  )
}

// === 支出 (expense ledger) ===

async function ExpenseTab({
  params,
  month,
  monthLabel,
  userName,
}: {
  params: { q?: string; cat?: string; page?: string }
  month: string
  monthLabel: string
  userName: string
}) {
  const q = params.q ?? ''
  const filter: ExpenseFilter =
    params.cat && isExpenseFilter(params.cat) ? params.cat : 'all'

  const allRows = await getExpenses()
  const totals = expenseTotals(allRows, month)
  const counts = expenseCounts(allRows)
  const filtered = applyExpenseFilters(allRows, { q, filter })

  const total = filtered.length
  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE))
  const page = Math.min(
    Math.max(1, parseInt(params.page ?? '1', 10) || 1),
    totalPages,
  )
  const start = (page - 1) * PAGE_SIZE
  const display = filtered.slice(start, start + PAGE_SIZE)
  const rangeStart = total === 0 ? 0 : start + 1
  const rangeEnd = Math.min(start + PAGE_SIZE, total)

  // 凭证 (receipts) for just this page's rows — bounded (~25 parallel reads),
  // like the contract widget does one per job. Table-free, so a stale DB or an
  // empty bucket simply yields no vouchers.
  const vouchers = await getVouchersForExpenses(display.map((r) => r.id))

  // 对象 autocomplete per category + the 复制上月 prefill, both derived from
  // the full ledger so the form is smart without extra queries.
  const payees = {} as Record<ExpenseCategory, string[]>
  for (const c of EXPENSE_CATEGORIES) payees[c] = payeesForCategory(allRows, c)
  const lastMonth = prevMonth(month)
  const lastMonthPayroll = rowsToCopy(allRows, 'payroll', lastMonth).map((r) => ({
    payee: r.payee ?? '',
    amountCny: r.amountCny,
    note: r.note ?? '',
  }))

  const exportParams = new URLSearchParams()
  if (q.trim()) exportParams.set('q', q.trim())
  if (filter !== 'all') exportParams.set('cat', filter)
  const exportHref = exportParams.toString()
    ? `/finance/expenses/export?${exportParams.toString()}`
    : '/finance/expenses/export'

  return (
    <>
      <div className="grid grid-cols-2 lg:grid-cols-3 gap-x-8 gap-y-10 mb-14">
        <Stat
          label={`${monthLabel}支出`}
          value={formatCny(totals.monthTotalCny)}
          sub="本月手工台账"
        />
        <Stat label={`${monthLabel}工资`} value={formatCny(totals.monthPayrollCny)} sub="本月工资合计" />
        <Stat label="今年累计" value={formatCny(totals.yearTotalCny)} sub="年初至今支出" />
      </div>

      <ExpenseLedger
        rows={display}
        q={q}
        filter={filter}
        counts={counts}
        total={total}
        page={page}
        totalPages={totalPages}
        rangeStart={rangeStart}
        rangeEnd={rangeEnd}
        exportHref={exportHref}
        payees={payees}
        lastMonthPayroll={lastMonthPayroll}
        lastMonthLabel={`${parseInt(lastMonth.slice(5), 10)}月`}
        userName={userName}
        vouchers={vouchers}
      />
    </>
  )
}

// === 工资 — 一人一行的月度工资表 ===
//
// Nothing here is typed twice: 月薪 and 部门 are standing facts, the 考勤
// columns are the 人事 log for that month read back through lib/payroll, and
// 加班/奖罚 are the only two cells a person fills. A month that's been 发放'd
// renders its frozen 工资条 instead of a live recomputation — what was paid out
// is history.
//
// The 名册 is 人事's: system accounts plus every name 人事 was told to
// remember, which is the only list this shop has of people who don't have a
// login. Somebody without a 月薪 sits under 未定月薪 until one is typed.
//
// 部门 is what decides how long that person's day is, so it's guessed rather
// than asked for: an account's own 工段 (商务 for the office), else the 部门
// stamped on their 人事 lines, else 未分部门 — one click on the row puts it
// right, and the choice sticks in the 名册 from then on.
async function PayrollTab({
  pm,
  thisMonth,
}: {
  pm?: string
  thisMonth: string
}) {
  // 打开工资默认看的是**该核算的那个月**, 不是日历上的这个月: 工资是月初算
  // 上个月的 —— 九月初打开, 要算的是八月 (考勤、加班、请假都是八月的)。上个
  // 月已经发放了, 才轮到这个月。点月份照旧能切到任何一个月。
  const last = prevMonth(thisMonth)
  const selectedMonth = pm && isPayrollMonth(pm)
    ? Promise.resolve(pm)
    : getPayrollSheet(last).then((sheet) => sheet.paid ? thisMonth : last)

  const [month, view, payrollMonths, hrMonths] = await Promise.all([
    selectedMonth,
    selectedMonth.then(loadPayroll),
    getPayrollMonths(),
    getHrMonths(),
  ])

  return (
    <PayrollBoard
      month={month}
      months={[...new Set([...payrollMonths, ...hrMonths, thisMonth])]}
      rules={view.rules}
      slips={view.slips}
      offRoster={view.offRoster}
      attendanceLinked={view.attendanceLinked}
      paid={
        view.paid
          ? {
              at: view.paid.at,
              by: view.paid.by,
              total: view.paid.total,
              count: view.paid.slips.length,
            }
          : null
      }
    />
  )
}

// === 调薪 — 月薪动过的每一次，谁改的、什么时候、为什么 ===
//
// Rows are never typed: they're filed by the 工资表 edit that moved the 月薪
// (see setPayrollBase), so this list and what people actually get paid can't
// drift apart. Same gate as 工资/支出 — 老板, 财务, 于海伟.
async function RaiseTab({ todayStr }: { todayStr: string }) {
  const [changes, people] = await Promise.all([
    getSalaryChanges(),
    getSalaryPeople(),
  ])
  return (
    <RaiseLedger
      changes={changes}
      people={people}
      year={todayStr.slice(0, 4)}
      today={todayStr}
    />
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
      <p className={`text-[32px] md:text-[36px] font-semibold tracking-tight tabular-nums leading-none ${valueColor}`}>
        {value}
      </p>
      <p className="label mt-3">{label}</p>
      <p className="text-[12px] text-[var(--color-ink-3)] mt-1 tabular-nums">{sub}</p>
    </div>
  )
}
