'use client'

import { useEffect, useRef, useState, useTransition } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { mutate } from '@/lib/mutate'
import { withBase } from '@/lib/base-path'
import { showToast } from '@/app/_toast'
import { BRAND } from '@/lib/brand'
import { InspectionColumns, InspectionFooter, InspectionHeading, InspectionTableHead } from './_inspection-form'
import {
  EMPTY_TIGHTENING_PERIOD, FORM_NOTES, FORM_REQUIREMENT_COUNT, FORM_SPEC_LABELS, REPORT_COLUMN_WIDTHS,
  REPORT_TITLE, TIGHTENING_SLOTS, appearanceNote, displayReading, formDetails, formRemarks, formRows,
} from './_report-layout'
import styles from './print/report.module.css'
import {
  BALLOON_KINDS,
  INSPECTION_SAMPLES,
  SAMPLE_NUMBERS,
  emptyBalloon,
  judge,
  limits,
  qualitativeResult,
  rowVerdict,
  sheetVerdict,
  type AppearanceItem,
  type Balloon,
  type BalloonKind,
  type BalloonSheet,
  type BalloonSheetPatch,
  type InspectionColumns as EntryColumns,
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
    setBalloons(latest.current.balloons.map((b) => (b.n === n ? { ...b, ...p } : b)))
  const removeBalloon = (n: number) => {
    // 删了重新编号, 图上和报表上永远是 1、2、3… 连着的。
    setBalloons(balloons.filter((b) => b.n !== n).map((b, i) => ({ ...b, n: i + 1 })))
    setSelected(null)
  }

  // 在图上点一下加一个气泡 (「＋加气泡」开着的时候)。
  const onImageClick = (e: React.MouseEvent) => {
    if (detecting || !adding || !imgBox.current) return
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
    if (detecting) return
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

  const redetect = async () => {
    const hasData = [...balloons, ...sheet.appearance].some((b) =>
      b.measured?.some((m) => m.trim()) || b.incoming?.some((m) => m.trim()) || b.supplierVpp || b.incomingVpp ||
      ('result' in b && (b.result || b.note)),
    )
    if (balloons.length > 0 || hasData) {
      if (
        !confirm(
          hasData
            ? '重新识别会替换现在的气泡、外观项和已填的检验记录，继续？'
            : '重新识别，现在的气泡整套换掉？',
        )
      )
        return
    }
    setDetecting(true)
    if (!(await flush())) {
      setDetecting(false)
      return
    }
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

  const field =
    'h-8 rounded-[2px] border border-[var(--color-border)] bg-[var(--color-surface)] px-2 text-[13px] text-[var(--color-ink)] outline-none focus:border-[var(--color-ink)]'
  const oldReadings = balloons.filter((b) => b.measured.slice(INSPECTION_SAMPLES).some((value) => value.trim()))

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
          disabled={detecting}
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
            const v = rowVerdict(b)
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

      <fieldset disabled={detecting} className="min-w-0">
        <div className="overflow-x-auto rounded-[2px] border border-[var(--color-border-strong)]">
          <section className={styles.editable}>
            <InspectionHeading sheet={sheet} edit={edit} />
            <table className={styles.grid}>
              <InspectionColumns editable />
              <InspectionTableHead editable />
              <tbody>
                {balloons.length === 0 && sheet.appearance.length === 0 && (
                  <tr><td colSpan={REPORT_COLUMN_WIDTHS.length + 1}>点「自动识别」或「加气泡」添加检验项目</td></tr>
                )}
                {balloons.map((b) => {
                  const limit = limits(b)
                  const set = (patch: Partial<Balloon>) => patchBalloon(b.n, patch)
                  return (
                    <tr key={b.n} onClick={() => setSelected(b.n)}
                      className={selected === b.n ? 'bg-[var(--color-active-bg)]' : undefined}>
                      <td><span className="inline-flex h-5 min-w-5 items-center justify-center rounded-full border border-[#e0301e] px-1 font-bold text-[#e0301e]">{b.n}</span></td>
                      <td>
                        <select aria-label={`第${b.n}项检验项目`} value={b.kind}
                          onChange={(e) => set({ kind: e.target.value as BalloonKind })}>
                          {BALLOON_KINDS.map((kind) => <option key={kind}>{kind}</option>)}
                        </select>
                      </td>
                      <td><input aria-label={`第${b.n}项理论值`} value={b.nominal} placeholder={b.spec} title={b.spec}
                        onChange={(e) => set({ nominal: e.target.value })} /></td>
                      <td><input aria-label={`第${b.n}项上限偏差`} value={b.tolUp} title={limit.hi && `实际上限 ${limit.hi}`}
                        onChange={(e) => set({ tolUp: e.target.value })} /></td>
                      <td><input aria-label={`第${b.n}项下限偏差`} value={b.tolDown} title={limit.lo && `实际下限 ${limit.lo}`}
                        onChange={(e) => set({ tolDown: e.target.value })} /></td>
                      <InspectionMarkers row={b} number={b.n} set={set} />
                      <InspectionEntries row={b} number={b.n} set={set} check={(value) => judge(b, value)} />
                      <td><RemoveRow label={`删掉气泡 ${b.n}`} remove={() => removeBalloon(b.n)} /></td>
                    </tr>
                  )
                })}
                {sheet.appearance.map((item, i) => {
                  const number = balloons.length + i + 1
                  const set = (patch: Partial<AppearanceItem>) =>
                    edit({ appearance: sheet.appearance.map((a, k) => k === i ? { ...a, ...patch } : a) })
                  return (
                    <tr key={i}>
                      <td>{number}</td>
                      <td><input aria-label={`第${number}项外观项目`} value={item.item} placeholder="外观"
                        onChange={(e) => set({ item: e.target.value })} /></td>
                      <td colSpan={3}><textarea aria-label={`第${number}项外观检验要求`} value={item.req}
                        rows={2} onChange={(e) => set({ req: e.target.value })} /></td>
                      <InspectionMarkers row={item} number={number} set={set} />
                      <InspectionEntries row={item} number={number} set={set} check={qualitativeResult} qualitative />
                      <td><RemoveRow label={`删掉第${number}项`} remove={() => edit({ appearance: sheet.appearance.filter((_, k) => k !== i) })} /></td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
            <InspectionFooter sheet={sheet} edit={edit} />
            <button type="button"
              onClick={() => edit({ appearance: [...sheet.appearance, { item: '', req: '', result: '', note: '' }] })}
              className="mt-2 px-2 py-1 text-[12px] text-[var(--color-ink-3)] hover:text-[var(--color-ink)]">
              ＋加外观项
            </button>
          </section>
        </div>

        <details className="mt-3 text-[12.5px] text-[var(--color-ink-3)]">
          <summary className="cursor-pointer">工单、检验员及外观备注</summary>
          <div className="mt-2 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {([
              ['jobNo', '工单号'], ['drawingNo', '图纸编号'], ['material', '材料'],
              ['inspector', '供应商检验员'], ['inspectedAt', '供应商检验日期'],
            ] as const).map(([key, label]) => (
              <label key={key} className="flex items-center gap-2">
                <span className="w-[7em] shrink-0">{label}</span>
                <input type={key === 'inspectedAt' ? 'date' : 'text'} value={sheet[key]}
                  onChange={(e) => edit({ [key]: e.target.value })} className={`${field} w-full min-w-0`} />
              </label>
            ))}
            {sheet.appearance.map((item, i) => (
              <label key={i} className="flex items-center gap-2">
                <span className="w-[7em] shrink-0">第{balloons.length + i + 1}项备注</span>
                <input value={item.note} title={appearanceNote(item)}
                  onChange={(e) => edit({ appearance: sheet.appearance.map((a, k) => k === i ? { ...a, note: e.target.value } : a) })}
                  className={`${field} w-full min-w-0`} />
                {item.result && <span className="shrink-0">原判定 {item.result}</span>}
              </label>
            ))}
          </div>
        </details>
        {oldReadings.length > 0 && (
          <details className="mt-2 text-[12.5px] text-[var(--color-ink-3)]">
            <summary className="cursor-pointer">原有第六至第十件实测值</summary>
            {oldReadings.map((b) => (
              <p key={b.n} className="mt-1">第{b.n}项　{b.measured.slice(INSPECTION_SAMPLES).flatMap((value, i) =>
                value.trim() ? [`第${i + INSPECTION_SAMPLES + 1}件 ${value}`] : [],
              ).join('　')}</p>
            ))}
          </details>
        )}
      </fieldset>
    </div>
  )
}

type Markers = { gauge?: string; critical?: boolean; tightened?: boolean }

function InspectionMarkers({ row, number, set }: { row: Markers; number: number; set: (patch: Markers) => void }) {
  return (
    <>
      {([['tightened', '加严项'], ['critical', '关键特性']] as const).map(([key, label]) => (
        <td key={key}>
          <button type="button" aria-label={`第${number}项${label}`} aria-pressed={row[key] === true}
            onClick={() => set({ [key]: !row[key] })}
            className="h-6 w-full font-medium text-[var(--color-ink)] hover:bg-[var(--color-active-bg)]">
            {row[key] ? 'Y' : <span className="text-[var(--color-ink-4)]">·</span>}
          </button>
        </td>
      ))}
      <td><input aria-label={`第${number}项检查仪器及检查方法`} value={row.gauge || ''}
        onChange={(e) => set({ gauge: e.target.value })} /></td>
    </>
  )
}

type Entries = EntryColumns & { measured?: string[] }

function InspectionEntries({ row, number, set, check, qualitative }: {
  row: Entries; number: number; set: (patch: Entries) => void; check: (value: string) => string; qualitative?: boolean
}) {
  function sampleCells(key: 'measured' | 'incoming', group: string) {
    return SAMPLE_NUMBERS.map((n) => {
      const value = row[key]?.[n - 1] ?? ''
      const label = `第${number}项${group}第${n}件`
      const update = (reading: string) => {
        const readings = [...(row[key] ?? [])]
        while (readings.length < n) readings.push('')
        readings[n - 1] = reading
        set({ [key]: readings })
      }
      const failed = check(value) === 'NG' ? styles.failed : undefined
      return (
        <td key={n} className={n === 1 ? styles.divider : undefined}>
          {qualitative ? (
            <select aria-label={label} value={qualitativeResult(value)} className={failed} onChange={(e) => update(e.target.value)}>
              <option value=""></option>
              <option value="OK">OK</option>
              <option value="NG">NG</option>
            </select>
          ) : (
            <input aria-label={label} value={value} className={failed} onChange={(e) => update(e.target.value)}
              onBlur={(e) => {
                const reading = displayReading(e.target.value)
                if (reading !== value) update(reading)
              }} />
          )}
        </td>
      )
    })
  }

  return (
    <>
      {sampleCells('measured', '供应商')}
      <td><input aria-label={`第${number}项供应商 V++`} value={row.supplierVpp || ''} onChange={(e) => set({ supplierVpp: e.target.value })} /></td>
      {sampleCells('incoming', '进料')}
      <td><input aria-label={`第${number}项进料 V++`} value={row.incomingVpp || ''} onChange={(e) => set({ incomingVpp: e.target.value })} /></td>
      <td><input aria-label={`第${number}项进料检测方法`} value={row.incomingMethod || ''} onChange={(e) => set({ incomingMethod: e.target.value })} /></td>
    </>
  )
}

function RemoveRow({ label, remove }: { label: string; remove: () => void }) {
  return (
    <button type="button" aria-label={label} title={label} onClick={(e) => { e.stopPropagation(); remove() }}
      className="h-6 w-full text-[12px] text-[var(--color-ink-4)] hover:text-[var(--color-overdue)]">
      ✕
    </button>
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
  const widths = [
    5, 10, 10, 7, 7, 6, 10, 13,
    ...SAMPLE_NUMBERS.map(() => 7), 7,
    ...SAMPLE_NUMBERS.map(() => 7), 7, 10,
  ]
  const last = widths.length
  const supplier = FORM_REQUIREMENT_COUNT + 2
  const supplierEnd = supplier + INSPECTION_SAMPLES
  const receiving = supplierEnd + 1
  const drawingRows = pic ? 2 : 0
  const titleRow = drawingRows + 1
  const metadataRow = titleRow + 2
  const groupRow = metadataRow + 1
  const sampleGroupRow = groupRow + 1
  const columnHeaderRow = sampleGroupRow + 1

  const margins = { left: 0.3, right: 0.3, top: 0.3, bottom: 0.4, header: 0, footer: 0.15 }
  const wb = new ExcelJS.Workbook()
  const ws = wb.addWorksheet(REPORT_TITLE, {
    views: [{ showGridLines: false }],
    headerFooter: { oddFooter: '&R第 &P 页／共 &N 页' },
    pageSetup: {
      paperSize: 9, orientation: 'portrait', fitToPage: true, fitToWidth: 1, fitToHeight: 0,
      printTitlesRow: `${groupRow}:${columnHeaderRow}`,
      horizontalCentered: true,
      margins,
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
  box(titleRow, 1, third, BRAND.legalName, { ...unruled, left: true, bold: true })
  box(titleRow, third + 1, last - third, REPORT_TITLE, { ...unruled, size: 18, bold: true })
  box(titleRow, last - 2, last, '版本　' + (s.formRevision || ''))
  ws.getRow(titleRow).height = 24
  box(titleRow + 1, third + 1, last, '订单号　' + (s.orderNo || '__________') + '　　　　生产批次　' + (s.batchNo || '__________'), unruled)
  const metadata = formDetails(s)
  metadata.forEach(([label, value], i) => {
    const from = Math.floor(i * last / metadata.length) + 1
    const to = Math.floor((i + 1) * last / metadata.length)
    box(metadataRow, from, to, label + '　' + value, { ...unruled, left: true })
  })
  ws.getRow(metadataRow).height = 24

  box(groupRow, 1, supplier - 1, '检验规范', { bold: true })
  box(groupRow, supplier, supplierEnd, '供应商检验', { bold: true, divider: true })
  box(groupRow, receiving, last, '进料检验', { bold: true, divider: true })
  for (const [column, label] of [
    [1, '序号'], [2, '检验项目'], [6, '加严项'], [7, '关键特性'], [8, '检查仪器及检查方法'],
  ] as const) {
    box(sampleGroupRow, column, column, label, { end: columnHeaderRow, bold: true })
  }
  box(sampleGroupRow, 3, 5, '标准规格', { bold: true })
  box(sampleGroupRow, supplier, supplierEnd, '供应商填写', { divider: true })
  box(sampleGroupRow, receiving, last, '收货方填写', { divider: true })
  FORM_SPEC_LABELS.forEach((label, i) => box(columnHeaderRow, i + 3, i + 3, label))
  for (let c = supplier; c < supplierEnd; c++) box(columnHeaderRow, c, c, c - supplier + 1, { divider: c === supplier })
  box(columnHeaderRow, supplierEnd, supplierEnd, 'V++')
  for (let c = receiving; c < last - 1; c++) box(columnHeaderRow, c, c, c - receiving + 1, { divider: c === receiving })
  box(columnHeaderRow, last - 1, last - 1, 'V++')
  box(columnHeaderRow, last, last, '检测方法')

  let r = columnHeaderRow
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
    row.measured.forEach((value, i) => box(r, supplier + i, supplier + i, value, { failed: row.failures[i], divider: i === 0 }))
    box(r, supplierEnd, supplierEnd, row.supplierVpp)
    row.incoming.forEach((value, i) => box(r, receiving + i, receiving + i, value, { failed: row.incomingFailures[i], divider: i === 0 }))
    box(r, last - 1, last - 1, row.incomingVpp)
    box(r, last, last, row.incomingMethod)
    if (row.mergedSpec) {
      for (const n of SAMPLE_NUMBERS) {
        for (const start of [supplier, receiving]) {
          ws.getCell(r, start + n - 1).dataValidation = {
            type: 'list', allowBlank: true, formulae: ['"OK,NG"'],
            showErrorMessage: true, errorTitle: '检验结果', error: '请选择合格或不合格。',
          }
        }
      }
    }
    const lines = Math.max(
      Math.ceil(row.spec.length / (row.mergedSpec ? 12 : 6)),
      Math.ceil(row.method.length / 6),
      Math.ceil(row.incomingMethod.length / 4),
    )
    ws.getRow(r).height = Math.min(405, Math.max(16, lines * 12))
  }

  const signoff = s.signoff ?? {}
  const blank = '＿＿＿＿'
  FORM_NOTES.forEach((note, i) => box(++r, 1, last, (i + 1) + '．' + note, { left: true }))
  const middle = Math.floor(last / 2)
  TIGHTENING_SLOTS.forEach((slot) => {
    const entry = signoff.tightening?.[slot] ?? EMPTY_TIGHTENING_PERIOD
    if (slot % 2 === 0) r++
    const dates = `加严项序号　${entry.number || blank}　起始日期　${entry.start || blank}　结束日期　${entry.end || blank}`
    box(r, slot % 2 === 0 ? 1 : middle + 1, slot % 2 === 0 ? middle : last, dates, { left: true })
  })
  const remarks = formRemarks(s)
  if (remarks) {
    box(++r, 1, last, '备注　' + remarks, { left: true })
    ws.getRow(r).height = Math.min(405, Math.max(16, 12 * remarks.split('\n').reduce((lines, line) => lines + Math.max(1, Math.ceil(line.length / 72)), 0)))
  }
  const verdict = sheetVerdict(s)
  const quarter = Math.floor(last / 4)
  for (let row = r + 1; row <= r + 3; row++) ws.getRow(row).height = 28
  box(++r, 1, quarter, '检验规范审批', { bold: true, end: r + 2 })
  box(r, quarter + 1, middle, '客户　' + s.customer, { left: true })
  box(r, middle + 1, last - quarter, `客户质量审核／日期　${signoff.customerReviewer || blank}　${signoff.customerReviewedAt || blank}`, { left: true })
  box(r, last - quarter + 1, last, '收货检验结果确认', { bold: true })
  box(++r, quarter + 1, middle, '供应商　' + (s.supplier || ''), { left: true })
  box(r, middle + 1, last - quarter, `供应商质量经理／日期　${signoff.supplierReviewer || blank}　${signoff.supplierReviewedAt || blank}`, { left: true })
  const passed = signoff.receivingResult === 'OK' ? '☑' : '□'
  const failed = signoff.receivingResult === 'NG' ? '☑' : '□'
  box(r, last - quarter + 1, last, `${passed} 合格　${failed} 不合格　说明　${signoff.receivingNote || blank}`, { left: true })
  box(++r, quarter + 1, middle, '供应商结论　' + (verdict || ''), { left: true, failed: verdict === '不合格' })
  box(r, middle + 1, last - quarter, '检验员／日期　' + s.inspector + '　' + s.inspectedAt, { left: true })
  box(r, last - quarter + 1, last, `收货检验员／日期　${signoff.receivingInspector || blank}　${signoff.receivingAt || blank}`, { left: true })
  box(++r, 1, last, '工单号　' + s.jobNo + '　　图纸编号　' + s.drawingNo + '　　材料　' + s.material, { left: true })
  box(++r, 1, middle, '发布日期　' + (signoff.releasedAt || blank), { left: true })
  box(r, middle + 1, last, `文件编号／版本号　${signoff.documentNo || blank} ／ ${s.formRevision || blank}`, { left: true })

  if (pic) {
    const pixelsPerInch = 96
    const pointsPerInch = 72
    const paperWidth = (210 / 25.4 - margins.left - margins.right) * pixelsPerInch
    const paperHeight = (297 / 25.4 - margins.top - margins.bottom) * pixelsPerInch
    // 按表格缩到一页宽的比例，换算首张纸可容纳的工作表高度。
    const columnPixels = widths.map((width) => width * 7)
    const sheetWidth = columnPixels.reduce((total, width) => total + width, 0)
    const printScale = Math.min(1, paperWidth / sheetWidth)
    const pageHeight = paperHeight / printScale
    let tablePoints = 0
    for (let row = titleRow; row <= r; row++) {
      tablePoints += ws.getRow(row).height ?? ws.properties.defaultRowHeight
    }
    const tableHeight = tablePoints * pixelsPerInch / pointsPerInch
    const gap = 12
    // 表格较短时给图纸更多空间，项目较多时优先留给表格。
    const drawingHeight = Math.max(pageHeight * 0.28, Math.min(pageHeight * 0.44, pageHeight - tableHeight))
    const scale = Math.min(1, sheetWidth / pic.w, (drawingHeight - gap) / pic.h)
    const width = Math.max(1, Math.floor(pic.w * scale))
    const height = Math.max(1, Math.floor(pic.h * scale))
    const rowHeight = (height + gap) * pointsPerInch / pixelsPerInch / drawingRows
    for (let row = 1; row <= drawingRows; row++) ws.getRow(row).height = rowHeight

    const left = (sheetWidth - width) / 2
    let col = 0
    let offset = 0
    while (offset + columnPixels[col] / 2 < left) {
      offset += columnPixels[col]
      col++
    }
    const drawingId = wb.addImage({ base64: pic.base64, extension: 'png' })
    ws.addImage(drawingId, { tl: { col, row: 0 }, ext: { width, height }, editAs: 'oneCell' })
  }

  ws.pageSetup.printArea = `A1:${ws.getCell(r, last).address}`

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
