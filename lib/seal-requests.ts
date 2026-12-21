import 'server-only'
import { hkdfSync } from 'node:crypto'
import { CompactEncrypt, compactDecrypt } from 'jose'
import { canApplyForSeal, canApproveSeal, canSeeAllSealRequests, type AuthUser } from './auth'
import { supabase, STORAGE_BUCKET } from './supabase'
import { nowStampShanghai } from './today'

const directory = 'hr/seal-requests'
const uuid = '[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}'
const requestIdPattern = new RegExp(`^${uuid}$`)
const recordKeyPattern = new RegExp(`^([a-z0-9-]+)_${uuid}$`)

type Application = {
  applicant: string
  appliedAt: string
  sealUser?: string
  sealDepartment?: string
  purpose: string
  useAt: string
  expectedReturnAt: string
}
type Decision = { approved: boolean; by: string; at: string }
type SealReturn = { by: string; at: string }
type Parts = { application: Application; decision: Decision; return: SealReturn }

export type SealRequest = Application & {
  key: string
  decision?: Decision
  returned?: SealReturn
  canReview: boolean
  canReturn: boolean
}

// 共用上传桶有公开下载入口，用印内容只在服务端解密。
function storageKey() {
  const credential = process.env.SUPABASE_SERVICE_ROLE_KEY
  if (!credential) throw new Error('用印记录暂时无法读取')
  return new Uint8Array(hkdfSync('sha256', credential, '', 'yuenong/hr/seal-requests/v1', 32))
}

function filename(key: string, part: keyof Parts) {
  return `${key}.${part}.json`
}

async function listNames(search?: string): Promise<Set<string>> {
  const names = new Set<string>()
  const limit = 100
  for (let offset = 0; ; offset += limit) {
    const { data, error } = await supabase.storage.from(STORAGE_BUCKET).list(directory, {
      offset, limit, search, sortBy: { column: 'name', order: 'asc' },
    })
    if (error) throw error
    for (const file of data) names.add(file.name)
    if (data.length < limit) return names
  }
}

async function readPart<K extends keyof Parts>(key: string, part: K): Promise<Parts[K]> {
  const path = `${directory}/${filename(key, part)}`
  const { data, error } = await supabase.storage.from(STORAGE_BUCKET).download(path)
  if (error) throw error
  const { plaintext, protectedHeader } = await compactDecrypt(JSON.parse(await data.text()), storageKey(), {
    keyManagementAlgorithms: ['dir'], contentEncryptionAlgorithms: ['A256GCM'],
  })
  if (protectedHeader.kid !== path) throw new Error('用印记录校验失败')
  return JSON.parse(Buffer.from(plaintext).toString('utf8')) as Parts[K]
}

// 每笔申请、审批、归还各写一次，预览和正式站同时操作也互不覆盖。
async function writePart<K extends keyof Parts>(key: string, part: K, entry: Parts[K]) {
  const name = filename(key, part)
  const path = `${directory}/${name}`
  const encrypted = await new CompactEncrypt(Buffer.from(JSON.stringify(entry), 'utf8'))
    .setProtectedHeader({ alg: 'dir', enc: 'A256GCM', kid: path })
    .encrypt(storageKey())
  const { error } = await supabase.storage.from(STORAGE_BUCKET).upload(path, JSON.stringify(encrypted), {
    contentType: 'application/json', upsert: false,
  })
  if (!error) return true
  if ((await listNames(name)).has(name)) return false
  throw error
}

async function loadRequest(key: string, names: Set<string>, user: AuthUser): Promise<SealRequest> {
  const [application, decision, returned] = await Promise.all([
    readPart(key, 'application'),
    names.has(filename(key, 'decision')) ? readPart(key, 'decision') : undefined,
    names.has(filename(key, 'return')) ? readPart(key, 'return') : undefined,
  ])
  const isOwner = key.startsWith(`${user.id}_`)
  const canReview = canApproveSeal(user) && !decision
  const canReturn = (isOwner || canApproveSeal(user)) && decision?.approved === true && !returned
  return { key, ...application, decision, returned, canReview, canReturn }
}

