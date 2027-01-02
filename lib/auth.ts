import 'server-only'
import { cache } from 'react'
import { redirect } from 'next/navigation'
import { HR_LEAVE_TYPES, type HrRecord, type Stage } from './data'
import { getUserById, isAdminUser } from './db'
import { readSession } from './session'

export type Role = 'commerce' | 'production'

export type AuthUser = {
  id: string
  name: string
  role: Role
  defaultStage?: Stage
  // 财务可见性 flag from users.is_finance (migration 0051). Gates the
  // 支出/月度 tabs — payroll amounts are sensitive, so ordinary 商务 keep
  // seeing 应收 only. Check via canSeeExpenses, never this flag directly
  // (the boss is granted in code even on a pre-migration DB).
  isFinance: boolean
  // 改一下 access (users.can_gai, migration 0095). Check via canGai, never this flag directly.
  canGai: boolean
}

// Wrapped in React `cache` so multiple component reads in the same render
// share one DB hit. The cookie is read inside, but the `cookies()` call is
// itself per-request so memoization is correct.
export const currentUser = cache(async (): Promise<AuthUser | null> => {
  const session = await readSession()
  if (!session) return null
  const user = await getUserById(session.sub)
  if (!user) return null
  if (!user.active) return null
  return {
    id: user.id,
    name: user.name,
    role: user.role,
    defaultStage: user.defaultStage,
    isFinance: user.isFinance,
    canGai: user.canGai,
  }
})

export async function requireUser(): Promise<AuthUser> {
  const u = await currentUser()
  if (!u) redirect('/login')
  return u
}

// Page guard for commerce-only routes. Production users would have already
// been redirected away by the proxy; this is defense in depth for the case
// where a request slips past (matcher gap, deep link from cache, etc).
export async function requireCommerce(): Promise<AuthUser> {
  const u = await requireUser()
  if (u.role !== 'commerce') {
    redirect(landingPathFor(u))
  }
  return u
}

// Minimal scope shape for dto.ts and the proxy. Anything that needs to make
// a "what can this user see" decision should take Scope, not Role — because
// 出货 (shipping) station heads run as production but need commerce-flavored
// visibility into customer data so they can print 出货单.
export type Scope = Pick<AuthUser, 'role' | 'defaultStage'>

export function canSeeMoney(s: Scope): boolean {
  return s.role === 'commerce'
}

// 支出台账 / 工资 / 月度现金流 — the boss, designated finance users, and a
// per-person allowlist. These pages carry every person's pay, so this is
// deliberately narrower than canSeeMoney (which every 商务 holds).
//
// 于海伟管厂里的人, 工资是他结的, 所以他有这一档 —— 但只在他自己的商务号上。
// 工程号 (u-mose92lt-a0cutz) 2026-09-18 收掉了: 那是个车间账号, 密码在车间
// 里传过, 钱不该挂在这种号上。同一个人, 看工资就用商务号登。
const EXPENSE_VIEWER_USER_IDS = new Set<string>([
  'u-ms45yjq9-2kbdi1', // 于海伟 — 商务号
])

// The 老板 bootstrap account qualifies unconditionally so a half-applied
// migration can never lock the boss out of his own books.
export function canSeeExpenses(u: AuthUser): boolean {
  if (isAdminUser(u.id) || EXPENSE_VIEWER_USER_IDS.has(u.id)) return true
  return u.role === 'commerce' && u.isFinance
}

// 应收单 / 应付单 —— 对账单的审批(客户)/确认(外协)、记回款/付款、删一笔、
// 作废。
//
// 看应收应付跟看记账是同一档 (每个商务)。动它是管钱那一档: 审批是把一方一个
// 月的账认下来, 从此这笔钱就是定数; 回款/付款是真进出了账的钱。所以跟 工资/
// 支出 同一批人 —— 老板、财务、于海伟 —— 直接沿用 canSeeExpenses, 不另开一
// 张名单。
export function canSettleAccounts(u: AuthUser): boolean {
  return canSeeExpenses(u)
}

// 对账单的确认 —— 客户对账单「审批」、外协对账单「确认」(于海伟 2026-11-02:
// 开放给所有商务和财务, 俞予悦、王雪梅、黄优兰香、商务004、商务005 都在里面)。
// 只是认下这一张纸; 记回款、付款、作废这些动钱的还是上面 canSettleAccounts。
export function canConfirmDuizhang(u: AuthUser): boolean {
  return u.role === 'commerce' || canSettleAccounts(u)
}

// 员工借款 —— 分两头, 跟事情本身走:
//
//   人事那头 (/hr 借款): 填申请、看批没批。人事是收申请的人, 所以跟「看全部
//     人事」同一档 (商务 + 采购人事) —— canApplyLoan。
//   财务那头 (/finance 借款): 批下来的才转过来, 放款、看还款。谁借了多少、
//     还了多少跟工资一样是个人的事, 所以是工资那一档 —— canSeeLoans。
//
// 审批多一条: 录申请的人不能批自己录的那一笔, 审批是第二双眼睛 —— 老板除外,
// 他就是最后拍板的人。放款、记还款跟收付款同一档 (canSettleAccounts)。
export function canApplyLoan(u: AuthUser): boolean {
  return canSeeAllHr(u)
}

// 工具领用 (人事 · 工具) —— 记领用、归还、离职扣款。跟借款申请同一档: 管全厂
// 人事的那批人 (商务 + 采购人事)。于海伟 2026-10-23。
export function canManageTools(u: AuthUser): boolean {
  return canSeeAllHr(u)
}

export function canSeeLoans(u: AuthUser): boolean {
  return canSeeExpenses(u)
}

export function canApproveLoan(u: AuthUser, appliedBy: string): boolean {
  if (!canSettleAccounts(u)) return false
  return isAdminUser(u.id) || u.name !== appliedBy
}

// 付款申请 —— 人事、商务要往外付一笔钱 (lib/pay-request)。于海伟 2026-10-16:
//
//   填: 人事那头跟借款同一批人 (canApplyLoan), 商务那头每个商务。
//   审核: 商务 黄优兰香 / 商务于海伟, 两个人里一个点了就行; 自己填的要让另一
//     个来审。
//   终审: 老板。批了就落一张应付单到 财务 · 应付。老板在审核那一步也能直接批。
//   看: 谁填的谁看。别人填的只有老板、财务、商务于海伟 (canSettleAccounts)
//     看得到 —— 于海伟 2026-10-16。黄优兰香是审核人, 要审就得看得到, 也算在
//     里面。
const PAY_REVIEWER_USER_IDS = new Set<string>([
  'u-mosdsv5z-pzalzv', // 黄优兰香
  'u-ms45yjq9-2kbdi1', // 商务于海伟
])

export function canFilePayRequest(u: AuthUser, dept: '人事' | '商务'): boolean {
  return dept === '人事' ? canApplyLoan(u) : u.role === 'commerce'
}

export function isPayReviewer(u: AuthUser): boolean {
  return PAY_REVIEWER_USER_IDS.has(u.id) || isAdminUser(u.id)
}

export function canReviewPayRequest(u: AuthUser, appliedBy: string): boolean {
  if (isAdminUser(u.id)) return true
  return PAY_REVIEWER_USER_IDS.has(u.id) && u.name !== appliedBy
}

export function canFinalApprovePayRequest(u: AuthUser): boolean {
  return isAdminUser(u.id)
}

/** 别人填的申请也看得到 (两头都看)。 */
export function canSeeOthersPayRequests(u: AuthUser): boolean {
  return isPayReviewer(u) || canSettleAccounts(u)
}

export function canSeePayRequest(u: AuthUser, r: { appliedBy: string }): boolean {
  return r.appliedBy === u.name || canSeeOthersPayRequests(u)
}

