'use client'

import Link from 'next/link'
import { useRef, useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { formatCny, type VoucherFile } from '@/lib/data'
import { withBase } from '@/lib/base-path'
import { proxiedStorageUrl } from '@/lib/storage-url'
import { usePasteImage } from '@/app/_paste_image'
import { PhotoViewer } from '@/app/_photo_viewer'
import { mutate, MUTATED_EVENT } from '@/lib/mutate'
import { showToast } from '@/app/_toast'
import { EditableText } from '@/app/_editable'
import type { CanteenPatch, CanteenRow } from '@/lib/canteen'

// 食堂 —— 按日期记采购: 一笔一行, 一天一个小计, 顶上是这个月的合计。老板和
// 于海伟看, 于海伟记 (lib/canteen)。数量 × 单价都填了金额自己算, 不然直接填
// 金额。记完、改完页面自己刷新 (app/_auto_refresh)。

const WEEK = ['日', '一', '二', '三', '四', '五', '六']
const COLS = 'grid-cols-[minmax(0,1.4fr)_64px_52px_76px_96px_minmax(0,1fr)_112px_24px]'

const num = (s: string): number | undefined => {
  const t = s.trim()
  if (!t) return undefined
  const n = Number(t)
  return Number.isFinite(n) && n >= 0 ? n : undefined
}

// 清空一格要发 null 过去 (undefined 在路上会被丢掉, 等于没改)。
const clearable = (k: 'qty' | 'unitPrice', v: number | undefined): CanteenPatch =>
  ({ [k]: v ?? null }) as unknown as CanteenPatch

function dayLabel(ymd: string): string {
  const w = new Date(`${ymd}T12:00:00+08:00`).getUTCDay()
  return `${Number(ymd.slice(5, 7))}月${Number(ymd.slice(8, 10))}日 周${WEEK[w]}`
}

export function CanteenBoard({
  month,
  rows,
  todayStr,
  canEdit,
}: {
  month: string
  rows: CanteenRow[]
  todayStr: string
  canEdit: boolean
}) {
  const [y, m] = month.split('-').map(Number)
  const shift = (d: number) => new Date(Date.UTC(y, m - 1 + d, 1)).toISOString().slice(0, 7)
  const total = rows.reduce((s, r) => s + r.amountCny, 0)

  const days: { date: string; rows: CanteenRow[]; sum: number }[] = []
  for (const r of rows) {
    let d = days.find((x) => x.date === r.date)
    if (!d) {
      d = { date: r.date, rows: [], sum: 0 }
      days.push(d)
    }
    d.rows.push(r)
    d.sum += r.amountCny
  }

  const patch = async (id: string, p: CanteenPatch) => {
    try {
      await mutate({ kind: 'updateCanteenRow', id, patch: p })
    } catch (e) {
      showToast(e instanceof Error ? e.message : '改不了', 'warning')
      throw e
    }
  }

  return (
    <div>
      <div className="mb-5 flex flex-wrap items-baseline gap-x-6 gap-y-2">
        <div className="flex items-center gap-1">
          <Link
            href={`/finance?tab=canteen&cm=${shift(-1)}`}
            aria-label="上一月"
            className="px-1.5 text-[15px] text-[var(--color-ink-3)] hover:text-[var(--color-ink)]"
          >
            ‹
          </Link>
          <span className="min-w-[92px] text-center text-[14px] font-semibold tabular-nums text-[var(--color-ink)]">
            {y}年{m}月
          </span>
          <Link
            href={`/finance?tab=canteen&cm=${shift(1)}`}
            aria-label="下一月"
            className="px-1.5 text-[15px] text-[var(--color-ink-3)] hover:text-[var(--color-ink)]"
          >
            ›
          </Link>
        </div>
        <span className="ml-auto flex items-baseline gap-2">
          <span className="label">本月合计</span>
          <span className="mono text-[22px] font-semibold tabular-nums text-[var(--color-ink)]">
            {formatCny(total)}
          </span>
          <span className="text-[12px] text-[var(--color-ink-3)]">{rows.length} 笔</span>
        </span>
      </div>

      {canEdit && <AddRow todayStr={todayStr} month={month} />}

      <div className="overflow-hidden rounded-[2px] border border-[var(--color-border)] bg-[var(--color-surface)]">
        <div className={`hidden ${COLS} items-center gap-3 border-b border-[var(--color-border)] bg-[#f5f3ed] px-5 py-2 md:grid`}>
          <span className="label">品名</span>
          <span className="label text-right">数量</span>
          <span className="label">单位</span>
          <span className="label text-right">单价</span>
          <span className="label text-right">金额</span>
          <span className="label">备注</span>
          <span className="label">凭证</span>
          <span />
        </div>
        {days.length === 0 ? (
          <p className="px-5 py-12 text-center text-[13px] text-[var(--color-ink-3)]">这个月还没有记</p>
        ) : (
          days.map((d) => (
            <div key={d.date} className="border-b border-[var(--color-border)] last:border-b-0">
              <div className="flex items-baseline justify-between bg-[var(--color-bg)] px-5 py-1.5">
                <span className="text-[12.5px] font-medium text-[var(--color-ink-2)]">{dayLabel(d.date)}</span>
                <span className="text-[12px] text-[var(--color-ink-3)]">
                  小计 <span className="mono font-medium text-[var(--color-ink)]">{formatCny(d.sum)}</span>
                </span>
              </div>
              {d.rows.map((r) => (
                <Line key={r.id} r={r} canEdit={canEdit} onPatch={(p) => patch(r.id, p)} />
              ))}
            </div>
          ))
        )}
      </div>
    </div>
  )
}

function Line({
  r,
  canEdit,
  onPatch,
}: {
  r: CanteenRow
  canEdit: boolean
  onPatch: (p: CanteenPatch) => Promise<void>
}) {
  const [armed, setArmed] = useState(false)
  const [pending, start] = useTransition()
  const auto = r.qty !== undefined && r.unitPrice !== undefined
  const n = (v?: number) => (v === undefined ? '' : String(v))
  const cell = 'text-[13px] text-[var(--color-ink)]'
  if (!canEdit)
    return (
      <div className={`grid ${COLS} items-baseline gap-3 px-5 py-2 text-[13px]`}>
        <span className="text-[var(--color-ink)]">{r.item}</span>
        <span className="mono text-right">{n(r.qty)}</span>
        <span>{r.unit}</span>
        <span className="mono text-right">{n(r.unitPrice)}</span>
        <span className="mono text-right font-medium">{formatCny(r.amountCny)}</span>
        <span className="text-[12.5px] text-[var(--color-ink-3)]">{r.note}</span>
        <Vouchers row={r} canEdit={false} />
        <span />
      </div>
    )
  return (
    <div className={`grid ${COLS} items-baseline gap-3 px-5 py-1.5`}>
      <EditableText value={r.item} className={cell} onSave={(v) => onPatch({ item: v })} />
      <EditableText mono align="right" value={n(r.qty)} className={cell} onSave={(v) => onPatch(clearable('qty', num(v)))} />
      <EditableText value={r.unit} className={cell} onSave={(v) => onPatch({ unit: v })} />
      <EditableText mono align="right" value={n(r.unitPrice)} className={cell} onSave={(v) => onPatch(clearable('unitPrice', num(v)))} />
      {auto ? (
        <span className="mono text-right text-[13px] font-medium text-[var(--color-ink)]">{formatCny(r.amountCny)}</span>
      ) : (
        <EditableText
          mono
          align="right"
          value={n(r.amountCny)}
          className={`${cell} font-medium`}
          onSave={(v) => onPatch({ amountCny: num(v) ?? 0 })}
        />
      )}
      <EditableText value={r.note} className="text-[12.5px] text-[var(--color-ink-2)]" onSave={(v) => onPatch({ note: v })} />
      <Vouchers row={r} canEdit />
      <button
        type="button"
        disabled={pending}
        onClick={() => {
          if (!armed) {
            setArmed(true)
            window.setTimeout(() => setArmed(false), 3000)
            return
          }
          start(async () => {
            try {
              await mutate({ kind: 'deleteCanteenRow', id: r.id })
            } catch (e) {
              showToast(e instanceof Error ? e.message : '删不掉', 'warning')
            }
          })
        }}
        title={armed ? '再点一下删掉' : '删掉这一笔'}
        className={`text-right text-[12px] ${armed ? 'font-medium text-[var(--color-overdue)]' : 'text-[var(--color-ink-4)] hover:text-[var(--color-overdue)]'}`}
      >
        {armed ? '删' : '×'}
      </button>
    </div>
  )
}

// 采购凭证 —— 小票、收据、付款截图。缩略图点开看大图 (PDF 新窗口开); 记账
// 的人点「＋」选文件, 或者鼠标停在这一格上 Ctrl+V 贴截图。
function Vouchers({ row, canEdit }: { row: CanteenRow; canEdit: boolean }) {
  const router = useRouter()
  const zone = useRef<HTMLDivElement>(null)
  const pick = useRef<HTMLInputElement>(null)
  const [busy, setBusy] = useState(false)
  const [viewing, setViewing] = useState<number | null>(null)
  const files = row.files ?? []
  const isPdf = (f: VoucherFile) => /\.pdf$/i.test(f.filename) || f.contentType === 'application/pdf'
  const images = files.filter((f) => !isPdf(f))

  const add = async (fs: File[]) => {
    if (fs.length === 0) return
    setBusy(true)
    try {
      const fd = new FormData()
      fd.append('id', row.id)
      for (const f of fs) fd.append('file', f, f.name)
      const res = await fetch(withBase('/api/canteen-file'), { method: 'POST', body: fd })
      const d = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string }
      if (!d.ok) throw new Error(d.error ?? '传不上')
      router.refresh()
    } catch (e) {
      showToast(e instanceof Error ? e.message : '传不上', 'warning')
    } finally {
      setBusy(false)
    }
  }
  usePasteImage(zone, (f) => void add([f]), canEdit && !busy)

  const remove = async (fileId: string) => {
    if (!window.confirm('删掉这张凭证？')) return
    const res = await fetch(
      withBase(`/api/canteen-file?id=${encodeURIComponent(row.id)}&fileId=${encodeURIComponent(fileId)}`),
      { method: 'DELETE' },
    ).catch(() => null)
    const d = (await res?.json().catch(() => ({}))) as { ok?: boolean; error?: string } | undefined
    if (!d?.ok) showToast(d?.error ?? '删不掉', 'warning')
    router.refresh()
  }

  return (
    <div
      ref={zone}
      tabIndex={canEdit ? -1 : undefined}
      title={canEdit ? '点＋选文件，或者鼠标停在这里 Ctrl+V 粘贴截图' : undefined}
      className="flex flex-wrap items-center gap-1 outline-none"
    >
      {files.map((f) => (
        <span key={f.id} className="group/v relative">
          {isPdf(f) ? (
            <a
              href={proxiedStorageUrl(f.url)}
              target="_blank"
              rel="noopener"
              title={f.filename}
              className="flex h-7 w-7 items-center justify-center rounded-[2px] border border-[var(--color-border)] text-[9px] text-[var(--color-ink-3)]"
            >
              PDF
            </a>
          ) : (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={proxiedStorageUrl(f.url)}
              alt={f.filename}
              title={`${f.filename} — 点开放大`}
              onClick={() => setViewing(images.findIndex((x) => x.id === f.id))}
              className="h-7 w-7 cursor-zoom-in rounded-[2px] border border-[var(--color-border)] object-cover"
            />
          )}
          {canEdit && (
            <button
              type="button"
              onClick={() => void remove(f.id)}
              aria-label="删掉这张凭证"
              className="absolute -right-1 -top-1 hidden h-[14px] w-[14px] items-center justify-center rounded-full bg-[var(--color-ink)] text-[8px] leading-none text-[var(--color-surface)] group-hover/v:flex"
            >
              ✕
            </button>
          )}
        </span>
      ))}
      {canEdit && (
        <>
          <input
            ref={pick}
            type="file"
            multiple
            accept="image/*,application/pdf"
            className="hidden"
            onChange={(e) => {
              const fs = Array.from(e.target.files ?? [])
              e.target.value = ''
              void add(fs)
            }}
          />
          <button
            type="button"
            disabled={busy}
            onClick={() => pick.current?.click()}
            className="flex h-7 min-w-7 items-center justify-center rounded-[2px] border border-dashed border-[var(--color-border-strong)] px-1.5 text-[12px] text-[var(--color-ink-3)] hover:border-[var(--color-ink)] hover:text-[var(--color-ink)] disabled:opacity-50"
          >
            {busy ? '…' : '＋'}
          </button>
        </>
      )}
      {viewing !== null && viewing >= 0 && (
        <PhotoViewer
          items={images.map((f) => ({ url: f.url, filename: f.filename }))}
          start={viewing}
          onClose={() => setViewing(null)}
        />
      )}
    </div>
  )
}