export async function getSealRequests(user: AuthUser): Promise<SealRequest[]> {
  const seeAll = canSeeAllSealRequests(user)
  const approver = canApproveSeal(user)
  if (!seeAll && !approver && !canApplyForSeal(user)) return []
  const names = await listNames(seeAll || approver ? undefined : `${user.id}_`)
  const suffix = '.application.json'
  const keys = [...names].filter((name) => name.endsWith(suffix)).map((name) => name.slice(0, -suffix.length))
    .filter((key) => {
      if (!recordKeyPattern.test(key)) return false
      if (seeAll || key.startsWith(`${user.id}_`)) return true
      return approver && !names.has(filename(key, 'return'))
    })
  const result: SealRequest[] = []
  for (let offset = 0; offset < keys.length; offset += 20) {
    const batch = await Promise.all(keys.slice(offset, offset + 20).map((key) => loadRequest(key, names, user)))
    result.push(...batch.filter((request) => seeAll || request.key.startsWith(`${user.id}_`) || request.canReview || request.canReturn))
  }
  return result.sort((a, b) => Number(b.canReview) - Number(a.canReview) || b.appliedAt.localeCompare(a.appliedAt))
}

function localMinute(value: FormDataEntryValue | null): string | null {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value)) return null
  const time = new Date(`${value}:00Z`)
  if (!Number.isFinite(time.getTime()) || time.toISOString().slice(0, 16) !== value) return null
  return value.replace('T', ' ')
}

export async function submitSealRequest(user: AuthUser, form: FormData): Promise<string | null> {
  if (!canApplyForSeal(user)) return '当前账号不能提交用印申请'
  const id = form.get('id')
  if (typeof id !== 'string' || !requestIdPattern.test(id)) return '请重新打开用印申请'
  const enteredSealUser = form.get('sealUser')
  const sealUser = typeof enteredSealUser === 'string' ? enteredSealUser.trim() : ''
  if (!sealUser || sealUser.length > 80) return '用印人员请填写一到八十字'
  const enteredDepartment = form.get('sealDepartment')
  const sealDepartment = typeof enteredDepartment === 'string' ? enteredDepartment.trim() : ''
  if (!sealDepartment || sealDepartment.length > 80) return '用印部门请填写一到八十字'
  const enteredPurpose = form.get('purpose')
  const purpose = typeof enteredPurpose === 'string' ? enteredPurpose.trim() : ''
  if (!purpose || purpose.length > 500) return '用途请填写一到五百字'
  const useAt = localMinute(form.get('useAt'))
  const expectedReturnAt = localMinute(form.get('expectedReturnAt'))
  if (!useAt || !expectedReturnAt) return '请填写用印时间和预计归还时间'
  if (expectedReturnAt < useAt) return '预计归还时间不能早于用印时间'

  const key = `${user.id}_${id}`
  if (await writePart(key, 'application', {
    applicant: user.name, appliedAt: nowStampShanghai(), sealUser, sealDepartment, purpose, useAt, expectedReturnAt,
  })) return null
  const existing = await readPart(key, 'application')
  return existing.sealUser === sealUser && existing.sealDepartment === sealDepartment &&
    existing.purpose === purpose && existing.useAt === useAt && existing.expectedReturnAt === expectedReturnAt
    ? null : '这笔用印申请已提交，请刷新查看'
}

export async function advanceSealRequest(user: AuthUser, form: FormData): Promise<string | null> {
  const key = form.get('key')
  const action = form.get('intent')
  const owner = typeof key === 'string' ? recordKeyPattern.exec(key)?.[1] : undefined
  if (typeof key !== 'string' || !owner) return '找不到这笔用印申请'
  const reviewing = action === 'approve' || action === 'reject'
  if (reviewing ? !canApproveSeal(user) : action !== 'return' || !(canApproveSeal(user) || owner === user.id)) {
    return '当前账号不能办理这一步'
  }
  const names = await listNames(`${key}.`)
  if (!names.has(filename(key, 'application'))) return '找不到这笔用印申请'
  const now = nowStampShanghai()
  if (reviewing) {
    const approved = action === 'approve'
    if (await writePart(key, 'decision', { approved, by: user.name, at: now })) return null
    const existing = await readPart(key, 'decision')
    return existing.approved === approved ? null : '这笔用印申请已审批，请刷新查看'
  }

  const request = await loadRequest(key, names, user)
  if (!request.decision?.approved) return '审批通过后才能登记归还'
  const at = localMinute(form.get('returnedAt'))
  if (!at || at < request.useAt || at > now) return '实际归还时间须在用印时间和当前时间之间'
  if (await writePart(key, 'return', { by: user.name, at })) return null
  const existing = await readPart(key, 'return')
  return existing.at === at ? null : '这笔用印申请已登记归还，请刷新查看'
}