// 改一下 — the self-serve mirror + 上线. Granted by the boss per person in 管理员工;
// the boss himself always qualifies, even on a pre-migration DB.
export function canGai(u: AuthUser): boolean {
  return u.canGai || isAdminUser(u.id)
}

// ─── 人事 (请假 / 迟到 / 旷工 / 违纪 / 重大质量异常) ────────────────────────
//
// Three tiers, because the three questions are different:
//
//   填报 + 看本部门 — everyone who runs people. A 工段长 has to be able to
//     write down that his own man came in late, and to read his own 部门's
//     month; he must NOT be able to read another 工段's, because that is
//     somebody else's pay and somebody else's discipline.
//   看全部        — 商务 (the office runs payroll) and 采购站. The whole
//     factory in one table is a management view, not a working one.
//   改 / 删       — named people only, see HR_EDITOR_USER_IDS. A slip gets
//     corrected in place; a deleted 违纪 leaves no trace it ever happened.
//
// 部门 is the 工段 (商务 for office accounts) — this shop has no other notion
// of one, and the 工段 IS the team a person answers to.
export function hrDeptOf(s: Scope): string {
  return s.role === 'commerce' ? '商务' : (s.defaultStage ?? '未分部门')
}

// Anyone signed in may file — scoped to their own 部门 by hrDeptOf, so the
// blast radius of a floor account is its own team. Widen-then-scope rather
// than a per-person allowlist: the shop's managers are not enumerable in the
// user table (half the floor shares a station account), and a 工段长 who
// can't file is a 工段长 who keeps using paper.
export function canUseHr(_s: Scope): boolean {
  void _s
  return true
}

// 看全部 — every 部门 in one table. 商务 covers 老板 + 商务于海伟 + 人事;
// 采购站 is named because 采购 runs as production but sits in the office.
// 于海伟的工程号也看全厂 (于海伟 2026-11-04: 一次看到所有, 不用一个部门一个
// 部门换) —— 改 / 删人事记录的就是他, 本来就是看全部的那一档。
export function canSeeAllHr(s: Scope & { id?: string }): boolean {
  return (
    s.role === 'commerce' ||
    s.defaultStage === '采购' ||
    (s.id !== undefined && HR_EDITOR_USER_IDS.has(s.id))
  )
}

export async function requireHrUser(): Promise<AuthUser> {
  const u = await requireUser()
  if (!canUseHr(u)) redirect(landingPathFor(u))
  return u
}

// Who can 改 or 删 a 人事 record — the third tier described above, and one
// list for both because they answer the same question: who is trusted to
// reach back into a line that pay and discipline get argued from. Filing a
// line stays open to everybody; going back and altering one does not. Named
// people only, same as 零件行删除 and 订单删除.
//
// 改 exists because the common mistake is a slip, not a lie: 事假 tapped when
// it was 病假, 8 typed when it was 4. Before this the only fix was 删 + 重记,
// which meant the correction needed the heavier of the two permissions and
// silently moved the line's 记录人 to whoever fixed it.
const HR_EDITOR_USER_IDS = new Set<string>([
  'u-ms45yjq9-2kbdi1', // 商务于海伟
  'u-mose92lt-a0cutz', // 于海伟 — 工程号, 同一个人的另一个登录
])

export function canDeleteHrRecord(u: AuthUser): boolean {
  return HR_EDITOR_USER_IDS.has(u.id)
}

export function canEditHrRecord(u: AuthUser): boolean {
  return HR_EDITOR_USER_IDS.has(u.id)
}

// 考勤表 (导入打卡、改某人某天的时长) —— 于海伟 2026-10-07 开给人事: 打卡
// 表是人事从打卡机导出来的, 谁哪天漏打了卡也是人事先知道。只管考勤表这一
// 张, 人事记录的改 / 删还是上面那一档。
const ATTENDANCE_EDITOR_USER_IDS = new Set<string>([
  'u-mqoj62uq-olmh4c', // 采购人事
])

export function canEditAttendance(u: AuthUser): boolean {
  return canEditHrRecord(u) || ATTENDANCE_EDITOR_USER_IDS.has(u.id)
}

// 人事档案 (身份证、劳动合同、社保证明…) —— 于海伟 2026-10-29: 人事、他、老板
// 看得到, 也都能建档、传文件、办离职 (相关资料人事都可以上传, 离职人事办理);
// 删文件、删档案只有老板和他。
export function canEditHrArchive(u: AuthUser): boolean {
  return isAdminUser(u.id) || HR_EDITOR_USER_IDS.has(u.id)
}

export function canSeeHrArchive(u: AuthUser): boolean {
  return canEditHrArchive(u) || ATTENDANCE_EDITOR_USER_IDS.has(u.id)
}

/** 建档、传文件、点住宿、办离职 —— 看得到档案的人都行 (人事 + 老板 + 于海伟)。 */
export function canUploadHrArchive(u: AuthUser): boolean {
  return canSeeHrArchive(u)
}

export function canApplyForSeal(u: AuthUser): boolean {
  return u.role === 'commerce' || u.isFinance || u.id === 'u-mqoj62uq-olmh4c' ||
    (PART_ROW_CREATOR_USER_IDS.has(u.id) && u.id !== 'u-mounqsw2-5g86hh')
}

export function canApproveSeal(u: AuthUser): boolean {
  return u.id === 'u-mosdsv5z-pzalzv' // 黄优兰香
}

export function canSeeAllSealRequests(u: AuthUser): boolean {
  return isAdminUser(u.id) || u.id === 'u-ms45yjq9-2kbdi1' // 商务于海伟
}

// 请假 (事假 / 病假 / 工伤) —— 于海伟 2026-10-17: 谁填的谁看; 人事、老板看全部。
// 能改 / 删人事记录的 (于海伟) 也算一个, 看不到就没法改。别的几样 (加班、迟到
// ……) 照旧按部门看。
export function canSeeAllLeave(u: AuthUser): boolean {
  return (
    isAdminUser(u.id) || ATTENDANCE_EDITOR_USER_IDS.has(u.id) || canEditHrRecord(u)
  )
}

export function canSeeHrRecord(
  u: AuthUser,
  r: Pick<HrRecord, 'type' | 'by'>,
): boolean {
  if (!HR_LEAVE_TYPES.includes(r.type)) return true
  return canSeeAllLeave(u) || r.by === u.name
}

// 看考勤表 —— 于海伟 2026-10-07 定: 只有人事、财务、老板和他。每个人每天上
// 了几小时是记在人头上的, 跟工资一个性质, 所以是 能改考勤表的 + 工资那一档。
export function canSeeAttendance(u: AuthUser): boolean {
  return canEditAttendance(u) || canSeeExpenses(u)
}

