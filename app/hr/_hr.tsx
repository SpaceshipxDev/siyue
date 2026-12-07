'use client'

import { useEffect, useId, useMemo, useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import Link from 'next/link'
import { mutate } from '@/lib/mutate'
import { withBase } from '@/lib/base-path'
import { SearchSelect } from '@/app/_search_select'
import { EditableText } from '@/app/_editable'
import { showToast } from '@/app/_toast'
import { DatePop } from '@/app/_datepop'
import { HR_TYPES, hrHasHours } from '@/lib/data'
import { DEPARTMENTS } from '@/lib/payroll'
import { HrImport } from './_import'
import { LeaveNoteCell } from './_leave_note'
import type { HrNoteFile, HrRecord, HrType } from '@/lib/data'

// 有假条可挂的那几种 —— 请假的三档。迟到旷工违纪没有一张纸递上来, 那一栏摆
// 在那儿只是让人多看一眼。
const LEAVE_TYPES = new Set<HrType>(['事假', '病假', '工伤'])

// 请假是能提前请的 —— 九月里批下来十月初那几天的假是常事, 日子就得能往后选。
// 迟到、旷工、违纪、加班这些只记已经发生的事, 照旧选不到明天。往后最多放半
// 年: 再远多半是年份敲错了。
const LEAVE_AHEAD_DAYS = 183

function addDaysYmd(ymd: string, days: number): string {
  const t = Date.parse(`${ymd}T00:00:00Z`) + days * 86_400_000
  return new Date(t).toISOString().slice(0, 10)
}

function latestDateFor(type: HrType, today: string): string {
  return LEAVE_TYPES.has(type) ? addDaysYmd(today, LEAVE_AHEAD_DAYS) : today
}

// 人事 — one screen, two halves.
//
// Top: 记一笔. Pick the person, tap what happened, and it's filed against
// today. Nothing else is required — a 迟到 is a fact, not a form — and the
// 说明 line is there for the times it needs one. 当日提交 is the default
// rather than a rule: the 日期 stays editable so yesterday's 旷工 can still
// be entered this morning, and it always books into the month it happened in.
//
// The 谁 picker offers system accounts AND every name 人事 has been told to
// remember — type a name that isn't there, file the record, and that person is
// in the picker from then on. Half the floor shares a station account or has
// no login at all, so the account list was never the shop's roster.
//
// Bottom: 一人一行 for the chosen 月 or 年 — one column per kind, ordered by
// whoever has the most to answer for. 加班 and the four absence kinds read in
// hours (事假 16h), because hours are what payroll prices; 迟到 / 违纪 /
// 重大质量异常 read as a count, because a 迟到 is a 迟到 whether it was five
// minutes or fifty. 请假共 adds 事假 + 病假 + 工伤 into the one number the
// month actually gets settled on. 加班 is the one column that pays rather than
// costs: 工资 reads this month's 加班小时 straight off these lines, so nobody
// types the same hours a second time. Click a name to read that person's actual
// lines. Nobody with a clean record appears; the table is the exception list.

export function HrBoard({
  records,
  notes,
  period,
  months,
  roster,
  canDelete,
  canEdit,
  scope,
  today,
}: {
  records: HrRecord[]
  /** 请假条 — 按记录 id 分好, 服务端一次把当期读出来 (lib/hr-note-file)。 */
  notes: Record<string, HrNoteFile[]>
  period: string
  months: string[]
  roster: string[]
  canDelete: boolean
  /** 改一条已记下的线 — 同一档权限, 见 lib/auth HR_EDITOR_USER_IDS。 */
  canEdit: boolean
  /** null = 看全部; otherwise the one 部门 this reader is scoped to. */
  scope: string | null
  today: string
}) {
  const router = useRouter()
  const [pending, start] = useTransition()

  const [name, setName] = useState('')
  const [type, setType] = useState<HrType>('事假')
  const [date, setDate] = useState(today)
  const [hours, setHours] = useState('')
  const [note, setNote] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [openName, setOpenName] = useState<string | null>(null)
  // 搜索 —— 人名、部门、类型, 或者说明里的字 (于海伟 2026-12-07)。
  const [q, setQ] = useState('')

  const isYear = period.length === 4
  const year = period.slice(0, 4)

  // The periods worth offering: every month that has something in it, plus
  // the one we're standing in (so a fresh month is reachable before its first
  // record exists).
  const monthOptions = useMemo(() => {
    const s = new Set(months)
    s.add(today.slice(0, 7))
    return [...s].sort().reverse()
  }, [months, today])

  const years = useMemo(() => {
    const s = new Set(monthOptions.map((m) => m.slice(0, 4)))
    return [...s].sort().reverse()
  }, [monthOptions])

  // 一人一行, with the count of each type. Sorted by total desc so whoever
  // needs a conversation is at the top.
  const rows = useMemo(() => {
    const by = new Map<string, HrRecord[]>()
    for (const r of records) {
      const l = by.get(r.name) ?? []
      l.push(r)
      by.set(r.name, l)
    }
    return [...by.entries()]
      .map(([person, list]) => ({
        name: person,
        list,
        dept: list.find((r) => r.dept)?.dept,
        cells: HR_TYPES.map((t) => {
          const of = list.filter((r) => r.type === t)
          if (of.length === 0) return ''
          if (!hrHasHours(t)) return String(of.length)
          const h = of.reduce((sum, r) => sum + (r.hours ?? 0), 0)
          // Records filed before 时长 was required carry none — they still
          // have to show that something happened, so they read as a count.
          return h > 0 ? `${trimNum(h)}h` : `${of.length}次`
        }),
        // 累计请假时长 — 事假 + 病假 + 工伤 in one number, which is the one
        // the person is actually asked about at the end of the month.
        leave: list
          .filter((r) => LEAVE.has(r.type))
          .reduce((sum, r) => sum + (r.hours ?? 0), 0),
        total: list.length,
      }))
      .sort((a, b) =>
        a.total !== b.total ? b.total - a.total : a.name < b.name ? -1 : 1,
      )
  }, [records])

  // 搜到的人 —— 名字、部门对上, 或者他的哪一条记录的类型 / 说明里有这几个字。
  const needle = q.trim().toLowerCase()
  const shown = needle
    ? rows.filter(
        (r) =>
          r.name.toLowerCase().includes(needle) ||
          (r.dept ?? '').toLowerCase().includes(needle) ||
          r.list.some((x) => x.type.includes(needle) || (x.note ?? '').toLowerCase().includes(needle)),
      )
    : rows

  function go(p: string) {
    setOpenName(null)
    router.push(`/hr?p=${encodeURIComponent(p)}`)
  }

  function file() {
    if (!name.trim()) {
      setError('先选一个人')
      return
    }
    // 事假 / 病假 / 工伤 / 旷工 ARE their hours — a 请假 with no length is a
    // line nothing can be added up from, so it isn't accepted at all.
    if (hrHasHours(type) && parseHours(hours) === null) {
      setError(
        type === '加班' ? '加班要填时长 · 几个小时就填几' : `${type}要填时长 · 半天 4，一天 8`,
      )
      return
    }
    // 日子选在了今天以后, 又换成了迟到/旷工这类 —— 那些只能记已经发生的。
    if (date > latestDateFor(type, today)) {
      setError(
        LEAVE_TYPES.has(type)
          ? '日子太远了 · 看看年份是不是敲错了'
          : `${type}只能记已经发生的 · 往后的日子只有请假能选`,
      )
      return
    }
    setError(null)
    // 记的是一条请假 —— 记完把这个人的明细摊开, 刚落的那条就在眼前, 手上那
    // 张假条顺手拍上去。不然假条钮藏在一次点击后面, 等于没有。
    const filedLeave = LEAVE_TYPES.has(type) ? name.trim() : null
    start(async () => {
      try {
        await mutate({
          kind: 'addHrRecord',
          input: {
            name: name.trim(),
            type,
            date,
            hours: hrHasHours(type)
              ? (parseHours(hours) ?? undefined)
              : undefined,
            note: note.trim() || undefined,
          },
        })
        setNote('')
        setName('')
        setHours('')
        setDate(today)
        // A record files into the month it happened in — jump there so the
        // person always sees what they just wrote.
        const m = date.slice(0, 7)
        if (!isYear && m !== period) go(m)
        else router.refresh()
        if (filedLeave) setOpenName(filedLeave)
      } catch (e) {
        setError(e instanceof Error ? e.message : '记不上')
      }
    })
  }

  // 改一个人的部门 —— 当期他名下的记录一起改。
  async function patchDept(person: string, dept: string) {
    await mutate({ kind: 'setHrPersonDept', name: person, period, dept })
    router.refresh()
  }

  // 改一条 — 类型 / 时长 / 说明 原地改, 不用删了重记 (重记会把 记录人 换成
  // 改的人, 而错的通常只是手滑点错了一个字段)。日期不能改: 它决定这条线归哪
  // 个月。
  async function patchRecord(r: HrRecord, patch: Record<string, unknown>) {
    await mutate({
      kind: 'updateHrRecord',
      month: r.date.slice(0, 7),
      recordId: r.id,
      patch,
    })
    router.refresh()
  }

  // 换日子 / 换人 —— 改完这条线多半就不在眼前了 (挪到了别的月份, 或者别人
  // 名下), 所以说一句它去哪了, 免得以为丢了。换人的话明细跟着那个人摊开,
  // 挪过去的样子一眼看得到。
  async function moveRecord(
    r: HrRecord,
    patch: { date?: string; name?: string },
  ) {
    const from = r.date.slice(0, 7)
    const res = await mutate<{ month?: string }>({
      kind: 'updateHrRecord',
      month: from,
      recordId: r.id,
      patch,
    })
    const to = res.data?.month ?? from
    if (patch.name) {
      showToast(`已挪到 ${patch.name} 名下`, 'success')
      setOpenName(patch.name)
    } else if (to !== from) {
      const label =
        to.slice(0, 4) === from.slice(0, 4)
          ? `${Number(to.slice(5))}月`
          : `${to.slice(0, 4)}年${Number(to.slice(5))}月`
      showToast(`日子改到了 ${label}，这条已挪过去`, 'success')
    }
    router.refresh()
  }

  // 换类型走的是原生 select, 它自己不会报错 — 换成一个要时长的类型而这条线
  // 没有时长时服务端会拒, 得把话说出来 (受控的 select 会自己弹回原值)。
  function changeType(r: HrRecord, type: string) {
    patchRecord(r, { type }).catch((e) => {
      showToast(e instanceof Error ? e.message : '改不上', 'warning')
      router.refresh()
    })
  }

  function remove(r: HrRecord) {
    start(async () => {
      try {
        await mutate({
          kind: 'deleteHrRecord',
          month: r.date.slice(0, 7),
          recordId: r.id,
        })
        router.refresh()
      } catch (e) {
        setError(e instanceof Error ? e.message : '删不掉')
      }
    })
  }

  const chip =
    'rounded-[2px] border px-3 py-1.5 text-[12.5px] font-medium whitespace-nowrap'

  return (
    <div className="mx-auto max-w-4xl">
      {scope !== null && (
        <p className="mb-3 text-[12.5px] text-[var(--color-ink-3)]">
          你看到的是<span className="text-[var(--color-ink)]">{scope}</span>
          的人，记的也只能是{scope}的人。
        </p>
      )}
      {/* 记一笔 — everything on one line, filed with one tap. */}
      <div className="rounded-[2px] border border-[var(--color-border)] bg-[var(--color-surface)] px-4 py-4 md:px-5">
        <div className="flex flex-wrap items-center gap-2.5">
          <div className="w-[150px]">
            <SearchSelect
              options={roster.map((n) => ({ id: n, label: n }))}
              value={name}
              onChange={setName}
              placeholder="谁"
              searchPlaceholder="选人或直接输入姓名…"
              createLabel="员工"
              onCreate={setName}
              triggerLabel={name && !roster.includes(name) ? name : undefined}
              triggerClass="w-full"
            />
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {HR_TYPES.map((t) => (
              <button
                key={t}
                type="button"
                onClick={() => setType(t)}
                className={`${chip} ${
                  type === t
                    ? 'border-[var(--color-ink)] bg-[var(--color-ink)] text-[var(--color-surface)]'
                    : 'border-[var(--color-border)] bg-[var(--color-surface)] text-[var(--color-ink-2)] hover:border-[var(--color-border-strong)]'
                }`}
              >
                {t}
              </button>
            ))}
          </div>

          {hrHasHours(type) && (
            <div className="flex items-center gap-1">
              <input
                value={hours}
                onChange={(e) => setHours(e.target.value)}
                placeholder="时长"
                inputMode="decimal"
                onKeyDown={(e) => {
                  if (e.key === 'Enter') file()
                }}
                className="mono h-9 w-[68px] rounded-[2px] border border-[var(--color-border)] bg-[var(--color-bg)] px-2 text-center text-[12.5px] text-[var(--color-ink)] outline-none placeholder:text-[var(--color-ink-4)] focus:border-[var(--color-border-strong)]"
              />
              <span className="text-[12px] text-[var(--color-ink-3)]">
                小时
              </span>
            </div>
          )}

          <input
            type="date"
            value={date}
            max={latestDateFor(type, today)}
            title={LEAVE_TYPES.has(type) ? '请假可以往后选，提前请下个月的假' : undefined}
            onChange={(e) => setDate(e.target.value || today)}
            className="mono h-9 rounded-[2px] border border-[var(--color-border)] bg-[var(--color-bg)] px-2 text-[12.5px] text-[var(--color-ink)] outline-none focus:border-[var(--color-border-strong)]"
          />

          <input
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="一句话 · 可空"
            onKeyDown={(e) => {
              if (e.key === 'Enter') file()
            }}
            className="h-9 min-w-[140px] flex-1 rounded-[2px] border border-[var(--color-border)] bg-[var(--color-bg)] px-2.5 text-[13px] text-[var(--color-ink)] outline-none placeholder:text-[var(--color-ink-4)] focus:border-[var(--color-border-strong)]"
          />

          <button
            type="button"
            onClick={file}
            disabled={pending}
            className="h-9 shrink-0 rounded-[2px] bg-[var(--color-ink)] px-4 text-[13px] font-medium text-[var(--color-surface)] hover:opacity-85 disabled:opacity-50"
          >
            记下
          </button>
        </div>
        {/* 一张打卡机导出的月考勤表 —— 上传, 过一眼, 排成「考勤表」那一页。只
            生成考勤表, 不记成人事记录、不进加班和工资 (于海伟 2026-11-24)。 */}
        {canEdit && (
          <div className="mt-2.5 flex flex-wrap items-center gap-2.5 border-t border-[var(--color-border)] pt-2.5">
            <HrImport month={isYear ? today.slice(0, 7) : period} toSheet />
            <span className="text-[11.5px] text-[var(--color-ink-4)]">
              导入后生成员工考勤表, 在「考勤表」里看 · 只记考勤, 不进加班和工资 ·{' '}
              {isYear ? monthLabel(today.slice(0, 7)) : monthLabel(period)}
            </span>
          </div>
        )}
        {error && (
          <p className="mt-2 text-[12px] text-[var(--color-overdue)]">{error}</p>
        )}
      </div>

      {/* Period — months, then the years they roll up into. */}
      <div className="mt-4 mb-3 flex flex-wrap items-center gap-1.5">
        {monthOptions.slice(0, 12).map((m) => (
          <button
            key={m}
            type="button"
            onClick={() => go(m)}
            className={`${chip} ${
              period === m
                ? 'border-[var(--color-ink)] text-[var(--color-ink)] shadow-[inset_0_0_0_1px_var(--color-ink)]'
                : 'border-[var(--color-border)] text-[var(--color-ink-3)] hover:border-[var(--color-border-strong)]'
            } bg-[var(--color-surface)]`}
          >
            {monthLabel(m)}
          </button>
        ))}
        <span className="mx-1 text-[var(--color-ink-4)]">·</span>
        {years.map((y) => (
          <button
            key={y}
            type="button"
            onClick={() => go(y)}
            className={`${chip} ${
              period === y
                ? 'border-[var(--color-ink)] text-[var(--color-ink)] shadow-[inset_0_0_0_1px_var(--color-ink)]'
                : 'border-[var(--color-border)] text-[var(--color-ink-3)] hover:border-[var(--color-border-strong)]'
            } bg-[var(--color-surface)]`}
          >
            {y} 全年
          </button>
        ))}
      </div>

      {/* 一人一行 */}
      <div className="overflow-hidden rounded-[2px] border border-[var(--color-border)] bg-[var(--color-surface)]">
        <div className="flex items-center gap-3 border-b border-[var(--color-border)] px-5 py-2.5">
          <span className="mono text-[13px] font-semibold text-[var(--color-ink)]">
            {isYear ? `${year} 全年` : monthLabel(period)} · {shown.length} 人 ·{' '}
            {needle ? shown.reduce((n, r) => n + r.total, 0) : records.length} 条
          </span>
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="搜索 · 姓名 / 部门 / 说明"
            className="ml-auto h-8 w-[200px] rounded-[2px] border border-[var(--color-border)] bg-[var(--color-bg)] px-2.5 text-[12.5px] text-[var(--color-ink)] outline-none placeholder:text-[var(--color-ink-4)] focus:border-[var(--color-border-strong)]"
          />
          {/* 导出的就是屏幕上这一批 — 同一个月/年, 同一个部门范围。 */}
          <Link
            href={`/hr/export?p=${encodeURIComponent(period)}`}
            prefetch={false}
            className={`rounded-[2px] border border-[var(--color-border)] px-3 py-1 text-[12.5px] font-medium text-[var(--color-ink-2)] hover:border-[var(--color-border-strong)]`}
          >
            导出
          </Link>
        </div>

        {/* 按人查 —— 搜的是人名, 这个人所有月份的记录都列出来 (于海伟 2026-12-07)。 */}
        {needle && <PersonHistory q={q.trim()} />}

        <div className="hidden grid-cols-[minmax(0,1fr)_repeat(8,52px)_58px_46px] items-center gap-2 border-b border-[var(--color-border)] bg-[#f5f3ed] px-5 py-2 md:grid">
          <span className="label">姓名</span>
          {HR_TYPES.map((t) => (
            <span key={t} className="label text-center">
              {t === '重大质量异常' ? '质量' : t}
            </span>
          ))}
          <span className="label text-center text-[var(--color-ink-2)]">
            请假共
          </span>
          <span className="label text-center">笔数</span>
        </div>

        {shown.length === 0 ? (
          <p className="px-5 py-10 text-center text-[13px] text-[var(--color-ink-3)]">
            {needle ? `没找到「${q.trim()}」· 换个月份或者全年再找找` : '这段时间没人有记录'}
          </p>
        ) : (
          shown.map((r) => (
            <div
              key={r.name}
              className="border-b border-[var(--color-border)] last:border-b-0"
            >
              <button
                type="button"
                onClick={() =>
                  setOpenName(openName === r.name ? null : r.name)
                }
                className={`grid w-full grid-cols-[minmax(0,1fr)_46px] items-center gap-2 px-4 py-3 text-left md:grid-cols-[minmax(0,1fr)_repeat(8,52px)_58px_46px] md:px-5 ${
                  openName === r.name ? 'bg-[#faf8f2]' : 'hover:bg-[#faf8f2]'
                }`}
              >
                <span className="flex min-w-0 items-baseline gap-2 truncate text-[14.5px] font-medium tracking-tight text-[var(--color-ink)]">
                  {r.name}
                  {/* 部门 —— 记的时候按那个人的账号盖上去的, 盖错了 (换了工
                      段、共用账号、临时工跟着记录人走) 就在这儿改。一次改这
                      个人当期的全部记录, 不用一条条点。 */}
                  {scope === null && (
                    <PickCell
                      value={r.dept}
                      options={DEPARTMENTS}
                      title="点一下改部门 — 这个人当期的记录一起改"
                      emptyLabel="未分部门"
                      onSave={(d) =>
                        patchDept(r.name, d).then(() => {
                          showToast(`${r.name} 已归到${d}`, 'success')
                        })
                      }
                    />
                  )}
                </span>
                {r.cells.map((c, i) => (
                  <span
                    key={HR_TYPES[i]}
                    className={`mono hidden text-center text-[12.5px] md:block ${
                      !c
                        ? 'text-[var(--color-ink-4)]'
                        : HEAVY.has(HR_TYPES[i])
                          ? 'font-semibold text-[var(--color-overdue)]'
                          : 'text-[var(--color-ink)]'
                    }`}
                  >
                    {c || '·'}
                  </span>
                ))}
                <span
                  className={`mono hidden text-center text-[12.5px] font-semibold md:block ${
                    r.leave > 0
                      ? 'text-[var(--color-ink)]'
                      : 'text-[var(--color-ink-4)]'
                  }`}
                >
                  {r.leave > 0 ? `${trimNum(r.leave)}h` : '·'}
                </span>
                <span className="mono text-right text-[12.5px] font-semibold text-[var(--color-ink)] md:text-center">
                  {r.total}
                </span>
              </button>

              {openName === r.name && (
                <div className="border-t border-[var(--color-border)] bg-[#faf8f2] px-4 py-2 md:px-5">
                  {r.list.map((rec) => (
                    <div
                      key={rec.id}
                      className="flex items-baseline gap-3 border-b border-[var(--color-border)] py-2 last:border-b-0"
                    >
                      {canEdit ? (
                        <span className="-mx-1.5 shrink-0">
                          <DatePop
                            value={rec.date}
                            allowFuture={LEAVE_TYPES.has(rec.type)}
                            hideIcon
                            portal
                            formatLabel={(iso) => iso.slice(5)}
                            triggerClass="text-[12.5px]"
                            tone="text-[var(--color-ink-2)]"
                            onChange={(d) => {
                              if (!d || d === rec.date) return
                              moveRecord(rec, { date: d }).catch((e) =>
                                showToast(
                                  e instanceof Error ? e.message : '改不上',
                                  'warning',
                                ),
                              )
                            }}
                          />
                        </span>
                      ) : (
                        <span className="mono shrink-0 text-[12.5px] text-[var(--color-ink-2)]">
                          {rec.date.slice(5)}
                        </span>
                      )}
                      {/* 换人 —— 名单里点到了隔壁那个名字。只有能改的人看得到
                          这一格; 别人眼里这一行跟原来一模一样。 */}
                      {canEdit && (
                        <PickCell
                          value={rec.name}
                          options={roster}
                          width={96}
                          title="点一下换人 — 记错了人就改到对的人头上"
                          onSave={(n) => moveRecord(rec, { name: n })}
                        />
                      )}
                      {canEdit ? (
                        <select
                          value={rec.type}
                          onChange={(e) => changeType(rec, e.target.value)}
                          className={`shrink-0 cursor-pointer appearance-none rounded-[2px] border-0 bg-transparent px-1 -mx-1 py-0.5 text-[12.5px] font-medium outline-none transition-colors hover:bg-[var(--color-active-bg)] focus:bg-[var(--color-active-bg)] ${
                            HEAVY.has(rec.type)
                              ? 'text-[var(--color-overdue)]'
                              : 'text-[var(--color-ink)]'
                          }`}
                        >
                          {HR_TYPES.map((t) => (
                            <option key={t} value={t}>
                              {t}
                            </option>
                          ))}
                        </select>
                      ) : (
                        <span
                          className={`shrink-0 text-[12.5px] font-medium ${
                            HEAVY.has(rec.type)
                              ? 'text-[var(--color-overdue)]'
                              : 'text-[var(--color-ink)]'
                          }`}
                        >
                          {rec.type}
                        </span>
                      )}
                      {canEdit && hrHasHours(rec.type) ? (
                        <span className="mono flex shrink-0 items-baseline text-[12.5px] text-[var(--color-ink-2)]">
                          <span className="w-[38px]">
                            <EditableText
                              mono
                              align="right"
                              value={rec.hours ? trimNum(rec.hours) : ''}
                              placeholder="时长"
                              className="text-[12.5px]"
                              onSave={async (next) => {
                                const n = parseHours(next)
                                if (n === null) throw new Error('时长要填数字')
                                await patchRecord(rec, { hours: n })
                              }}
                            />
                          </span>
                          h
                        </span>
                      ) : rec.hours ? (
                        <span className="mono shrink-0 text-[12.5px] text-[var(--color-ink-2)]">
                          {trimNum(rec.hours)}h
                        </span>
                      ) : null}
                      {canEdit ? (
                        <span className="min-w-0 flex-1">
                          <EditableText
                            value={rec.note}
                            placeholder="补一句说明…"
                            className="text-[12.5px] text-[var(--color-ink-2)]"
                            onSave={(next) => patchRecord(rec, { note: next })}
                          />
                        </span>
                      ) : (
                        <span className="min-w-0 flex-1 truncate text-[12.5px] text-[var(--color-ink-2)]">
                          {rec.note}
                        </span>
                      )}
                      {LEAVE_TYPES.has(rec.type) && (
                        <LeaveNoteCell
                          month={rec.date.slice(0, 7)}
                          recordId={rec.id}
                          initial={notes[rec.id] ?? []}
                          canDelete={canDelete}
                        />
                      )}
                      <span className="shrink-0 text-[11.5px] text-[var(--color-ink-4)]">
                        {rec.by}
                      </span>
                      {canDelete && (
                        <button
                          type="button"
                          onClick={() => remove(rec)}
                          disabled={pending}
                          className="shrink-0 text-[11.5px] text-[var(--color-ink-4)] hover:text-[var(--color-overdue)] disabled:opacity-50"
                        >
                          删
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          ))
        )}
      </div>
    </div>
  )
}

// 部门那一格 —— 点一下就能打字, 下面给内置部门的提示 (原生 datalist), 想选
// 的两个字点中, 没有的接着打完。空着不改。
// 点一下就能打字、下面给提示的那种小格 —— 部门和换人共用。提示是原生
// datalist: 想选的点中, 没有的接着打完。空着不改。
function PickCell({
  value,
  options,
  onSave,
  title,
  emptyLabel = '—',
  width = 80,
}: {
  value?: string
  options: readonly string[]
  onSave: (next: string) => Promise<void>
  title: string
  emptyLabel?: string
  width?: number
}) {
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState(value ?? '')
  const [pending, setPending] = useState(false)
  const listId = useId()

  if (editing) {
    return (
      <span onClick={(e) => e.stopPropagation()}>
        <input
          autoFocus
          list={listId}
          value={draft}
          disabled={pending}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            e.stopPropagation()
            if (e.key === 'Escape') {
              setDraft(value ?? '')
              setEditing(false)
            }
            if (e.key === 'Enter') e.currentTarget.blur()
          }}
          onBlur={async () => {
            const d = draft.trim()
            setEditing(false)
            if (!d || d === value) {
              setDraft(value ?? '')
              return
            }
            setPending(true)
            try {
              await onSave(d)
            } catch (err) {
              setDraft(value ?? '')
              showToast(err instanceof Error ? err.message : '改不上', 'warning')
            } finally {
              setPending(false)
            }
          }}
          style={{ width }}
          className="rounded-[2px] border-0 bg-[var(--color-active-bg)] px-1 py-0.5 text-[11.5px] font-normal text-[var(--color-ink)] shadow-[inset_0_-1px_0_var(--color-ink)] outline-none"
        />
        <datalist id={listId}>
          {options.map((d) => (
            <option key={d} value={d} />
          ))}
        </datalist>
      </span>
    )
  }

  return (
    <span
      role="button"
      tabIndex={0}
      title={title}
      onClick={(e) => {
        e.stopPropagation()
        setDraft(value ?? '')
        setEditing(true)
      }}
      onKeyDown={(e) => e.stopPropagation()}
      className={`shrink-0 rounded-[2px] px-1 -mx-1 text-[11.5px] font-normal transition-colors hover:bg-[var(--color-active-bg)] ${
        value ? 'text-[var(--color-ink-3)]' : 'text-[var(--color-ink-4)]'
      } ${pending ? 'opacity-60' : ''}`}
    >
      {value || emptyLabel}
    </span>
  )
}

// The kinds that read in red — nobody arranged them, and they're what a
// conversation gets started over.
const HEAVY = new Set<HrType>(['旷工', '违纪', '重大质量异常'])

// What 请假共 adds up: the three arranged absences. 旷工 has hours too but is
// not leave — nobody asked for it, and adding it in would flatter the number.
const LEAVE = new Set<HrType>(['事假', '病假', '工伤'])

// 8 not 8.0, 7.5 stays 7.5.
function trimNum(n: number): string {
  return String(Math.round(n * 10) / 10)
}

function parseHours(raw: string): number | null {
  const n = Number(raw.trim())
  return Number.isFinite(n) && n > 0 && n <= 999 ? n : null
}

function monthLabel(m: string): string {
  const [y, mm] = m.split('-')
  return `${y}年${Number(mm)}月`
}

// 按人查 —— 输一个名字, 这个人所有月份的记录一次列出来, 最上面是请假合计
// (/api/hr-person, 看得到谁跟页面同一个口径)。停手 0.3 秒再查。
function PersonHistory({ q }: { q: string }) {
  // 查到的是哪个名字的 —— 跟眼前输的不一样就还在查。
  const [got, setGot] = useState<{ q: string; records: HrRecord[] } | null>(null)
  useEffect(() => {
    let alive = true
    const t = window.setTimeout(() => {
      fetch(withBase(`/api/hr-person?q=${encodeURIComponent(q)}`), { cache: 'no-store' })
        .then((r) => r.json())
        .then((d: { ok?: boolean; records?: HrRecord[] }) => {
          if (alive) setGot({ q, records: d.ok ? (d.records ?? []) : [] })
        })
        .catch(() => alive && setGot({ q, records: [] }))
    }, 300)
    return () => {
      alive = false
      window.clearTimeout(t)
    }
  }, [q])
  const records = got?.q === q ? got.records : null

  if (records === null)
    return <p className="border-b border-[var(--color-border)] px-5 py-3 text-[12.5px] text-[var(--color-ink-3)]">查「{q}」的全部记录…</p>
  if (records.length === 0) return null

  const people = [...new Set(records.map((r) => r.name))]
  return (
    <div className="max-h-[420px] overflow-y-auto border-b border-[var(--color-border)] bg-[#fbfaf6]">
      {people.map((name) => {
        const list = records.filter((r) => r.name === name)
        const leave = HR_TYPES.filter((t) => LEAVE.has(t))
          .map((t) => {
            const of = list.filter((r) => r.type === t)
            const h = of.reduce((s, r) => s + (r.hours ?? 0), 0)
            return of.length === 0 ? null : `${t} ${h > 0 ? `${trimNum(h)}h` : `${of.length}次`}`
          })
          .filter(Boolean)
        const leaveTotal = list.filter((r) => LEAVE.has(r.type)).reduce((s, r) => s + (r.hours ?? 0), 0)
        return (
          <div key={name} className="px-5 py-3">
            <p className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
              <span className="text-[14px] font-semibold text-[var(--color-ink)]">{name}</span>
              <span className="text-[12px] text-[var(--color-ink-3)]">全部月份 · {list.length} 条</span>
              <span className="text-[12.5px] text-[var(--color-ink-2)]">
                {leave.length > 0 ? `${leave.join(' · ')} · 请假共 ${trimNum(leaveTotal)}h` : '没有请假'}
              </span>
            </p>
            <div className="mt-1.5 flex flex-col">
              {list.map((r) => (
                <div key={r.id} className="grid grid-cols-[92px_64px_52px_minmax(0,1fr)] items-baseline gap-2 py-0.5 text-[12.5px]">
                  <span className="mono text-[var(--color-ink-3)]">{r.date}</span>
                  <span className={LEAVE.has(r.type) ? 'font-medium text-[var(--color-ink)]' : 'text-[var(--color-ink-2)]'}>{r.type}</span>
                  <span className="mono text-right text-[var(--color-ink-2)]">{r.hours ? `${trimNum(r.hours)}h` : ''}</span>
                  <span className="truncate text-[var(--color-ink-3)]">{r.note}</span>
                </div>
              ))}
            </div>
          </div>
        )
      })}
    </div>
  )
}
