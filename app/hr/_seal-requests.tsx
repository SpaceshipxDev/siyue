'use client'

import { useRef, useTransition, type FormEvent } from 'react'
import { showToast } from '@/app/_toast'
import type { SealRequest } from '@/lib/seal-requests'
import { nowStampShanghai } from '@/lib/today'
import { saveSealRequest } from './_seal-actions'

const field = 'min-h-9 w-full rounded-[2px] border border-[var(--color-border)] bg-[var(--color-bg)] px-2.5 py-2 text-[13px] text-[var(--color-ink)] focus:border-[var(--color-border-strong)]'
const label = 'grid min-w-0 gap-1.5 text-xs text-[var(--color-ink-3)]'
const primary = 'inline-flex min-h-9 items-center rounded-[2px] bg-[var(--color-ink)] px-3 text-[13px] text-[var(--color-bg)] disabled:opacity-50'
const secondary = 'inline-flex min-h-9 items-center rounded-[2px] border border-[var(--color-border)] px-3 text-[13px] text-[var(--color-ink-2)] disabled:opacity-50'

export function SealRequestBoard({ requests, canApply, canReview, seeAll, applicationDate, applicantName }: {
  requests: SealRequest[] | null
  canApply: boolean
  canReview: boolean
  seeAll: boolean
  applicationDate: string
  applicantName: string
}) {
  const draftId = useRef<string | null>(null)
  const applyDetails = useRef<HTMLDetailsElement>(null)
  const [pending, start] = useTransition()

  function send(data: FormData, success: string, submitted?: () => void) {
    if (pending) return
    start(async () => {
      try {
        const error = await saveSealRequest(data)
        if (error) return showToast(error, 'warning')
        submitted?.()
        showToast(success, 'success')
      } catch {
        showToast('用印记录暂时保存失败，请重试', 'warning')
      }
    })
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = event.currentTarget
    const data = new FormData(form)
    draftId.current ??= crypto.randomUUID()
    data.set('id', draftId.current)
    send(data, '申请已提交，等黄优兰香审批', () => {
      draftId.current = null
      form.reset()
      if (applyDetails.current) applyDetails.current.open = false
    })
  }

  function review(key: string, intent: 'approve' | 'reject') {
    const data = new FormData()
    data.set('key', key)
    data.set('intent', intent)
    send(data, intent === 'approve' ? '已同意，等待归还' : '申请已驳回')
  }

  return (
    <section className="mx-auto max-w-4xl space-y-5">
      {canApply && (
        <details ref={applyDetails} className="rounded-[2px] border border-[var(--color-border)] bg-[var(--color-surface)]">
          <summary className="cursor-pointer px-4 py-3 text-sm font-semibold text-[var(--color-ink)]">申请用印</summary>
          <form onSubmit={submit} className="grid gap-4 border-t border-[var(--color-border)] p-4 sm:grid-cols-2">
            <p className="text-xs text-[var(--color-ink-3)] sm:col-span-2">申请日期　<time dateTime={applicationDate}>{applicationDate}</time></p>
            <label className={label}>
              用印人员
              <input name="sealUser" defaultValue={applicantName} required maxLength={80} className={field} />
            </label>
            <label className={label}>
              用印部门
              <input name="sealDepartment" required maxLength={80} className={field} />
            </label>
            <label className={`${label} sm:col-span-2`}>
              用途
              <textarea name="purpose" required maxLength={500} rows={2} className={field} />
            </label>
            <label className={label}>
              用印时间
              <input name="useAt" type="datetime-local" required className={field} />
            </label>
            <label className={label}>
              预计归还时间
              <input name="expectedReturnAt" type="datetime-local" required className={field} />
            </label>
            <div className="sm:col-span-2"><button disabled={pending} className={primary}>提交申请</button></div>
          </form>
        </details>
      )}

      <h2 className="text-sm font-semibold text-[var(--color-ink)]">{seeAll ? '全部用印记录' : canReview ? '待办理与我的申请' : '我的申请'}</h2>
      {requests === null ? (
        <p className="text-sm text-[var(--color-ink-3)]">用印记录暂时读取失败，请刷新页面重试。</p>
      ) : requests.length === 0 ? (
        <p className="text-sm text-[var(--color-ink-3)]">暂无用印记录</p>
      ) : (
        <ul className="divide-y divide-[var(--color-border)] rounded-[2px] border border-[var(--color-border)] bg-[var(--color-surface)]">
          {requests.map((request) => {
            const { key, decision, returned } = request
            const status = returned ? '已归还 · 流程结束' : !decision ? '待审批' : decision.approved ? '待归还' : '已驳回'
            return (
              <li key={key} className="space-y-3 px-4 py-4">
                <div className="flex flex-wrap justify-between gap-x-4 gap-y-1">
                  <p className="min-w-0 flex-1 whitespace-pre-wrap break-words text-sm font-medium text-[var(--color-ink)]">{request.purpose}</p>
                  <span className={`shrink-0 text-xs ${returned ? 'text-[var(--color-success)]' : 'text-[var(--color-ink-3)]'}`}>{status}</span>
                </div>
                <dl className="grid gap-x-6 gap-y-1 text-xs text-[var(--color-ink-3)] sm:grid-cols-2">
                  <Detail name="申请人" value={request.applicant} />
                  <Detail name="申请日期" value={request.appliedAt.slice(0, 10)} />
                  <Detail name="用印人员" value={request.sealUser || '未填写'} />
                  <Detail name="用印部门" value={request.sealDepartment || '未填写'} />
                  <Detail name="用印时间" value={request.useAt} />
                  <Detail name="预计归还" value={request.expectedReturnAt} />
                  {decision && <Detail name="审批" value={`${decision.by}　${decision.at}`} />}
                  {returned && <Detail name="实际归还" value={`${returned.at}　${returned.by}`} />}
                </dl>
                {request.canReview && (
                  <div className="flex gap-2">
                    <button type="button" disabled={pending} onClick={() => review(key, 'approve')} className={primary}>同意</button>
                    <button type="button" disabled={pending} onClick={() => review(key, 'reject')} className={secondary}>驳回</button>
                  </div>
                )}
                {request.canReturn && (
                  <details onToggle={(event) => {
                    if (!event.currentTarget.open) return
                    const input = event.currentTarget.querySelector<HTMLInputElement>('input[name="returnedAt"]')
                    if (input && !input.value) input.value = nowStampShanghai().replace(' ', 'T')
                  }}>
                    <summary className="w-fit cursor-pointer text-[13px] font-medium text-[var(--color-ink)]">登记归还</summary>
                    <form className="mt-3 flex flex-wrap items-end gap-2" onSubmit={(event) => {
                      event.preventDefault()
                      const data = new FormData(event.currentTarget)
                      data.set('key', key)
                      data.set('intent', 'return')
                      send(data, '已登记归还，流程结束')
                    }}>
                      <label className={label}>
                        实际归还时间
                        <input type="datetime-local" name="returnedAt" min={request.useAt.replace(' ', 'T')} required className={field} />
                      </label>
                      <button disabled={pending} className={primary}>确认归还</button>
                    </form>
                  </details>
                )}
              </li>
            )
          })}
        </ul>
      )}
    </section>
  )
}

function Detail({ name, value }: { name: string; value: string }) {
  return <div className="flex gap-2"><dt className="shrink-0">{name}</dt><dd className="break-all text-[var(--color-ink-2)]">{value}</dd></div>
}