// ─── 仓库 (出入库记录) ──────────────────────────────────────────────────
//
// 跟质量一个道理, 两档: 记一笔对全厂的账号开着 —— 东西是当场进出的, 让仓管
// 等一个有权限的人来代录, 就是让这笔账不存在。改已经记下的、删一笔是另一档:
// 库存是这些记录加出来的, 悄悄改一笔数, 库存就跟着错, 而且看不出是哪天错的。
//
// 今天跟质量是同一批人, 但分开写 —— 仓库的钥匙和质量的笔不是一回事, 哪天要
// 把仓管加进来, 改这一行就够了, 不会顺手动了质量。
const WAREHOUSE_EDITOR_USER_IDS = new Set<string>([
  'u-ms45yjq9-2kbdi1', // 商务于海伟
  'u-mose92lt-a0cutz', // 于海伟 — 工程号, 同一个人的另一个登录
  'u-mose0apu-9ugtd8', // 周江华 — 工程
  'u-mpc3rcje-6987yo', // 程江华 — 工程
  'u-mroawaab-g84mo6', // 彭炳才 — 工程
  'u-mose7y1k-r91xn7', // 涂明杰 — 工程
  'u-mose8blz-dnkt24', // 工程003
  'u-mose8mdn-c8m695', // 工程004
  // 质量的两位 — 老板 2026-09-15 开通。她们本来就在质量/检验工位上报工, 客
  // 诉和制程不良也是她们经手的, 只是以前填下去就改不动了 (处理方式、责任
  // 人、纠正预防措施常常是几天后才定下来的, 得能回头补)。
  'u-mpkkcscl-9aoza0', // 刘敏敏
  'u-mpkkghqt-p8qrvy', // 李佳怡
  // 采购人事 — 老板 2026-09-29 开通领料。料是这个账号买回来、发出去的, 领料
  // 那本账记错了得当场自己改。按名字写, 不靠"挂在采购工段"那一条 —— 账号挂
  // 在哪个工段在这个库里不作数 (见 零件行 那一段)。
  'u-mqoj62uq-olmh4c', // 采购人事
  'u-mounqsw2-5g86hh', // harry 2 (dev/test account)
])

// 采购 —— 老板 2026-09-29 开通。料是采购买回来、采购发出去的, 领料那本账天
// 然是他们的: 出库记错了数、领料人写错了名字, 得能当场改, 不能等别人来。按
// 采购站 (defaultStage === '采购') 给, 不是按名字 —— 跟采购审批、看全部人事
// 同一个口径, 以后新开的采购账号自动就有。
export function canEditWarehouse(u: AuthUser): boolean {
  return (
    WAREHOUSE_EDITOR_USER_IDS.has(u.id) ||
    isAdminUser(u.id) ||
    u.defaultStage === '采购'
  )
}

// ─── 工单导出 (看板右上角那个「导出」) ──────────────────────────────────
//
// 看板谁都看得见, 那是干活要用的; 导出是另一件事 —— 一次把屏幕上这一批工单
// 连着客户、交期、金额和每一道的进度整张带下来, 存成一个 .xlsx。文件一旦离
// 开这个系统就不再受它管了 (发到微信里、拷进 U 盘里), 所以带走这个动作是名
// 单制: 老板 + 于海伟 (他的商务号和工程号是同一个人)。
//
// 单张工单的「导出生产单」不在此列 —— 那是给车间的工艺流转单, 不带客户也不
// 带价格, 门槛照旧 (canExportProductionOrder: 商务 + 工程)。
const JOB_EXPORT_USER_IDS = new Set<string>([
  'u-ms45yjq9-2kbdi1', // 商务于海伟
  'u-mose92lt-a0cutz', // 于海伟 — 工程号, 同一个人的另一个登录
])

export function canExportJobs(u: AuthUser): boolean {
  return JOB_EXPORT_USER_IDS.has(u.id) || isAdminUser(u.id)
}

// 经手金额后面「按5%」那几个字 —— 只给老板和于海伟 (商务号、工程号)。金额
// 照旧谁该看谁看, 别人只是看不到是按几成算的 (于海伟 2026-11-05)。
export function canSeeHandledValue(u: AuthUser): boolean {
  return JOB_EXPORT_USER_IDS.has(u.id) || isAdminUser(u.id)
}

// 财务 · 食堂 (lib/canteen) —— 老板和于海伟看, 于海伟记 (于海伟 2026-12-04)。
export function canSeeCanteen(u: AuthUser): boolean {
  return JOB_EXPORT_USER_IDS.has(u.id) || isAdminUser(u.id)
}
export function canEditCanteen(u: AuthUser): boolean {
  return JOB_EXPORT_USER_IDS.has(u.id)
}

// 自己账号上的报工金额 (首页「今日产出」那张卡的「今日经手」) —— 车间账号一律
// 不显示, 只有名单上这几个看 (于海伟 2026-12-09: 所有人员账号上不体现经手金额,
// 除程江华、打磨喷涂、手工潘健)。件数照旧。按账号名里的字认 —— 车间好多账号的
// 工段登记的是「工程」, 按工段认会漏 (11-30 那一版就漏了塑料操机)。
const OWN_VALUE_NAMES: readonly string[] = ['程江华', '打磨喷', '潘健']
export function canSeeOwnHandledValue(u: AuthUser): boolean {
  if (u.role !== 'production' || canSeeHandledValue(u)) return true // 商务、老板、于海伟的工程号照看
  return OWN_VALUE_NAMES.some((n) => u.name.includes(n))
}

// 报表 (/report) 上的经手金额 —— 屏幕和导出。商务都看; 于海伟的工程号也看 (于
// 海伟 2026-11-06: 导出的报工汇总表没有金额)。订单金额照旧只给商务 (canSeeMoney)。
export function canSeeReportValue(u: AuthUser): boolean {
  return canSeeMoney(u) || canSeeHandledValue(u)
}

// ─── 已上传工单的工号 ──────────────────────────────────────────────────
//
// 上传之前 (收件箱那一版) 工号谁都能改 —— 收件箱就是干这个用的, AI 认错一个
// 号, 在那儿改完再确认导入。
//
// 上传之后不一样: 这个号是全厂认这批活的唯一凭据, 图纸、报工、质检、出货单、
// 对账单、车间墙上贴的那张生产单, 全写着它。改一个号, 前面记下的东西就一起
// 指不上, 还看不出是哪天变的。所以是名单制, 跟导出、删单同一个道理: 老板 +
// 于海伟 (他的商务号和工程号是同一个人)。别人在工单页上看到的就是一行字。
const JOB_NO_EDITOR_USER_IDS = new Set<string>([
  'u-ms45yjq9-2kbdi1', // 商务于海伟
  'u-mose92lt-a0cutz', // 于海伟 — 工程号, 同一个人的另一个登录
])

export function canRenameUploadedJob(u: AuthUser): boolean {
  return JOB_NO_EDITOR_USER_IDS.has(u.id) || isAdminUser(u.id)
}

// ─── 质量 (客诉异常 / 质量异常 / 制程不良) ──────────────────────────────
//
// 两档, 跟人事一个道理 —— 报和改不是一回事:
//
//   直报 — 有账号就能进、能记。质量问题是谁碰上谁知道: 客户打电话进来的那个
//     人、在工位上发现一批做坏了的那个人。让他等一个有权限的人来代录, 就是
//     让这条记录不存在。所以三张表对全厂的账号都开着, 空着的格子谁都能补
//     (处理方式 / 责任人 / 纠正预防措施 常常是几天后才定下来的)。
//   改 / 删 — 工程 + 商务于海伟。已经填下去的东西再动, 是另一件事: 责任、
//     损失金额、措施是拿来跟人算账和复盘的, 悄悄改一格没人看得见。
//
// 名单制而不是 defaultStage === '工程' —— 库里半个车间都被种在 工程 上 (见
// 上面 零件行 那一段), 按工段写等于把改的权限发给全厂。加人减人 = 改一行。
const QUALITY_EDITOR_USER_IDS = new Set<string>([
  'u-ms45yjq9-2kbdi1', // 商务于海伟
  'u-mose92lt-a0cutz', // 于海伟 — 工程号, 同一个人的另一个登录
  'u-mose0apu-9ugtd8', // 周江华 — 工程
  'u-mpc3rcje-6987yo', // 程江华 — 工程
  'u-mroawaab-g84mo6', // 彭炳才 — 工程
  'u-mose7y1k-r91xn7', // 涂明杰 — 工程
  'u-mose8blz-dnkt24', // 工程003
  'u-mose8mdn-c8m695', // 工程004
  // 质量的两位 — 老板 2026-09-15 开通。她们本来就在质量/检验工位上报工, 客
  // 诉和制程不良也是她们经手的, 只是以前填下去就改不动了 (处理方式、责任
  // 人、纠正预防措施常常是几天后才定下来的, 得能回头补)。
  'u-mpkkcscl-9aoza0', // 刘敏敏
  'u-mpkkghqt-p8qrvy', // 李佳怡
  'u-mounqsw2-5g86hh', // harry 2 (dev/test account)
])