// 记一笔 —— 日期默认今天 (看的不是这个月就默认那个月 1 号), 回车也能记。
function AddRow({ todayStr, month }: { todayStr: string; month: string }) {
  const [date, setDate] = useState(todayStr.startsWith(month) ? todayStr : `${month}-01`)
  const [item, setItem] = useState('')
  const [qty, setQty] = useState('')
  const [unit, setUnit] = useState('')
  const [price, setPrice] = useState('')
  const [amount, setAmount] = useState('')
  const [note, setNote] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [pending, start] = useTransition()
  const q = num(qty)
  const p = num(price)
  const auto = q !== undefined && p !== undefined
  const shown = auto ? String(Math.round(q * p * 100) / 100) : amount

  const submit = () => {
    if (!item.trim()) return setError('写一下买的是什么')
    if (!(num(shown) ?? 0)) return setError('金额要填（或者填数量和单价）')
    setError(null)
    start(async () => {
      try {
        await mutate({
          kind: 'addCanteenRow',
          input: { date, item, qty: q, unit, unitPrice: p, amountCny: num(shown), note },
        })
        setItem('')
        setQty('')
        setPrice('')
        setAmount('')
        setNote('')
      } catch (e) {
        setError(e instanceof Error ? e.message : '记不上')
      }
    })
  }
  // 认凭证 —— 传一张小票 (或者鼠标停在这一栏上 Ctrl+V 贴截图), 机器先列出来。
  const box = useRef<HTMLDivElement>(null)
  const scanPick = useRef<HTMLInputElement>(null)
  const [scanning, setScanning] = useState(false)
  const [scan, setScan] = useState<{ file: File; date: string; items: ScanDraft[] } | null>(null)
  const startScan = async (file: File) => {
    setError(null)
    setScanning(true)
    try {
      const fd = new FormData()
      fd.append('file', file, file.name || '凭证.png')
      fd.append('mode', 'read')
      const res = await fetch(withBase('/api/canteen-scan'), { method: 'POST', body: fd })
      const d = (await res.json().catch(() => ({}))) as {
        ok?: boolean
        error?: string
        date?: string | null
        items?: { item: string; qty: number | null; unit: string | null; unitPrice: number | null; amountCny: number | null }[]
      }
      if (!d.ok) throw new Error(d.error ?? '识别不出来')
      const items = (d.items ?? []).map((x, i) => ({
        key: i,
        item: x.item,
        qty: x.qty === null ? '' : String(x.qty),
        unit: x.unit ?? '',
        price: x.unitPrice === null ? '' : String(x.unitPrice),
        amount: x.amountCny === null ? '' : String(x.amountCny),
      }))
      if (items.length === 0) throw new Error('这张凭证上没认出买了什么 —— 换一张清楚点的，或者手记')
      setScan({ file, date: d.date || date, items })
    } catch (e) {
      setError(e instanceof Error ? e.message : '识别不出来')
    } finally {
      setScanning(false)
    }
  }
  usePasteImage(box, (f) => void startScan(f), !scanning && !scan)

  const inp =
    'h-9 rounded-[2px] border border-[var(--color-border)] bg-[var(--color-bg)] px-2.5 text-[13px] text-[var(--color-ink)] outline-none placeholder:text-[var(--color-ink-4)] focus:border-[var(--color-border-strong)]'
  return (
    <div
      ref={box}
      tabIndex={-1}
      className="mb-5 rounded-[2px] border border-[var(--color-border)] bg-[var(--color-surface)] px-4 py-3 outline-none md:px-5"
    >
      <div
        className="flex flex-wrap items-center gap-2"
        onKeyDown={(e) => {
          if (e.key === 'Enter' && !e.nativeEvent.isComposing) submit()
        }}
      >
        <input type="date" value={date} onChange={(e) => e.target.value && setDate(e.target.value)} className={`${inp} mono w-[140px]`} />
        <input value={item} onChange={(e) => setItem(e.target.value)} placeholder="品名" className={`${inp} min-w-[140px] flex-1`} />
        <input value={qty} onChange={(e) => setQty(e.target.value)} placeholder="数量" inputMode="decimal" className={`${inp} mono w-[72px] text-right`} />
        <input value={unit} onChange={(e) => setUnit(e.target.value)} placeholder="单位" className={`${inp} w-[60px]`} />
        <input value={price} onChange={(e) => setPrice(e.target.value)} placeholder="单价" inputMode="decimal" className={`${inp} mono w-[80px] text-right`} />
        <input
          value={shown}
          onChange={(e) => setAmount(e.target.value)}
          readOnly={auto}
          placeholder="金额"
          inputMode="decimal"
          className={`${inp} mono w-[96px] text-right ${auto ? 'text-[var(--color-ink-3)]' : ''}`}
        />
        <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="备注" className={`${inp} min-w-[120px] flex-1`} />
        <button
          type="button"
          onClick={submit}
          disabled={pending}
          className="h-9 shrink-0 rounded-[2px] bg-[var(--color-ink)] px-4 text-[13px] font-medium text-[var(--color-surface)] hover:opacity-85 disabled:opacity-50"
        >
          {pending ? '记入中…' : '记一笔'}
        </button>
        <input
          ref={scanPick}
          type="file"
          accept="image/*,application/pdf"
          className="hidden"
          onChange={(e) => {
            const f = e.target.files?.[0]
            e.target.value = ''
            if (f) void startScan(f)
          }}
        />
        <button
          type="button"
          onClick={() => scanPick.current?.click()}
          disabled={scanning}
          title="传一张小票、收据、送货单，自动列出买了什么；也可以截图后鼠标停在这一栏上 Ctrl+V"
          className="h-9 shrink-0 rounded-[2px] border border-dashed border-[var(--color-border-strong)] px-3 text-[12.5px] text-[var(--color-ink-2)] hover:border-[var(--color-ink)] hover:text-[var(--color-ink)] disabled:opacity-50"
        >
          {scanning ? '识别中…' : '识别凭证'}
        </button>
      </div>
      {error && <p className="mt-2 text-[12px] text-[var(--color-overdue)]">{error}</p>}
      {scan && <ScanPanel scan={scan} onChange={setScan} onDone={() => setScan(null)} />}
    </div>
  )
}

