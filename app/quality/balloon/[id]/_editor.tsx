'use client'

import { useEffect, useRef, useState, useTransition } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { mutate } from '@/lib/mutate'
import { withBase } from '@/lib/base-path'
import { showToast } from '@/app/_toast'
import { BRAND } from '@/lib/brand'
import { FORM_META_LABELS, FORM_NOTES, FORM_REQUIREMENT_COUNT, FORM_SPEC_LABELS, REPORT_FIELDS, REPORT_TITLE, REQUIREMENT_COLUMNS, formDetails, formRows, reportColumnWidths } from './_report-layout'
import {
  BALLOON_KINDS,
  MAX_SAMPLES,
  emptyBalloon,
  judge,
  limits,
  rowVerdict,
  sheetVerdict,
  type AppearanceItem,
  type Balloon,
  type BalloonKind,
  type BalloonSheet,
  type BalloonSheetPatch,
} from '@/lib/balloon'

// 气泡图 —— 上面是图纸, 红色编号气泡叠在图上; 下面是对应的检验表。
//
//   · 「自动识别」让识图把图上的尺寸、形位、粗糙度找出来, 一项一个气泡。
//   · 漏的: 点「＋加气泡」, 再在图上点一下, 就在那儿多一个。
//   · 位置不对: 按住气泡拖。点气泡 = 选中表里那一行 (反过来也一样)。
//   · 表里每一格点着就改; 实测值一填, 判定自己出来。
// 改了就存 (停手半秒后整张存一次), 不用点保存。

const SAVE_MS = 700