export function canEditQuality(u: AuthUser): boolean {
  return QUALITY_EDITOR_USER_IDS.has(u.id) || isAdminUser(u.id)
}

// 责任人那几格 (制程不良的直接 / 间接责任、报废的责任部门 / 责任人、来料异常
// 和客诉的责任人) —— 于海伟 2026-11-02: 程江华、戴棵、潘健、范小唱 填过的也
// 能改。只开这几格, 原因、措施、金额照旧是上面那一档。按名字认 (跟工序权限
// 一样), 一个人换了 / 多开了账号也认得出。
const QUALITY_OWNER_EDITOR_NAMES = ['程江华', '戴棵', '潘健', '范小唱']

/** 质量各表里「责任」那几个字段的名字 —— 只改这些的时候放行。 */
export const QUALITY_OWNER_FIELDS = ['owner', 'coOwner', 'dept'] as const

export function canEditQualityOwner(u: AuthUser): boolean {
  return canEditQuality(u) || QUALITY_OWNER_EDITOR_NAMES.some((n) => u.name.includes(n))
}

/** 这一次改的全是责任那几格, 而且这个人能改责任 —— 不用只补空格。 */
export function ownerOnlyEdit(u: AuthUser, patch: Record<string, unknown>): boolean {
  const keys = Object.keys(patch).filter((k) => patch[k] !== undefined)
  return (
    keys.length > 0 &&
    keys.every((k) => (QUALITY_OWNER_FIELDS as readonly string[]).includes(k)) &&
    canEditQualityOwner(u)
  )
}

// 导出 = 改那一档, 不是看那一档。屏幕上一次看一个月, 导出是把整张表连着客户、
// 损失金额、责任人一起带出厂 —— 那是管理的动作, 跟"谁能动已经填下去的东西"
// 是同一个信任。
export async function requireQualityEditor(): Promise<AuthUser> {
  const u = await requireUser()
  if (canEditQuality(u)) return u
  redirect(landingPathFor(u))
}

// ─── 住宿登记 (谁住哪一间) ──────────────────────────────────────────────
//
// 宿舍是人事采购在管的 — 谁搬进来、谁换了房间, 她当天就知道, 所以填的是她
// (老板永远算一个)。看的人比填的人多一档: 老板、财务、于海伟 —— 住宿是记在
// 人头上的成本, 跟工资一起读才有意义, 所以直接沿用 canSeeExpenses 那一档,
// 不另开一个名单去维护。
const DORM_EDITOR_USER_IDS = new Set<string>([
  'u-mqoj62uq-olmh4c', // 采购人事
])

export function canEditDorm(u: AuthUser): boolean {
  return DORM_EDITOR_USER_IDS.has(u.id) || isAdminUser(u.id)
}

export function canSeeDorm(u: AuthUser): boolean {
  return canEditDorm(u) || canSeeExpenses(u)
}

// Page/export guard for the 支出/工资/月度 finance tabs. The grant is
// canSeeExpenses itself — role is not a second gate, or an allowlisted
// production account would be stopped here after being let through there.
// Anyone short of it lands back on the 订单 tab rather than an error page.
export async function requireFinance(): Promise<AuthUser> {
  const u = await requireUser()
  if (!canSeeExpenses(u)) redirect('/finance')
  return u
}

// Customer name, customerId, contractNo, batchNo — anything customer-facing
// that's needed to print 出货单 or look the order up by customer.
export function canSeeCustomerData(s: Scope): boolean {
  return s.role === 'commerce' || s.defaultStage === '出货'
}

// 改 / 删一张已开的出货单. The people who make them plus the 工程 head:
// a delivery note gets typed wrong at the loading dock, and whoever is holding
// the parts is the one who notices. Making them wait for somebody else to undo
// it is how a wrong 已交数量 survives to month-end reconciliation.
//
// A shipment that has been invoiced or paid against refuses to delete
// regardless of who asks (see deleteShipment) — that's an accounting fact, not
// a permission.
export function canEditShipment(s: Scope): boolean {
  return canSeeCustomerData(s) || canEditPartRoute(s)
}

// Outsource management — creating shipments, receiving parts back, printing
// 外协单. 商务 owns this end-to-end; 工程 head also runs it because in many
// shops the same person who plans the routing is the one who hands off
// parts to the vendor. Money on the page (block amounts, totals) follows
// canSeeMoney separately, so 工程 sees vendor + dates + members but not
// pricing unless the rest of the system grants it.
export function canManageOutsource(s: Scope): boolean {
  return s.role === 'commerce' || s.defaultStage === '工程'
}

// 转外协 (零件那一行, lib/outsource-transfer) —— 工程、商务、程江华 点; 点错了
// 取消只有于海伟和老板 (于海伟 2026-11-05)。
export function canTransferOutsource(u: AuthUser): boolean {
  return canManageOutsource(u) || u.id === 'u-mpc3rcje-6987yo' // 程江华
}

export function canCancelTransferOutsource(u: AuthUser): boolean {
  return (
    isAdminUser(u.id) ||
    u.id === 'u-ms45yjq9-2kbdi1' || // 商务于海伟
    u.id === 'u-mose92lt-a0cutz' // 于海伟 — 工程号
  )
}

// 外协的单价、金额 —— 只给商务和财务 (于海伟 2026-10-17)。工程管外协照样收发、
// 打单, 但看不到价钱; 车间挂在工程名下的账号也一样。
export function canSeeOutsourceMoney(u: AuthUser): boolean {
  return canSeeMoney(u) || canSeeExpenses(u)
}

// Vendor info, outsource block details — commerce + 工程 (the outsource
// managers). Production stations other than 工程 still get scrubbed vendor
// fields via dto.ts.
export function canSeeVendor(s: Scope): boolean {
  return canManageOutsource(s)
}

export function canEditJob(s: Scope): boolean {
  return s.role === 'commerce'
}

// 采购 审批 — clearing (or rejecting) the floor's 请购 requests. The office
// (商务) plus whoever mans the 采购 station itself. Every new buy is born
// 待审批, approvers' own included — approval is always a second pair of eyes.
export function canApproveProcurement(s: Scope): boolean {
  return s.role === 'commerce' || s.defaultStage === '采购'
}

// ─── 采购 · 删 ──────────────────────────────────────────────────────────
//
// 采购页上四个「删」: 删一条请购/采购、删物料库里的一个物料、删一条需求 (把
// 采购从这个零件的路线上摘掉)、删请购图片。四个以前的门都太松 —— 前两个是
// "有账号就行", 也就是全厂; 需求那个是 商务 + 工程, 而库里半个车间被种在
// 工程 上 (见 零件行 那一段), 等于也是全厂。
//
// 老板 2026-09-23 收掉: 采购里的删只留 商务于海伟 一个人。删掉一条请购, 这
// 笔要买的东西就从"还有什么没买"里消失了, 没人会发现少了一样, 直到车间等着
// 的料一直不来。记和改照旧对全厂开着 —— 东西是当场要买的, 让人等一个有权限
// 的人来代录, 就是让这笔账不存在 (跟仓库、质量同一个道理)。
//
// 工程点错了采购想撤: 到零件的工序选择器里把 采购 关掉 —— 那是改路线, 不是
// 删单子, 那一档照旧 (canEditPartRoute)。
const PROCUREMENT_DELETER_USER_IDS = new Set<string>([
  'u-ms45yjq9-2kbdi1', // 商务于海伟
])