type ScanDraft = { key: number; item: string; qty: string; unit: string; price: string; amount: string }

const scanAmount = (d: ScanDraft): number | undefined => {
  const q = num(d.qty)
  const p = num(d.price)
  return q !== undefined && p !== undefined ? Math.round(q * p * 100) / 100 : num(d.amount)
}

// 认出来的清单 —— 每一格都能改, 不要的 × 掉, 点「记入」一次记进去, 这张凭
// 证挂在每一笔上。
function ScanPanel({
  scan,
  onChange,
  onDone,
}: {
  scan: { file: File; date: string; items: ScanDraft[] }
  onChange: (s: { file: File; date: string; items: ScanDraft[] } | null) => void
  onDone: () => void
}) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const set = (key: number, p: Partial<ScanDraft>) =>
    onChange({ ...scan, items: scan.items.map((x) => (x.key === key ? { ...x, ...p } : x)) })
  const ok = scan.items.filter((x) => x.item.trim() && (scanAmount(x) ?? 0) > 0)
  const total = ok.reduce((s, x) => s + (scanAmount(x) ?? 0), 0)
  const save = async () => {
    if (ok.length === 0) return setError('每一行要有品名和金额')
    setBusy(true)
    setError(null)
    try {
      const fd = new FormData()
      fd.append('file', scan.file, scan.file.name || '凭证.png')
      fd.append('mode', 'save')
      fd.append(
        'rows',
        JSON.stringify(
          ok.map((x) => ({
            date: scan.date,
            item: x.item,
            qty: num(x.qty),
            unit: x.unit,
            unitPrice: num(x.price),
            amountCny: scanAmount(x),
          })),
        ),
      )
      const res = await fetch(withBase('/api/canteen-scan'), { method: 'POST', body: fd })
      const d = (await res.json().catch(() => ({}))) as { ok?: boolean; count?: number; error?: string }
      if (!d.ok) throw new Error(d.error ?? '记不上')
      showToast(`记入 ${d.count ?? ok.length} 笔`, 'success')
      onDone()
      window.dispatchEvent(new Event(MUTATED_EVENT))
    } catch (e) {
      setError(e instanceof Error ? e.message : '记不上')
    } finally {
      setBusy(false)
    }
  }
  const cell =
    'h-8 w-full rounded-[2px] border border-[var(--color-border)] bg-[var(--color-bg)] px-2 text-[12.5px] text-[var(--color-ink)] outline-none focus:border-[var(--color-border-strong)]'
  return (
    <div className="mt-3 border-t border-[var(--color-border)] pt-3">
      <div className="mb-2 flex flex-wrap items-center gap-3 text-[12.5px] text-[var(--color-ink-2)]">
        <span className="font-medium text-[var(--color-ink)]">认出 {scan.items.length} 样</span>
        <span>日期</span>
        <input
          type="date"
          value={scan.date}
          onChange={(e) => e.target.value && onChange({ ...scan, date: e.target.value })}
          className={`${cell} mono w-[140px]`}
        />
        <span className="text-[var(--color-ink-4)]">不对的改一改，不要的点 ×</span>
      </div>
      <div className="flex flex-col gap-1.5">
        {scan.items.map((x) => (
          <div key={x.key} className="grid grid-cols-[minmax(0,1fr)_64px_52px_76px_92px_20px] items-center gap-2">
            <input value={x.item} onChange={(e) => set(x.key, { item: e.target.value })} placeholder="品名" className={cell} />
            <input value={x.qty} onChange={(e) => set(x.key, { qty: e.target.value })} placeholder="数量" inputMode="decimal" className={`${cell} mono text-right`} />
            <input value={x.unit} onChange={(e) => set(x.key, { unit: e.target.value })} placeholder="单位" className={cell} />
            <input value={x.price} onChange={(e) => set(x.key, { price: e.target.value })} placeholder="单价" inputMode="decimal" className={`${cell} mono text-right`} />
            <input
              value={num(x.qty) !== undefined && num(x.price) !== undefined ? String(scanAmount(x) ?? '') : x.amount}
              onChange={(e) => set(x.key, { amount: e.target.value })}
              readOnly={num(x.qty) !== undefined && num(x.price) !== undefined}
              placeholder="金额"
              inputMode="decimal"
              className={`${cell} mono text-right`}
            />
            <button
              type="button"
              onClick={() => onChange({ ...scan, items: scan.items.filter((y) => y.key !== x.key) })}
              aria-label="不要这一样"
              className="text-[13px] text-[var(--color-ink-4)] hover:text-[var(--color-overdue)]"
            >
              ×
            </button>
          </div>
        ))}
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-3">
        <button
          type="button"
          onClick={() => void save()}
          disabled={busy || ok.length === 0}
          className="h-9 rounded-[2px] bg-[var(--color-ink)] px-4 text-[13px] font-medium text-[var(--color-surface)] hover:opacity-85 disabled:opacity-50"
        >
          {busy ? '记入中…' : `记入 ${ok.length} 笔`}
        </button>
        <button type="button" onClick={() => onChange(null)} disabled={busy} className="text-[12.5px] text-[var(--color-ink-3)] hover:text-[var(--color-ink)]">
          取消
        </button>
        <span className="ml-auto text-[12.5px] text-[var(--color-ink-3)]">
          合计 <span className="mono font-medium text-[var(--color-ink)]">{formatCny(total)}</span>
        </span>
        {error && <span className="w-full text-[12px] text-[var(--color-overdue)]">{error}</span>}
      </div>
    </div>
  )
}