export function BalloonEditor({
  initial,
  canDelete,
}: {
  initial: BalloonSheet
  canDelete: boolean
}) {
  const router = useRouter()
  const [sheet, setSheet] = useState(initial)
  const [selected, setSelected] = useState<number | null>(null)
  const [adding, setAdding] = useState(false)
  const [detecting, setDetecting] = useState(false)
  const [saving, setSaving] = useState<'idle' | 'dirty' | 'saving'>('idle')
  const [pending, start] = useTransition()
  const imgBox = useRef<HTMLDivElement>(null)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const latest = useRef(sheet)
  const pendingPatch = useRef<BalloonSheetPatch>({})
  const activeSave = useRef<Promise<boolean> | null>(null)

  // 存 —— 攒半秒的改动一次发出去 (拖气泡、连着填实测值不会一下一存)。
  const flush = async (): Promise<boolean> => {
    if (timer.current) clearTimeout(timer.current)
    timer.current = null
    if (activeSave.current) {
      if (!(await activeSave.current)) return false
      return flush()
    }
    const patch = pendingPatch.current
    if (Object.keys(patch).length === 0) return true
    pendingPatch.current = {}
    setSaving('saving')
    activeSave.current = mutate({ kind: 'updateBalloonSheet', id: sheet.id, patch }).then(
      () => true,
      (e) => {
        pendingPatch.current = { ...patch, ...pendingPatch.current }
        showToast(`没存上 · ${e instanceof Error ? e.message : '网络中断'}`, 'warning')
        return false
      },
    )
    const saved = await activeSave.current
    activeSave.current = null
    setSaving(Object.keys(pendingPatch.current).length ? 'dirty' : 'idle')
    return saved
  }
  const edit = (patch: BalloonSheetPatch) => {
    const next = { ...latest.current, ...patch }
    latest.current = next
    setSheet(next)
    pendingPatch.current = { ...pendingPatch.current, ...patch }
    setSaving('dirty')
    if (timer.current) clearTimeout(timer.current)
    timer.current = setTimeout(flush, SAVE_MS)
  }
  // 离开页面前把没存的存掉。
  useEffect(() => {
    const onHide = () => {
      if (timer.current) void flush()
    }
    window.addEventListener('pagehide', onHide)
    return () => window.removeEventListener('pagehide', onHide)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const balloons = sheet.balloons
  const setBalloons = (bs: Balloon[]) => edit({ balloons: bs })
  const patchBalloon = (n: number, p: Partial<Balloon>) =>
    setBalloons(balloons.map((b) => (b.n === n ? { ...b, ...p } : b)))
  const removeBalloon = (n: number) => {
    // 删了重新编号, 图上和报表上永远是 1、2、3… 连着的。
    setBalloons(balloons.filter((b) => b.n !== n).map((b, i) => ({ ...b, n: i + 1 })))
    setSelected(null)
  }

  // 在图上点一下加一个气泡 (「＋加气泡」开着的时候)。
  const onImageClick = (e: React.MouseEvent) => {
    if (!adding || !imgBox.current) return
    const r = imgBox.current.getBoundingClientRect()
    const x = (e.clientX - r.left) / r.width
    const y = (e.clientY - r.top) / r.height
    const n = balloons.length + 1
    setBalloons([...balloons, emptyBalloon(n, x, y, sheet.samples)])
    setSelected(n)
    setAdding(false)
  }

  // 拖气泡。
  const drag = useRef<{ n: number; moved: boolean } | null>(null)
  const onBalloonDown = (e: React.PointerEvent, n: number) => {
    e.stopPropagation()
    ;(e.target as HTMLElement).setPointerCapture(e.pointerId)
    drag.current = { n, moved: false }
  }
  const onBalloonMove = (e: React.PointerEvent) => {
    const d = drag.current
    if (!d || !imgBox.current) return
    const r = imgBox.current.getBoundingClientRect()
    const x = Math.min(1, Math.max(0, (e.clientX - r.left) / r.width))
    const y = Math.min(1, Math.max(0, (e.clientY - r.top) / r.height))
    d.moved = true
    const next = latest.current.balloons.map((b) => (b.n === d.n ? { ...b, x, y } : b))
    latest.current = { ...latest.current, balloons: next }
    setSheet(latest.current)
  }
  const onBalloonUp = (n: number) => {
    const d = drag.current
    drag.current = null
    if (d?.moved) setBalloons(latest.current.balloons)
    else setSelected(selected === n ? null : n)
  }

  const setSamples = (k: number) => {
    const samples = Math.min(MAX_SAMPLES, Math.max(1, k))
    edit({
      samples,
      balloons: balloons.map((b) => ({
        ...b,
        measured: Array.from({ length: samples }, (_, i) => b.measured[i] ?? ''),
      })),
    })
  }

  const redetect = () => {
    if (balloons.length > 0) {
      const hasData = balloons.some((b) => b.measured.some((m) => m.trim()))
      if (
        !confirm(
          hasData
            ? '重新识别会把现在的气泡和填好的实测值整套换掉，继续？'
            : '重新识别，现在的气泡整套换掉？',
        )
      )
        return
    }
    setDetecting(true)
    fetch(withBase('/api/quality-balloon'), {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ action: 'detect', id: sheet.id }),
    })
      .then((r) => r.json())
      .then((j: { ok: boolean; sheet?: BalloonSheet; error?: string }) => {
        if (!j.ok || !j.sheet) throw new Error(j.error ?? '识图失败')
        latest.current = j.sheet
        setSheet(j.sheet)
        setSelected(null)
        showToast(`识别出 ${j.sheet.balloons.length} 项`, 'success')
      })
      .catch((e) => showToast(e instanceof Error ? e.message : '识图失败', 'warning'))
      .finally(() => setDetecting(false))
  }

  const del = () => {
    if (!confirm(`删掉「${sheet.title}」这张气泡图？`)) return
    start(async () => {
      try {
        await mutate({ kind: 'deleteBalloonSheet', id: sheet.id })
        // 删完回到这个零件的气泡图那一页, 当场能重新传一张。
        router.replace(
          sheet.jobId && sheet.componentId
            ? `/quality/balloon/part?job=${encodeURIComponent(sheet.jobId)}&part=${encodeURIComponent(sheet.componentId)}`
            : sheet.jobId
              ? `/jobs/${sheet.jobId}`
              : '/',
        )
      } catch (e) {
        showToast(e instanceof Error ? e.message : '删不掉', 'warning')
      }
    })
  }

  const verdict = sheetVerdict(sheet)
  const field =
    'h-8 rounded-[2px] border border-[var(--color-border)] bg-[var(--color-surface)] px-2 text-[13px] text-[var(--color-ink)] outline-none focus:border-[var(--color-ink)]'
  const cell =
    'w-full min-w-0 bg-transparent px-1 py-1 text-[12.5px] text-[var(--color-ink)] outline-none focus:bg-[var(--color-bg)]'

  return (
    <div>
      <div className="mb-4 flex flex-wrap items-center gap-x-4 gap-y-2">
        {sheet.jobId && (
          <Link href={`/jobs/${sheet.jobId}`} className="text-[12.5px] text-[var(--color-ink-3)] hover:text-[var(--color-ink)]">
            ← 回工单
          </Link>
        )}
        <span className="text-[12px] text-[var(--color-ink-4)]">
          {saving === 'saving' ? '存着…' : saving === 'dirty' ? '待存' : '已存'}
        </span>
        <span className="ml-auto flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={redetect}
            disabled={detecting}
            className="h-8 rounded-[2px] border border-[var(--color-border-strong)] px-3 text-[12.5px] text-[var(--color-ink)] hover:border-[var(--color-ink)] disabled:opacity-50"
          >
            {detecting ? '识别中…' : '自动识别'}
          </button>
          <button
            type="button"
            onClick={() => void exportExcel(latest.current).catch(() => showToast('导出失败，再点一次', 'warning'))}
            className="h-8 rounded-[2px] border border-[var(--color-border-strong)] px-3 text-[12.5px] text-[var(--color-ink)] hover:border-[var(--color-ink)]"
          >
            导出 Excel
          </button>
          <a
            href={withBase(`/quality/balloon/${sheet.id}/print`)}
            target="_blank"
            rel="noopener"
            onClick={async (event) => {
              if (!activeSave.current && Object.keys(pendingPatch.current).length === 0) return
              event.preventDefault()
              const href = event.currentTarget.href
              const tab = window.open('', '_blank')
              if (tab) tab.opener = null
              if (await flush()) {
                if (tab) tab.location.href = href
                else window.location.assign(href)
              } else {
                tab?.close()
              }
            }}
            className="inline-flex h-8 items-center rounded-[2px] bg-[var(--color-ink)] px-3 text-[12.5px] font-medium text-[var(--color-surface)] hover:opacity-85"
          >
            质检报表
          </a>
          {canDelete && (
            <button
              type="button"
              onClick={del}
              disabled={pending}
              className="h-8 px-2 text-[12px] text-[var(--color-ink-4)] hover:text-[var(--color-overdue)]"
            >
              删除
            </button>
          )}
        </span>
      </div>

      {/* 图纸 + 气泡 */}
      <div className="mb-2 flex items-center gap-3">
        <button
          type="button"
          onClick={() => setAdding((v) => !v)}
          className={`h-8 rounded-[2px] px-3 text-[12.5px] ${
            adding
              ? 'bg-[var(--color-overdue)] font-medium text-white'
              : 'border border-[var(--color-border-strong)] text-[var(--color-ink)] hover:border-[var(--color-ink)]'
          }`}
        >
          {adding ? '在图上点一下放气泡 · 点这里取消' : '＋加气泡'}
        </button>
        <span className="text-[12px] text-[var(--color-ink-4)]">
          {balloons.length} 个气泡 · 按住气泡能拖 · 点气泡选中表里那一行
        </span>
      </div>
      <div className="mb-6 overflow-auto rounded-[2px] border border-[var(--color-border-strong)] bg-white">
        <div
          ref={imgBox}
          onClick={onImageClick}
          className={`relative block ${adding ? 'cursor-crosshair' : ''}`}
        >
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={withBase(sheet.imageUrl)} alt={sheet.title} className="block w-full select-none" draggable={false} />
          {balloons.map((b) => {
            const v = rowVerdict(b, sheet.samples)
            return (
              <span
                key={b.n}
                onPointerDown={(e) => onBalloonDown(e, b.n)}
                onPointerMove={onBalloonMove}
                onPointerUp={() => onBalloonUp(b.n)}
                onClick={(e) => e.stopPropagation()}
                title={b.spec || `气泡 ${b.n}`}
                style={{ left: `${b.x * 100}%`, top: `${b.y * 100}%` }}
                className={`absolute flex h-[22px] min-w-[22px] -translate-x-1/2 -translate-y-1/2 cursor-grab touch-none select-none items-center justify-center rounded-full border px-1 text-[11px] font-bold leading-none ${
                  selected === b.n
                    ? 'border-[var(--color-ink)] bg-[var(--color-ink)] text-white'
                    : v === 'NG'
                      ? 'border-[var(--color-overdue)] bg-[var(--color-overdue)] text-white'
                      : 'border-[#e0301e] bg-white text-[#e0301e]'
                }`}
              >
                {b.n}
              </span>
            )
          })}
        </div>
      </div>

      <h2 className="mb-3 text-center text-[18px] font-semibold tracking-tight">{REPORT_TITLE}</h2>
      {/* 表头信息 */}
      <div className="mb-3 grid grid-cols-2 gap-2 text-[12.5px] text-[var(--color-ink-3)] lg:grid-cols-4">
        {REPORT_FIELDS.map(([key, label]) => (
          <label key={key} className="flex min-w-0 items-center gap-2">
            <span className="w-[4em] shrink-0">{label}</span>
            {key === 'samples' ? (
              <input type="number" min={1} max={MAX_SAMPLES} value={sheet.samples}
                onChange={(e) => setSamples(Number(e.target.value) || 1)} className={`mono ${field} w-full min-w-0`} />
            ) : (
              <input type={key === 'inspectedAt' ? 'date' : 'text'} inputMode={key === 'lotQuantity' ? 'numeric' : undefined}
                value={sheet[key] ?? ''} onChange={(e) => edit({ [key]: e.target.value })} className={`${field} w-full min-w-0`} />
            )}
          </label>
        ))}
      </div>

      {/* 检验表 */}
      <div className="overflow-x-auto rounded-[2px] border border-[var(--color-border-strong)] bg-[var(--color-surface)]">
        <table className="w-full min-w-[900px] border-collapse text-left [&_td]:border-r [&_td]:border-[var(--color-border)] [&_th]:border [&_th]:border-[var(--color-border)]">
          <thead>
            <tr className="bg-[#f5f3ed] text-center text-[12px] text-[var(--color-ink-3)] [&_th]:font-medium">
              <th rowSpan={3} className="w-[44px]">序号</th>
              <th colSpan={REQUIREMENT_COLUMNS.length} className="py-1.5">检验要求</th>
              <th colSpan={sheet.samples + 1}>供方检验</th>
              <th rowSpan={3} className="w-[36px]"><span className="sr-only">操作</span></th>
            </tr>
            <tr className="bg-[#faf8f2] text-[11.5px] text-[var(--color-ink-3)]">
              <th rowSpan={2} className="w-[76px] px-2 py-2 font-medium">检验项目</th>
              <th colSpan={4} className="py-1 text-center font-medium">标准规格</th>
              <th rowSpan={2} className="w-[56px] px-2 py-2 font-medium">加严项</th>
              <th rowSpan={2} className="w-[68px] px-2 py-2 font-medium">关键特性</th>
              <th rowSpan={2} className="w-[90px] px-2 py-2 font-medium">检验方法</th>
              <th colSpan={sheet.samples} className="py-1 text-center font-medium">抽样实测</th>
              <th rowSpan={2} className="w-[56px] px-2 py-2 text-center font-medium">判定</th>
            </tr>
            <tr className="bg-[#faf8f2] text-[11.5px] text-[var(--color-ink-3)]">
              <th className="w-[160px] px-2 py-2 font-medium">图上标注</th>
              <th className="w-[76px] px-2 py-2 font-medium">理论值</th>
              <th className="w-[64px] px-2 py-2 font-medium">上公差</th>
              <th className="w-[64px] px-2 py-2 font-medium">下公差</th>
              {Array.from({ length: sheet.samples }, (_, i) => (
                <th key={i} className="w-[68px] px-2 py-2 text-center font-medium">{i + 1}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {balloons.length === 0 && (
              <tr>
                <td colSpan={REQUIREMENT_COLUMNS.length + sheet.samples + 3} className="px-4 py-10 text-center text-[13px] text-[var(--color-ink-3)]">
                  点「自动识别」或「加气泡」开始标注
                </td>
              </tr>
            )}
            {balloons.map((b) => {
              const lim = limits(b)
              const v = rowVerdict(b, sheet.samples)
              return (
                <tr
                  key={b.n}
                  onClick={() => setSelected(b.n)}
                  className={`border-t border-[var(--color-border)] ${selected === b.n ? 'bg-[var(--color-active-bg)]' : ''}`}
                >
                  <td className="px-2 py-1 text-center">
                    <span className="inline-flex h-[20px] min-w-[20px] items-center justify-center rounded-full border border-[#e0301e] px-1 text-[10.5px] font-bold text-[#e0301e]">
                      {b.n}
                    </span>
                  </td>
                  <td className="px-1">
                    <select
                      aria-label="检验项目"
                      value={b.kind}
                      onChange={(e) => patchBalloon(b.n, { kind: e.target.value as BalloonKind })}
                      className={`${cell} cursor-pointer`}
                    >
                      {BALLOON_KINDS.map((k) => (
                        <option key={k} value={k}>
                          {k}
                        </option>
                      ))}
                    </select>
                  </td>
                  <td className="px-1">
                    <input aria-label="图上标注" value={b.spec} onChange={(e) => patchBalloon(b.n, { spec: e.target.value })} className={cell} />
                  </td>
                  <td className="px-1">
                    <input aria-label="理论值" value={b.nominal} onChange={(e) => patchBalloon(b.n, { nominal: e.target.value })} className={`mono ${cell}`} />
                  </td>
                  <td className="px-1">
                    <input aria-label="上公差" title={lim.hi && `上限 ${lim.hi}`} value={b.tolUp} onChange={(e) => patchBalloon(b.n, { tolUp: e.target.value })} className={`mono ${cell}`} />
                  </td>
                  <td className="px-1">
                    <input aria-label="下公差" title={lim.lo && `下限 ${lim.lo}`} value={b.tolDown} onChange={(e) => patchBalloon(b.n, { tolDown: e.target.value })} className={`mono ${cell}`} />
                  </td>
                  <td className="text-center">
                    <input type="checkbox" aria-label={`气泡 ${b.n} 是加严项`} checked={b.tightened === true}
                      onChange={(e) => patchBalloon(b.n, { tightened: e.target.checked })} />
                  </td>
                  <td className="text-center">
                    <input type="checkbox" aria-label={`气泡 ${b.n} 是关键特性`} checked={b.critical === true}
                      onChange={(e) => patchBalloon(b.n, { critical: e.target.checked })} />
                  </td>
                  <td className="px-1">
                    <input aria-label="量具或方法" value={b.gauge} onChange={(e) => patchBalloon(b.n, { gauge: e.target.value })} className={cell} />
                  </td>
                  {Array.from({ length: sheet.samples }, (_, i) => {
                    const m = b.measured[i] ?? ''
                    const j = judge(b, m)
                    return (
                      <td key={i} className="px-1">
                        <input
                          value={m}
                          onChange={(e) => {
                            const measured = Array.from({ length: sheet.samples }, (_, k) => b.measured[k] ?? '')
                            measured[i] = e.target.value
                            patchBalloon(b.n, { measured })
                          }}
                          className={`mono ${cell} ${j === 'NG' ? 'font-semibold text-[var(--color-overdue)]' : ''}`}
                        />
                      </td>
                    )
                  })}
                  <td className="px-2 text-center text-[12px] font-semibold">
                    <span className={v === 'NG' ? 'text-[var(--color-overdue)]' : v === 'OK' ? 'text-[var(--color-success)]' : ''}>
                      {v === 'NG' ? '不合格' : v === 'OK' ? '合格' : ''}
                    </span>
                  </td>
                  <td className="px-1 text-center">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation()
                        removeBalloon(b.n)
                      }}
                      title={`删掉气泡 ${b.n}`}
                      className="text-[12px] text-[var(--color-ink-4)] hover:text-[var(--color-overdue)]"
                    >
                      ✕
                    </button>
                  </td>
                </tr>
              )
            })}
          </tbody>
          <tbody className="[&_tr]:border-t [&_tr]:border-[var(--color-border)]">
            {sheet.appearance.map((a, i) => {
              const set = (patch: Partial<AppearanceItem>) =>
                edit({ appearance: sheet.appearance.map((x, k) => (k === i ? { ...x, ...patch } : x)) })
              return (
                <tr key={i}>
                  <td className="px-2 text-center text-[12px] text-[var(--color-ink-3)]">{balloons.length + i + 1}</td>
                  <td className="px-1">
                    <input aria-label="外观项目" value={a.item} onChange={(e) => set({ item: e.target.value })} placeholder="外观" className={cell} />
                  </td>
                  <td colSpan={REQUIREMENT_COLUMNS.length - 1} className="px-1">
                    <input aria-label="外观检验要求" value={a.req} onChange={(e) => set({ req: e.target.value })} placeholder="检验要求" className={cell} />
                  </td>
                  <td colSpan={sheet.samples} className="px-1">
                    <input aria-label="外观检验说明" value={a.note} onChange={(e) => set({ note: e.target.value })} placeholder="说明" className={cell} />
                  </td>
                  <td className="px-1">
                    <select aria-label="外观判定" value={a.result}
                      onChange={(e) => set({ result: e.target.value as AppearanceItem['result'] })}
                      className={cell}>
                      <option value="">待检</option>
                      <option value="OK">合格</option>
                      <option value="NG">不合格</option>
                    </select>
                  </td>
                  <td className="px-1 text-center">
                    <button type="button" onClick={() => edit({ appearance: sheet.appearance.filter((_, k) => k !== i) })}
                      title="删掉这一项" className="text-[12px] text-[var(--color-ink-4)] hover:text-[var(--color-overdue)]">
                      ✕
                    </button>
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
        <button
          type="button"
          onClick={() => edit({ appearance: [...sheet.appearance, { item: '', req: '', result: '', note: '' }] })}
          className="w-full border-t border-[var(--color-border)] px-3 py-2 text-left text-[12.5px] text-[var(--color-ink-3)] hover:bg-[#faf8f2] hover:text-[var(--color-ink)]"
        >
          ＋加外观项
        </button>
      </div>

      <div className="mt-4 flex flex-wrap items-start gap-6">
        <label className="flex min-w-[300px] flex-1 flex-col gap-1 text-[12.5px] text-[var(--color-ink-3)]">
          备注
          <textarea
            value={sheet.note}
            onChange={(e) => edit({ note: e.target.value })}
            rows={2}
            className="rounded-[2px] border border-[var(--color-border)] bg-[var(--color-surface)] px-2 py-1.5 text-[13px] text-[var(--color-ink)] outline-none focus:border-[var(--color-ink)]"
          />
        </label>
        <p className="pt-5 text-[14px]">
          结论{' '}
          <span
            className={`ml-1 font-semibold ${
              verdict === '不合格'
                ? 'text-[var(--color-overdue)]'
                : verdict === '合格'
                  ? 'text-[var(--color-success)]'
                  : 'text-[var(--color-ink-4)]'
            }`}
          >
            {verdict || '实测值填完自动出'}
          </span>
        </p>
      </div>
      <p className="mt-3 text-[12px] text-[var(--color-ink-4)]">
        判定：尺寸、角度落在下限～上限之间为 OK；形位公差、粗糙度不超过公差值为 OK；实测格里也可以直接写 OK / NG。一件不合格整行 NG；尺寸或外观有一行 NG，整张不合格。自动识别的结果请对着图核一遍。
      </p>
    </div>
  )
}

// 把编号画到原图上，导出的表格里才能一起显示。
async function balloonedDrawing(s: BalloonSheet): Promise<{ base64: string; w: number; h: number } | null> {
  try {
    const blob = await (await fetch(withBase(s.imageUrl))).blob()
    const img = await createImageBitmap(blob)
    const k = Math.min(1, 2000 / img.width)
    const w = Math.round(img.width * k)
    const h = Math.round(img.height * k)
    const cv = document.createElement('canvas')
    cv.width = w
    cv.height = h
    const g = cv.getContext('2d')
    if (!g) return null
    g.fillStyle = '#fff'
    g.fillRect(0, 0, w, h)
    g.drawImage(img, 0, 0, w, h)
    // 跟报表上同一个比例: 气泡直径约为图宽的 2.3%。
    const d = Math.max(17, w * 0.023)
    g.font = `700 ${Math.round(d * 0.56)}px sans-serif`
    g.textAlign = 'center'
    g.textBaseline = 'middle'
    g.lineWidth = Math.max(1, d * 0.06)
    for (const b of s.balloons) {
      const label = String(b.n)
      const bw = Math.max(d, g.measureText(label).width + d * 0.4)
      const x = b.x * w
      const y = b.y * h
      g.beginPath()
      g.roundRect(x - bw / 2, y - d / 2, bw, d, d / 2)
      g.fillStyle = '#fff'
      g.fill()
      g.strokeStyle = '#e0301e'
      g.stroke()
      g.fillStyle = '#e0301e'
      g.fillText(label, x, y + 0.5)
    }
    return { base64: cv.toDataURL('image/png').split(',')[1], w, h }
  } catch {
    return null
  }
}

async function exportExcel(s: BalloonSheet) {
  const [{ default: ExcelJS }, pic] = await Promise.all([import('exceljs'), balloonedDrawing(s)])
  const font = '宋体'
  const red = 'FFB42318'
  const thin = { style: 'thin' as const, color: { argb: 'FF333333' } }
  const border = { top: thin, left: thin, bottom: thin, right: thin }
  const widths = reportColumnWidths(s.samples)
  const last = widths.length
  const supplier = FORM_REQUIREMENT_COUNT + 2
  const supplierEnd = supplier + s.samples
  const receiving = supplierEnd + 1

  const wb = new ExcelJS.Workbook()
  const ws = wb.addWorksheet(REPORT_TITLE, {
    views: [{ showGridLines: false }],
    headerFooter: { oddFooter: '&R第 &P 页／共 &N 页' },
    pageSetup: {
      paperSize: 9, orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0,
      printTitlesRow: '4:6',
      margins: { left: 0.3, right: 0.3, top: 0.3, bottom: 0.4, header: 0, footer: 0.15 },
    },
  })
  ws.columns = widths.map((width) => ({ width }))

  function box(row: number, from: number, to: number, value: string | number,
    { end = row, bold = false, left = false, failed = false, ruled = true, size = 10, divider = false } = {}) {
    if (end > row || to > from) ws.mergeCellsWithoutStyle(row, from, end, to)
    for (let r = row; r <= end; r++) {
      for (let c = from; c <= to; c++) {
        ws.getCell(r, c).border = ruled
          ? { ...border, left: divider && c === from ? { ...thin, style: 'medium' } : thin }
          : {}
      }
    }
    const cell = ws.getCell(row, from)
    cell.value = value
    cell.font = { name: font, size, bold: bold || failed, color: failed ? { argb: red } : undefined }
    cell.alignment = { horizontal: left ? 'left' : 'center', vertical: 'middle', wrapText: true }
  }

  const unruled = { ruled: false }
  const third = Math.floor(last / 3)
  box(1, 1, third, BRAND.legalName, { ...unruled, left: true, bold: true })
  box(1, third + 1, last - third, REPORT_TITLE, { ...unruled, size: 18, bold: true })
  box(1, last - 2, last, '版本　' + (s.formRevision || ''))
  ws.getRow(1).height = 24
  box(2, third + 1, last, '订单号　' + (s.orderNo || '__________') + '　　　　生产批次　' + (s.batchNo || '__________'), unruled)
  const metadata = formDetails(s)
  FORM_META_LABELS.forEach((label, i) => {
    const from = Math.floor(i * last / FORM_META_LABELS.length) + 1
    const to = Math.floor((i + 1) * last / FORM_META_LABELS.length)
    box(3, from, to, label + '　' + (metadata[i] || ''), { ...unruled, left: true })
  })
  ws.getRow(3).height = 24

  box(4, 1, supplier - 1, '检验规范', { bold: true })
  box(4, supplier, supplierEnd, '供应商检验', { bold: true, divider: true })
  box(4, receiving, last, '进料检验', { bold: true, divider: true })
  for (const [column, label] of [
    [1, '序号'], [2, '检验项目'], [6, '加严项'], [7, '关键特性'], [8, '检查仪器及检查方法'],
  ] as const) {
    box(5, column, column, label, { end: 6, bold: true })
  }
  box(5, 3, 5, '标准规格', { bold: true })
  box(5, supplier, supplierEnd, '样本（供应商填写）', { divider: true })
  box(5, receiving, last, '样本（收货方填写）', { divider: true })
  FORM_SPEC_LABELS.forEach((label, i) => box(6, i + 3, i + 3, label))
  for (let c = supplier; c < supplierEnd; c++) box(6, c, c, c - supplier + 1, { divider: c === supplier })
  box(6, supplierEnd, supplierEnd, 'V++')
  for (let c = receiving; c < last - 1; c++) box(6, c, c, c - receiving + 1, { divider: c === receiving })
  box(6, last - 1, last - 1, 'V++')
  box(6, last, last, '检测方法')

  let r = 6
  for (const row of formRows(s)) {
    r++
    box(r, 1, 1, row.number)
    if (row.categorySpan > 0) box(r, 2, 2, row.category, { end: r + row.categorySpan - 1 })
    box(r, 3, row.mergedSpec ? 5 : 3, row.spec)
    if (!row.mergedSpec) {
      box(r, 4, 4, row.up)
      box(r, 5, 5, row.down)
    }
    box(r, 6, 6, row.tightened ? 'Y' : '')
    box(r, 7, 7, row.critical ? 'Y' : '')
    box(r, 8, 8, row.method)
    if (row.mergedSpec) {
      box(r, supplier, supplierEnd - 1, row.note, { divider: true, failed: row.failedNote })
    } else {
      row.measured.forEach((value, i) => {
        const c = supplier + i
        box(r, c, c, value, { failed: row.failures[i], divider: i === 0 })
      })
    }
    for (let c = supplierEnd; c <= last; c++) box(r, c, c, '', { divider: c === receiving })
    const lines = row.mergedSpec
      ? Math.max(Math.ceil(row.spec.length / 13), Math.ceil(row.note.length / (s.samples * 4)))
      : Math.ceil(row.spec.length / 8)
    ws.getRow(r).height = Math.max(16, lines * 12)
  }

  FORM_NOTES.forEach((note, i) => box(++r, 1, last, (i + 1) + '．' + note, { left: true }))
  const middle = Math.floor(last / 2)
  for (let i = 0; i < 2; i++) {
    r++
    const dates = '加严项序号　______　起始日期　__________　结束日期　__________'
    box(r, 1, middle, dates, { left: true })
    box(r, middle + 1, last, dates, { left: true })
  }
  if (s.note) {
    box(++r, 1, last, '备注　' + s.note, { left: true })
    ws.getRow(r).height = Math.max(16, 12 * (Math.ceil(s.note.length / 72) + s.note.split('\n').length - 1))
  }
  const verdict = sheetVerdict(s)
  const quarter = Math.floor(last / 4)
  box(++r, 1, quarter, '检验规范审批', { bold: true, end: r + 2 })
  box(r, quarter + 1, middle, '客户　' + s.customer, { left: true })
  box(r, middle + 1, last - quarter, '客户质量审核／日期　________________', { left: true })
  box(r, last - quarter + 1, last, '收货检验结果确认', { bold: true })
  box(++r, quarter + 1, middle, '供应商　' + (s.supplier || ''), { left: true })
  box(r, middle + 1, last - quarter, '供应商质量审核／日期　______________', { left: true })
  box(r, last - quarter + 1, last, '□ 合格　□ 不合格　说明　__________', { left: true })
  box(++r, quarter + 1, middle, '供应商结论　' + (verdict || ''), { left: true, failed: verdict === '不合格' })
  box(r, middle + 1, last - quarter, '检验员／日期　' + s.inspector + '　' + s.inspectedAt, { left: true })
  box(r, last - quarter + 1, last, '收货检验员／日期　________________', { left: true })
  box(++r, 1, last, '工单号　' + s.jobNo + '　　图纸编号　' + s.drawingNo + '　　材料　' + s.material, { left: true })
  box(++r, 1, middle, '发布日期　________________', { left: true })
  box(r, middle + 1, last, '文件编号／版本号　________________ ／ ' + (s.formRevision || '________'), { left: true })

  if (pic) {
    const drawing = wb.addWorksheet('气泡图', { views: [{ showGridLines: false }] })
    const scale = Math.min(1, 1000 / pic.w, 720 / pic.h)
    const drawingId = wb.addImage({ base64: pic.base64, extension: 'png' })
    drawing.addImage(drawingId, {
      tl: { col: 0, row: 0 },
      ext: { width: Math.max(1, Math.round(pic.w * scale)), height: Math.max(1, Math.round(pic.h * scale)) },
      editAs: 'oneCell',
    })
  }

  const buf = await wb.xlsx.writeBuffer()
  const url = URL.createObjectURL(
    new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }),
  )
  const a = document.createElement('a')
  a.href = url
  a.download = `质检报表_${s.title || s.id}.xlsx`
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
  if (!pic) showToast('检验报告已导出，图纸读取失败', 'warning')
}