export function canDeleteProcurement(u: AuthUser): boolean {
  return PROCUREMENT_DELETER_USER_IDS.has(u.id) || isAdminUser(u.id)
}

export async function requireProcurementDeleter(): Promise<AuthUser> {
  const u = await requireUser()
  if (canDeleteProcurement(u)) return u
  redirect(landingPathFor(u))
}

// Stage chips on import draft (商务) and job detail (工程) pages. 商务 owns
// the initial route; 工程 keeps editing rights post-import because they
// catch routing mistakes once the part actually hits the floor. Other
// production stations only see the chips read-only.
export function canEditPartRoute(s: Scope): boolean {
  return s.role === 'commerce' || s.defaultStage === '工程'
}

// 工程 sees the same holistic master view as 商务 minus customer/money,
// and edits the same non-commercial job/component fields commerce edits
// (product, jobNo, dueDate, qty, material, etc). Same scope as
// canEditPartRoute today; named separately so the UI/action gates read
// at the right level of intent.
export function canEditProductionFields(s: Scope): boolean {
  return canEditPartRoute(s)
}

// ─── 工程部沟通确认单 ──────────────────────────────────────────────────
//
// 跟客户把技术细节谈定的那张纸。工程和商务谈, 所以他们填; 可是**全厂都要看
// 得见** —— 喷涂那一栏写的"客户指定 RAL7016 · 膜厚 60μm", 喷漆房的人读不到
// 的话, 谈了等于没谈。凡是"谈好了但车间不知道"的事, 最后都变成返工。
export function canWriteCommSheet(s: Scope): boolean {
  return s.role === 'commerce' || s.defaultStage === '工程'
}

// ─── 编程 (图纸进来, 程序出去) ──────────────────────────────────────────
//
// 编程员打开系统, 在这之前只看得到工序格子和一张缩略图 —— 做程序要的东西
// (图纸、三维模型、材料、毛坯、装夹) 一样都读不到。所以这一档的规矩是反过来
// 定的: 图纸谁都能下载, 不按"钱"那一档挡 (编程员是生产账号, 一挡他就又看不
// 见图了)。能往上传的是下图纸的那几方。
export function canUploadDrawing(s: Scope): boolean {
  return (
    s.role === 'commerce' ||
    s.defaultStage === '工程' ||
    s.defaultStage === '编程'
  )
}

/** 程序单 — 程序是编程员出的, 工程和商务能代填 (人不在时单子不能卡死)。 */
export function canWriteNcProgram(s: Scope): boolean {
  return (
    s.role === 'commerce' ||
    s.defaultStage === '工程' ||
    s.defaultStage === '编程'
  )
}

// ─── 退货台 (一条退货从开单到再发货, 中间要过几个人的手) ─────────────────
//
// 退货是全厂唯一一条横跨四个部门的流水: 商务开单 → 工程出处理方案 → 质量查
// 原因 → 下发返工给生产 → 返工入库 → 商务再开一张出货单。所以门开给这四方,
// 但每一格字只有该签的人能签 —— 处理方案是工程的判断, 原因调查是质量的结论,
// 两个人的名字不该串。老板/商务永远算一档 (人不在的时候单子不能卡死)。
export function canSeeReturnsDesk(s: Scope): boolean {
  return (
    s.role === 'commerce' ||
    s.defaultStage === '工程' ||
    s.defaultStage === '质量'
  )
}

/** 处理方案 — 工程的判断 (这批件怎么救)。 */
export function canWriteReturnPlan(s: Scope): boolean {
  return s.role === 'commerce' || s.defaultStage === '工程'
}

/** 原因调查 — 质量的结论 (为什么会出, 以后怎么不再出)。 */
export function canWriteReturnCause(s: Scope): boolean {
  return s.role === 'commerce' || s.defaultStage === '质量'
}

/** 下发返工 / 确认入库 — 工程和商务, 跟开退货同一档。 */
export function canRunReturnRework(s: Scope): boolean {
  return canEditPartRoute(s)
}

export async function requireReturnsDesk(): Promise<AuthUser> {
  const u = await requireUser()
  if (canSeeReturnsDesk(u)) return u
  redirect(landingPathFor(u))
}

// 一键导出生产单 (.xlsx) — 商务 + 工程. The 生产单 is a shop-floor traveler,
// not a commercial document: it carries 单号/交期/备注/项目分组/跟单商务 and a
// 图号·材质·加工方式·工艺要求 part table with photos. No customer, no prices.
// 工程 already owns the fields it's built from (canEditProductionFields) and
// hands the printed sheet to the floor, so they get the export too.
export function canExportProductionOrder(s: Scope): boolean {
  return s.role === 'commerce' || s.defaultStage === '工程'
}

// Server-action guard for setPartRouteAction. Mirrors requireCommerce —
// throws via redirect when a non-editor tries to save.
export async function requirePartRouteEditor(): Promise<AuthUser> {
  const u = await requireUser()
  if (canEditPartRoute(u)) return u
  redirect(landingPathFor(u))
}

// Page guard for routes that the 出货 station head also needs (e.g. printing
// the customer-facing 出货单). Production users at other stations get bounced.
export async function requireCommerceOrShipping(): Promise<AuthUser> {
  const u = await requireUser()
  if (u.role === 'commerce') return u
  if (u.defaultStage === '出货') return u
  redirect(landingPathFor(u))
}

// Page + action guard for the 外协 surface — 商务 and 工程 both qualify.
// Mirrors requireCommerce but allows the 工程 head, who in this shop runs
// the vendor handoff alongside commerce.
export async function requireOutsourceManager(): Promise<AuthUser> {
  const u = await requireUser()
  if (canManageOutsource(u)) return u
  redirect(landingPathFor(u))
}

// /pulse (现场) view — 商务 + 工程 both qualify. The 工程 head runs the
// floor and needs the same factory-wide pulse view commerce uses (where is
// work piling up? what just moved?). Money columns on the page itself
// still follow canSeeMoney separately, so 工程 sees jobs/parts counts and
// the activity feed but no ¥ values.
export function canSeeFactoryPulse(s: Scope): boolean {
  return s.role === 'commerce' || s.defaultStage === '工程'
}

// 计划 (/plan) —— 于海伟 2026-11-29: 所有账号都开通, 车间每个账号都能看、能
// 填 (以前是商务、工程加编程的程江华)。登录了就行。
export function canEditPlan(_u: AuthUser): boolean {
  return true
}

export async function requirePulseViewer(): Promise<AuthUser> {
  const u = await requireUser()
  if (canSeeFactoryPulse(u)) return u
  redirect(landingPathFor(u))
}

// Route guard for the 生产单 .xlsx download. Mirrors requireCommerce but
// lets the 工程 head through — see canExportProductionOrder.
export async function requireProductionOrderExporter(): Promise<AuthUser> {
  const u = await requireUser()
  if (canExportProductionOrder(u)) return u
  redirect(landingPathFor(u))
}

// 笔记 —— 于海伟 2026-11-29: 所有账号都开通。笔记是各记各的, 谁也看不到别人
// 的, 所以开给谁都不漏东西。登录了就行。
export function canUseNotes(_s: Scope & { name?: string }): boolean {
  return true
}

export async function requireNotesUser(): Promise<AuthUser> {
  const u = await requireUser()
  if (canUseNotes(u)) return u
  redirect(landingPathFor(u))
}

