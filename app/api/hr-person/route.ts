import { NextRequest } from 'next/server'
import { canSeeAllHr, canSeeHrRecord, canUseHr, currentUser } from '@/lib/auth'
import { getHrMonth, getHrMonths } from '@/lib/hr'
import { filerDeptOf } from '@/lib/hr-dept'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

// 按人查 —— 人事「考勤」上的搜索框: 输一个名字, 这个人所有月份的记录 (请假、
// 加班、迟到…) 一次列出来 (于海伟 2026-12-07: 根据人员可以查看该员工的请假
// 情况)。看得到谁跟页面上同一个口径: 看全厂的看全部, 别人看本部门和自己记的,
// 请假那几类再按 canSeeHrRecord 挡一遍。
export async function GET(request: NextRequest) {
  const user = await currentUser()
  if (!user || !canUseHr(user)) {
    return Response.json({ ok: false, error: 'unauthorized' }, { status: 401 })
  }
  const q = (new URL(request.url).searchParams.get('q') ?? '').trim().toLowerCase().slice(0, 20)
  if (!q) return Response.json({ ok: true, records: [] })
  const seeAll = canSeeAllHr(user)
  const myDept = seeAll ? '' : await filerDeptOf(user)
  const months = await getHrMonths()
  const all = (await Promise.all(months.map((m) => getHrMonth(m).catch(() => [])))).flat()
  const records = all
    .filter((r) => r.name.toLowerCase().includes(q))
    .filter((r) => seeAll || (r.dept ?? '商务') === myDept || r.by === user.name)
    .filter((r) => canSeeHrRecord(user, r))
    .sort((a, b) => b.date.localeCompare(a.date))
    .slice(0, 500)
  return Response.json({ ok: true, records }, { headers: { 'cache-control': 'no-store' } })
}