// ─── 零件行 权限 (adding / deleting rows on a job's 零件进度 sheet) ───────────
//
// These two capabilities are PER-PERSON allowlists, not role/stage rules, and
// that is deliberate. `defaultStage` is not trustworthy as an org chart on this
// DB: the seed parked most production accounts at 工程, so 车工徐兴旺, 质量倪伟群,
// 手工001潘健, 打磨喷漆, 批量组001夏, 塑料操机001吴亦能 … all read as "工程" today.
// A rule of the form `role === 'commerce' || defaultStage === '工程'` therefore
// hands the sheet's structure to half the shop floor.
//
// The alternative — repointing those accounts' default_stage at their real
// station — would silently change what stages they may 报工 on (requireOwnStage
// reads the same field) and where they land after login. That is a much larger,
// riskier change than the one being asked for, so the stage data is left exactly
// as it is and the row capability is expressed here instead.
//
// Granting or revoking someone = one line in the set below. Names are kept in
// the comments because ids are unreadable; the id is what's authoritative.

// Who can ADD a 零件 row (the + on a row's separator line, 添加零件, and the
// same gestures on the import draft): the whole 商务 office, plus the actual
// 工程 team by name.
const PART_ROW_CREATOR_USER_IDS = new Set<string>([
  'u-mose92lt-a0cutz', // 于海伟 — 工程
  'u-mose0apu-9ugtd8', // 周江华 — 工程
  'u-mpc3rcje-6987yo', // 程江华 — 工程
  'u-mroawaab-g84mo6', // 彭炳才 — 工程
  'u-mose7y1k-r91xn7', // 涂明杰 — 工程
  'u-mose8blz-dnkt24', // 工程003
  'u-mose8mdn-c8m695', // 工程004
  'u-mounqsw2-5g86hh', // harry 2 — 工程 (dev/test account)
])

export function canCreatePartRow(u: AuthUser): boolean {
  return u.role === 'commerce' || PART_ROW_CREATOR_USER_IDS.has(u.id)
}

// Who can DELETE a 零件 row. Strictly narrower than adding: an extra row is a
// visible mistake anyone can see and remove, a deleted row takes its 报工
// history with it and nobody notices until the part is missing at 出货. Named
// people only — 于海伟 (both his accounts), 黄优兰香, 老板, Harry.
const PART_ROW_DELETER_USER_IDS = new Set<string>([
  'u-mose92lt-a0cutz', // 于海伟 — 工程
  'u-ms45yjq9-2kbdi1', // 商务于海伟 — 他的商务号
  'u-mosdsv5z-pzalzv', // 黄优兰香
  'u-bootstrap-commerce', // 老板
  'u-mosbgpwr-pczcze', // Harry
  'u-mounqsw2-5g86hh', // harry 2 (dev/test account)
])

export function canDeletePartRow(u: AuthUser): boolean {
  return PART_ROW_DELETER_USER_IDS.has(u.id)
}

// Who can DELETE a 工单 (the × in the 导入收件箱 and the 丢弃 on a 工号-conflict
// import). The whole 商务 office has always had it; 工程 gets it by name only.
// Named rather than by defaultStage because ~15 floor accounts (车工/质量/手工/
// 打磨/操机) are parked at default_stage=工程 — the same trap canCreatePartRow
// was built to dodge — and they can all reach /import.
//
// Note this is only half the rule: deleteJobAction also refuses any job at
// status='ready'. A confirmed 单号 carries production history and is never
// deletable by anyone; delete exists to clean up drafts and failed parses.
const JOB_DELETER_USER_IDS = new Set<string>([
  'u-mose92lt-a0cutz', // 于海伟 — 工程 (his 商务号 qualifies via role)
  'u-mounqsw2-5g86hh', // harry 2 (dev/test account)
])

export function canDeleteJob(u: AuthUser): boolean {
  return u.role === 'commerce' || JOB_DELETER_USER_IDS.has(u.id)
}

// Server-action guard for deleteJobAction. Mirrors requireCommerce — the
// client shows a 权限 popover before it ever gets here, so reaching this
// redirect means the button was bypassed.
export async function requireJobDeleter(): Promise<AuthUser> {
  const u = await requireUser()
  if (canDeleteJob(u)) return u
  redirect(landingPathFor(u))
}

// Who can DELETE a CONFIRMED 工单 — the 删除 on the job page, which takes the
// whole order down regardless of status: parts, 报工 history, 出货记录 and the
// board row all cascade with it (0001_init FK graph). Deliberately narrower
// than canDeleteJob (draft cleanup, whole 商务 office): this is the only
// irreversible gesture in the product, so it's named people, not a role.
const ORDER_DELETER_USER_IDS = new Set<string>([
  'u-bootstrap-commerce', // 老板
  'u-mosbgpwr-pczcze', // Harry
  'u-mosdsv5z-pzalzv', // 黄优兰香
  'u-mose92lt-a0cutz', // 于海伟 — 工程号
  'u-ms45yjq9-2kbdi1', // 商务于海伟 — 他的商务号
  'u-mounqsw2-5g86hh', // harry 2 (dev/test account)
])

export function canDeleteOrder(u: AuthUser): boolean {
  return ORDER_DELETER_USER_IDS.has(u.id)
}

// 撤销一个已经报完的工序 — 名单制, 跟 零件行删除 / 订单删除 同一个道理。
//
// 开始点错了当场撤是一回事 (谁能点这道就能撤自己刚点下去的 ▶, 见
// undoStageStart); 把一道"已完成"退回去是另一回事 —— 完成时间和经手人是工资、
// 交期、产能全都在读的数, 一个人默默退掉三天前的完成, 没人会发现。
//
// 检验 / 质量 那两道不在此列: 那里的 ✓ 是判定 (OK), 撤销判定属于质量流程,
// 检验员判错了必须能当场改, 见 /api/mutate 的 undoStage。
const STAGE_UNDO_USER_IDS = new Set<string>([
  'u-ms45yjq9-2kbdi1', // 商务于海伟
  'u-mose92lt-a0cutz', // 于海伟 — 工程号
])

export function canUndoFinishedStage(u: AuthUser): boolean {
  return STAGE_UNDO_USER_IDS.has(u.id) || isAdminUser(u.id)
}

// 报工统计上改错 —— 一条报工记错了人、报错了: 在 /report 明细里直接删、直接
// 改。只开商务于海伟。删一条完成会把那一道退回进行中, 板子上跟着变。
const REPORT_FIXER_USER_IDS = new Set<string>([
  'u-ms45yjq9-2kbdi1', // 商务于海伟
])

export function canFixReport(u: AuthUser): boolean {
  return REPORT_FIXER_USER_IDS.has(u.id)
}

// ─── 报工 工段范围 (which stage cells a user may CLICK) ──────────────────────
//
// The boss reads money out of stage progress now, so a tap on someone else's
// station is no longer harmless noise — it corrupts the measurement. Every
// stage write (start/finish/undo/数量/检验/移交 — /api/mutate and the server
// actions alike) goes through canClickStage; the client shows a denial popup
// before the request even fires (app/_stage_scope.tsx).
//
// PER-PERSON map, same pattern (and same reason) as the part-row allowlists
// below: default_stage is NOT an org chart — the seed parked most of the
// floor at 工程, and repointing it would silently move logins and 报工
// attribution. The stage data stays exactly as-is; scope lives here.
//
// Derived 2026-08-15 from the boss's ERP permission matrix (✓ = operate,
// 查看 = read-only) cross-checked against 45 days of real taps in
// worker_stage_events, so nobody's actual recorded work went dark.
// Grant/revoke = edit one line.

export type StageScope = 'all' | readonly Stage[]

// 商务 office pattern: floor stages are 查看-only; they operate the
// commercial tail of the route. (外协 is its own surface, gated separately
// by canManageOutsource.)
const COMMERCE_STAGE_SCOPE: readonly Stage[] = ['采购', '表处', '出货']

// 后道三道 — 打磨 → 喷漆 → 丝印 是同一批人接着做的一条线，所以打磨账号报这
// 三个。手工 和 表处 不在里面：手工是另一个工位，表处是外协出去做的，都不该
// 从这个账号上报。(喷涂 = 喷漆，厂里两种叫法，系统里只有 喷漆 这一个工段。)
const FINISHING_STAGE_SCOPE: readonly Stage[] = ['打磨', '喷漆', '丝印']

// 质量那三道 — 检验 · 质量 · 出货。检验和质量是判定 (一进一出两道关), 出货
// 是发货前最后一眼, 厂里一直是质量的人在按。表处不在里面: 那一道是外协出去
// 做的, 回厂归外协那条线收。
const QUALITY_STAGE_SCOPE: readonly Stage[] = ['检验', '质量', '出货']

const STAGE_SCOPE_BY_USER_ID: Record<string, StageScope> = {
  // — full access —
  'u-bootstrap-commerce': 'all', // 老板
  'u-mosbgpwr-pczcze': 'all', // Harry
  'u-mounqsw2-5g86hh': 'all', // harry 2 (dev/test)
  'u-ms45yjq9-2kbdi1': 'all', // 商务于海伟
  'u-mosdsv5z-pzalzv': 'all', // 黄优兰香 — boss's explicit grant
  // — 工程 (the real team) — routing owners act anywhere —
  'u-mose92lt-a0cutz': 'all', // 于海伟
  'u-mose0apu-9ugtd8': 'all', // 周江华
  'u-mpc3rcje-6987yo': ['编程', '操机'], // 程江华 — 于海伟 2026-10-15: 只报编程、操机
  'u-mroawaab-g84mo6': 'all', // 彭炳才
  'u-mose7y1k-r91xn7': 'all', // 涂明杰
  'u-mose8blz-dnkt24': 'all', // 工程003
  'u-mose8mdn-c8m695': 'all', // 工程004
  // — 商务 —
  'u-mose9jng-o2g5ux': COMMERCE_STAGE_SCOPE, // 王雪梅
  'u-mp0s2vcp-1n0j4g': COMMERCE_STAGE_SCOPE, // 俞予悦
  'u-mosebiu8-81wy27': COMMERCE_STAGE_SCOPE, // 商务002
  'u-mose9xll-rtkinm': COMMERCE_STAGE_SCOPE, // 商务003
  'u-mosea6fl-p7zplz': COMMERCE_STAGE_SCOPE, // 商务004
  'u-moseby56-6vvs6y': COMMERCE_STAGE_SCOPE, // 商务005
  'u-mpvyxug7-9qo3hr': [], // 费会计 — reads the books, never taps a stage
  // — floor (most were seed-parked at default_stage=工程; this map is truth) —
  'u-mpkp07b5-fo939e': ['操机'], // 塑料操机001吴亦能
  'u-mpdgnrqb-66dbhr': ['操机'], // 塑料操机002罗杰
  'u-mpdgme24-aqp6cm': ['操机'], // 金属操机001高发祥
  'u-mpdgmq1d-q1celf': ['操机'], // 金属操机002小伍
  // 车铣只给两个车工 (于海伟 2026-10-15)。
  'u-mpdgklfi-3r0tfm': ['编程', '操机', '车铣'], // 车工李元发 — 车工 run both per ERP matrix
  'u-mpdgkaii-we81gu': ['编程', '操机', '车铣'], // 车工徐兴旺
  'u-mpdgg8zl-6vavvt': ['编程', '操机'], // 编程001高浩灿
  'u-mpdgirjs-facsb5': ['编程', '操机'], // 编程002李军军
  'u-mpdgj774-wnwgsf': ['编程', '操机'], // 编程003吴润静
  'u-mpdgjdiu-lq2hso': ['编程', '操机'], // 编程004毛伟超
  'u-mpdgjma9-lgyznp': ['编程', '操机'], // 编程005戴棵
  'u-mpdgjtj2-nzx055': ['编程', '操机'], // 编程006宋跃文
  'u-mpdg0tcr-beaxrv': ['手工', '打磨'], // 手工001潘健 — 299 real 打磨 taps/45d
  // 打磨喷漆 — 老板 2026-09-17 定的三道：打磨 · 喷漆 · 丝印。
  //
  // 后道那条线本来就是这批人接着做的。质量去掉了：自检归自检，判定那一道是
  // 质量的人签的字，不该从后道账号上按下去。手工 和 表处 更早就去掉了：手工
  // 是别人的工位，表处是外协出去做的，从这个账号上报会把工时和进度记到错的
  // 地方。
  'u-mpdgdq8f-fn7k40': FINISHING_STAGE_SCOPE, // 打磨喷漆
  'u-mpdg1xc0-w221oi': ['手工', '打磨', '喷漆'], // 批量组001夏
  'u-mpdgqdy0-twnhmy': QUALITY_STAGE_SCOPE, // 质量周中华 — de facto shipper (2,105 出货 taps/45d)
  // 质量倪伟群 — 老板 2026-09-17 收到三道: 检验 · 质量 · 出货。表处去掉了
  // (那一道是外协出去做的, 回厂该由外协那条线收)。跟周中华同一份。
  'u-mpdgra00-srf0qm': QUALITY_STAGE_SCOPE, // 质量倪伟群
  'u-mpkkcscl-9aoza0': ['质量', '检验'], // 刘敏敏
  'u-mpkkghqt-p8qrvy': ['质量', '检验'], // 李佳怡
  'u-mqoj62uq-olmh4c': ['采购'], // 采购人事
}

// Accounts created after this map was written (new hires) fall back to the
// closest sane rule until someone adds them above: 商务 → the commercial
// tail, 工程 → everywhere, 打磨 → the three finishing stations it works as
// one, other production → their own station only.
function fallbackStageScope(u: AuthUser): StageScope {
  if (u.role === 'commerce') return COMMERCE_STAGE_SCOPE
  if (u.defaultStage === '工程') return 'all'
  if (u.defaultStage === '打磨') return FINISHING_STAGE_SCOPE
  return u.defaultStage ? [u.defaultStage] : []
}

// 按人名定的 —— 一个人换了 / 多开了账号也认得出。程江华只报编程、操机 (于海伟
// 2026-10-15), 不管他登的是哪个号。彭春琴、杨正海、左爽跟质检的人同一份
// (于海伟 2026-10-16)。
const STAGE_SCOPE_BY_NAME: [string, StageScope][] = [
  ['临时工', ['打磨']],
  ['程江华', ['编程', '操机']],
  ['彭春琴', QUALITY_STAGE_SCOPE],
  ['杨正海', QUALITY_STAGE_SCOPE],
  ['左爽', QUALITY_STAGE_SCOPE],
]

export function stageScopeFor(u: AuthUser): StageScope {
  if (isAdminUser(u.id)) return 'all'
  const byName = STAGE_SCOPE_BY_NAME.find(([n]) => u.name.includes(n))
  if (byName) return byName[1]
  return STAGE_SCOPE_BY_USER_ID[u.id] ?? fallbackStageScope(u)
}

export function canClickStage(u: AuthUser, stage: Stage): boolean {
  const scope = stageScopeFor(u)
  return scope === 'all' || scope.includes(stage)
}

// 报工 viewers: every 商务, PLUS a hand-picked allowlist of production users the
// boss has explicitly granted the per-person scoreboard. Kept as an id set (not
// a role/stage) precisely because the grant is per-person — e.g. 于海伟 sees 报工
// while the rest of 工程 does not. Add ids here to grant more.
const REPORT_VIEWER_USER_IDS = new Set<string>([
  'u-mose92lt-a0cutz', // 于海伟 (production / 工程)
])

// Can this user see the 报工 scoreboard + its export? Drives both the page/API
// guards and whether the 报工 nav tab is rendered for them.
export function canSeeReport(u: AuthUser): boolean {
  return u.role === 'commerce' || REPORT_VIEWER_USER_IDS.has(u.id)
}

// 财务·订单 viewers: every 商务, plus a per-person allowlist. Same shape as
// REPORT_VIEWER_USER_IDS and for the same reason — the grant is by name, not
// by stage. A production grantee sees the 订单 tab on /finance — 记账/看钱
// stay commerce-wide and 支出/工资/月度 go by canSeeExpenses; the page
// enforces both separately.
//
// 现在是空的。于海伟的工程号 2026-09-18 收掉了 (跟支出那一档同一个理由: 车
// 间账号不挂钱), 他的商务号本来就凭 role 进。要给谁 = 加一行。
const ORDER_LEDGER_VIEWER_USER_IDS = new Set<string>([])

export function canSeeOrderLedger(u: AuthUser): boolean {
  // canSeeExpenses implies this one: /finance's door is the 订单 grant, and
  // somebody trusted with every person's pay must not be stopped at it.
  return (
    u.role === 'commerce' ||
    ORDER_LEDGER_VIEWER_USER_IDS.has(u.id) ||
    canSeeExpenses(u)
  )
}

// Page guard for /finance now that it is no longer commerce-only: 商务 in
// full, allowlisted production users for the 订单 tab. Everyone else bounces
// to their landing page.
export async function requireOrderLedgerViewer(): Promise<AuthUser> {
  const u = await requireUser()
  if (canSeeOrderLedger(u)) return u
  redirect(landingPathFor(u))
}

// 报工 viewer gate. 商务 always; specific granted production users (see
// REPORT_VIEWER_USER_IDS) too. Everyone else bounces to their landing page on a
// direct URL hit.
export async function requireReportViewer(): Promise<AuthUser> {
  const u = await requireUser()
  if (canSeeReport(u)) return u
  redirect(landingPathFor(u))
}

export function landingPathFor(user: AuthUser): string {
  if (user.role === 'commerce') return '/'
  // 工程 head sees the same holistic master view as commerce by default —
  // no auto-applied station filter. They can still drill into ?stage=X
  // explicitly via the master grid headers.
  if (user.defaultStage === '工程') return '/'
  // A 采购 account's station IS the procurement ledger, not a board filter.
  if (user.defaultStage === '采购') return '/procurement'
  return user.defaultStage
    ? `/?stage=${encodeURIComponent(user.defaultStage)}`
    : '/'
}

// ─── 管账号 (管理员工: 建号 · 改名 · 停用 · 重置 PIN · 删号) ──────────────
//
// 这张表以前的门是 role === 'commerce' —— 办公室每一个商务号都能进去重置任
// 何人的 PIN、删任何人的账号, 只是没人知道路怎么走 (登录页那个入口另有一道
// 老板 PIN)。没人走过的后门还是后门。
//
// 管账号是管人那一档, 不是"在办公室上班"那一档。所以收成名单: 老板, 加于海
// 伟 —— 厂里管人、管工资、管纪律的那个人 (人事改删、工资、撤销完成都已经是
// 他, 见上面几张名单)。
//
// 只给他的商务号。工程号是车间账号, 密码在车间里传过 —— 钱和账号都不挂在那
// 种号上 (同一天收掉的还有它的财务, 见 EXPENSE_VIEWER_USER_IDS)。加人减人 =
// 改一行。
const USER_MANAGER_USER_IDS = new Set<string>([
  'u-ms45yjq9-2kbdi1', // 商务于海伟
])

// 按 id 判断 —— 登录页那一步还没有 session, 手上只有点中的那张牌。
export function canManageUsersById(id: string): boolean {
  return isAdminUser(id) || USER_MANAGER_USER_IDS.has(id)
}

export function canManageUsers(u: AuthUser): boolean {
  return canManageUsersById(u.id)
}

export async function requireUserManager(): Promise<AuthUser> {
  const u = await requireUser()
  if (canManageUsers(u)) return u
  redirect(landingPathFor(u))
}

// ─── 权限一览 (管理员工 → 每个账号能干什么) ──────────────────────────────
//
// 上面几十条规则是散的 —— 有的看角色, 有的看工段, 有的是一张写死的名单。
// 管人的人要调权限, 得先看得见现在是什么样。这里把一个账号的所有权限摊成
// 一张只读的单子, 按「报工 / 看 / 改 / 删」四栏, 全是人话。
//
// 只读: 加一条权限还是改上面那些名单, 这里只负责照实说。新加一条 can* 的
// 时候顺手在下面补一行, 否则这张单子就开始骗人了。
export type PermissionDigest = {
  /** 报工范围 — 已经写成人话 (全部工段 / 检验·质量·出货 / 不报工) */
  stages: string
  see: string[]
  edit: string[]
  remove: string[]
}

function pick(entries: [boolean, string][]): string[] {
  return entries.filter(([on]) => on).map(([, label]) => label)
}

export function permissionDigest(u: AuthUser): PermissionDigest {
  const scope = stageScopeFor(u)
  const stages =
    scope === 'all' ? '全部工段' : scope.length === 0 ? '不报工' : scope.join('·')

  return {
    stages,
    see: pick([
      [canSeeMoney(u), '钱·单价'],
      [canSeeExpenses(u), '工资·支出'],
      [canSeeOrderLedger(u), '财务·订单'],
      [canSeeReport(u), '报工看板'],
      [canSeeCustomerData(u), '客户资料'],
      [canSeeVendor(u), '供应商'],
      [canSeeFactoryPulse(u), '现场'],
      [canSeeAllHr(u), '人事·全厂'],
      [canSeeDorm(u), '住宿'],
    ]),
    edit: pick([
      [canEditJob(u), '建单·改单'],
      [canEditPartRoute(u), '工序路线'],
      [canCreatePartRow(u), '加零件行'],
      [canRenameUploadedJob(u), '改工号'],
      [canManageOutsource(u), '外协'],
      [canApproveProcurement(u), '采购审批'],
      [canEditShipment(u), '出货单'],
      [canSeeReturnsDesk(u), '退货台'],
      [canWriteCommSheet(u), '沟通单'],
      [canUploadDrawing(u), '传图纸'],
      [canWriteNcProgram(u), '程序单'],
      [canEditHrRecord(u), '人事·改'],
      [canEditWarehouse(u), '仓库·改'],
      [canEditQuality(u), '质量·改'],
      [canEditDorm(u), '住宿·改'],
      [canUseNotes(u), '笔记'],
      [canExportJobs(u), '导出工单'],
      [canExportProductionOrder(u), '导出生产单'],
      [canApplyLoan(u), '填借款申请'],
      [canSettleAccounts(u), '审批对账·借款·记收付款'],
      [canGai(u), '改一下'],
      [canManageUsers(u), '管账号'],
    ]),
    remove: pick([
      [canUndoFinishedStage(u), '撤销已完成'],
      [canFixReport(u), '改·删报工记录'],
      [canDeletePartRow(u), '删零件行'],
      [canDeleteJob(u), '删草稿单'],
      [canDeleteOrder(u), '删订单'],
      [canDeleteHrRecord(u), '删人事记录'],
      [canDeleteProcurement(u), '删采购'],
    ]),
  }
}
