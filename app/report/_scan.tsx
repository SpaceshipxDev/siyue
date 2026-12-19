'use client'

import { useRef, useState } from 'react'
import { withBase } from '@/lib/base-path'
import { usePasteImage } from '@/app/_paste_image'
import { showToast } from '@/app/_toast'

// 报工 · 识图 (于海伟 2026-12-19) —— 车间的报工单拍一张传上来 (点一下选、拖进
// 来、或者截图后 Ctrl+V), 认成一张表。格子都能点着改, 删掉认错的行; 好了就
// 复制 (贴进 Excel / 微信) 或者导出 Excel。只认不记 —— 不动报工数据, 刷新就清。

type Table = { title: string; headers: string[]; rows: string[][] }
type Scan = {
  id: number
  name: string
  preview: string
  status: 'reading' | 'done' | 'failed'
  error?: string
  table?: Table
}

let seq = 0

export function ReportScan() {
  const [scans, setScans] = useState<Scan[]>([])
  const [over, setOver] = useState(false)
  const box = useRef<HTMLDivElement>(null)
  const pick = useRef<HTMLInputElement>(null)

  const patch = (id: number, p: Partial<Scan>) =>
    setScans((list) => list.map((s) => (s.id === id ? { ...s, ...p } : s)))

  const read = async (file: File) => {
    const id = ++seq
    const name = file.name || '截图'
    const preview = file.type.startsWith('image/') ? URL.createObjectURL(file) : ''
    // 新认的放最上面 —— 一眼就看到刚传的那张。
    setScans((list) => [{ id, name, preview, status: 'reading' }, ...list])
    try {
      const fd = new FormData()
      fd.append('file', file, file.name || '截图.png')
      const res = await fetch(withBase('/api/report-scan'), { method: 'POST', body: fd })
      const d = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string; table?: Table }
      if (!d.ok || !d.table) throw new Error(d.error ?? '识别不出来')
      patch(id, { status: 'done', table: d.table })
    } catch (e) {
      patch(id, { status: 'failed', error: e instanceof Error ? e.message : '识别不出来' })
    }
  }
  const readAll = (files: FileList | File[]) => {
    for (const f of Array.from(files)) {
      if (f.type.startsWith('image/') || f.type === 'application/pdf' || /\.pdf$/i.test(f.name)) void read(f)
    }
  }
  usePasteImage(box, (f) => void read(f))

  const remove = (id: number) =>
    setScans((list) => {
      const s = list.find((x) => x.id === id)
      if (s?.preview) URL.revokeObjectURL(s.preview)
      return list.filter((x) => x.id !== id)
    })

  return (
    <div ref={box} tabIndex={-1} className="outline-none">
      <input
        ref={pick}
        type="file"
        accept="image/*,application/pdf"
        multiple
        className="hidden"
        onChange={(e) => {
          if (e.target.files) readAll(e.target.files)
          e.target.value = ''
        }}
      />
      <button
        type="button"
        onClick={() => pick.current?.click()}
        onDragOver={(e) => {
          e.preventDefault()
          setOver(true)
        }}
        onDragLeave={() => setOver(false)}
        onDrop={(e) => {
          e.preventDefault()
          setOver(false)
          readAll(e.dataTransfer.files)
        }}
        className={`w-full rounded-[2px] border border-dashed px-6 py-10 text-center transition-colors ${
          over
            ? 'border-[var(--color-ink)] bg-[var(--color-active-bg)]'
            : 'border-[var(--color-border-strong)] bg-[var(--color-surface)] hover:border-[var(--color-ink)]'
        }`}
      >
        <p className="text-[15px] font-medium text-[var(--color-ink)]">拍照或选一张报工单</p>
        <p className="mt-1.5 text-[12.5px] text-[var(--color-ink-3)]">
          可以一次选好几张 · 也可以拖进来，或者截图后直接 Ctrl+V
        </p>
      </button>

      <div className="mt-8 flex flex-col gap-8">
        {scans.map((s) => (
          <ScanCard
            key={s.id}
            scan={s}
            onChange={(table) => patch(s.id, { table })}
            onRemove={() => remove(s.id)}
          />
        ))}
      </div>
    </div>
  )
}

function ScanCard({
  scan,
  onChange,
  onRemove,
}: {
  scan: Scan
  onChange: (t: Table) => void
  onRemove: () => void
}) {
  const t = scan.table
  const [zoom, setZoom] = useState(false)

  const setCell = (r: number, c: number, v: string) =>
    t && onChange({ ...t, rows: t.rows.map((row, i) => (i === r ? row.map((x, j) => (j === c ? v : x)) : row)) })
  const setHead = (c: number, v: string) =>
    t && onChange({ ...t, headers: t.headers.map((x, j) => (j === c ? v : x)) })
  const dropRow = (r: number) => t && onChange({ ...t, rows: t.rows.filter((_, i) => i !== r) })
  const addRow = () => t && onChange({ ...t, rows: [...t.rows, t.headers.map(() => '')] })

  const copy = async () => {
    if (!t) return
    const line = (cells: string[]) => cells.map((x) => x.replace(/[\t\n]/g, ' ')).join('\t')
    const text = [...(t.title ? [t.title] : []), line(t.headers), ...t.rows.map(line)].join('\n')
    try {
      await navigator.clipboard.writeText(text)
      showToast('已复制，可以直接贴进 Excel 或微信', 'success')
    } catch {
      showToast('复制不了，用导出 Excel 吧', 'warning')
    }
  }
  const exportXlsx = async () => {
    if (!t) return
    const XLSX = await import('xlsx')
    // 纯数字的格子存成数字, Excel 里能直接加总。
    const cell = (x: string) => (/^-?\d+(\.\d+)?$/.test(x.trim()) ? Number(x) : x)
    const aoa = [
      ...(t.title ? [[t.title], []] : []),
      t.headers,
      ...t.rows.map((r) => r.map(cell)),
    ]
    const ws = XLSX.utils.aoa_to_sheet(aoa)
    ws['!cols'] = t.headers.map((h, j) => ({
      wch: Math.min(40, Math.max(6, h.length * 2, ...t.rows.map((r) => (r[j] ?? '').length * 1.6))),
    }))
    const wb = XLSX.utils.book_new()
    XLSX.utils.book_append_sheet(wb, ws, '报工单')
    const base = scan.name.replace(/\.[^.]+$/, '') || '报工单'
    XLSX.writeFile(wb, `识图_${base}.xlsx`)
  }

  const cellInp =
    'w-full min-w-[56px] bg-transparent px-2 py-1.5 text-[13px] text-[var(--color-ink)] outline-none focus:bg-[var(--color-active-bg)]'

  return (
    <section className="rounded-[2px] border border-[var(--color-border)] bg-[var(--color-surface)]">
      <div className="flex items-center gap-3 border-b border-[var(--color-border)] px-4 py-3">
        {scan.preview ? (
          <button type="button" onClick={() => setZoom(true)} title="看原图" className="shrink-0">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={scan.preview} alt="" className="h-10 w-10 rounded-[2px] object-cover" />
          </button>
        ) : (
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[2px] bg-[var(--color-active-bg)] text-[11px] text-[var(--color-ink-3)]">
            PDF
          </span>
        )}
        <div className="min-w-0 flex-1">
          {t ? (
            <input
              value={t.title}
              onChange={(e) => onChange({ ...t, title: e.target.value })}
              placeholder={scan.name}
              className="w-full bg-transparent text-[14px] font-medium text-[var(--color-ink)] outline-none placeholder:text-[var(--color-ink-3)]"
            />
          ) : (
            <p className="truncate text-[14px] text-[var(--color-ink-2)]">{scan.name}</p>
          )}
          <p className="mt-0.5 text-[12px] text-[var(--color-ink-3)]">
            {scan.status === 'reading'
              ? '识别中…'
              : scan.status === 'failed'
                ? <span className="text-[var(--color-overdue)]">{scan.error}</span>
                : `${t!.rows.length} 行 · 认不准的打了「?」，点格子就能改`}
          </p>
        </div>
        {t && (
          <div className="flex shrink-0 items-center gap-4 text-[13px]">
            <button type="button" onClick={copy} className="text-[var(--color-ink-3)] hover:text-[var(--color-ink)]">
              复制
            </button>
            <button type="button" onClick={exportXlsx} className="text-[var(--color-ink-3)] hover:text-[var(--color-ink)]">
              导出 Excel ↓
            </button>
          </div>
        )}
        {scan.status !== 'reading' && (
          <button
            type="button"
            onClick={onRemove}
            aria-label="删掉这张"
            title="删掉这张"
            className="shrink-0 px-1 text-[16px] leading-none text-[var(--color-ink-4)] hover:text-[var(--color-ink)]"
          >
            ×
          </button>
        )}
      </div>

      {t && (
        <div className="overflow-x-auto">
          <table className="w-full border-collapse">
            <thead>
              <tr className="border-b border-[var(--color-border)]">
                {t.headers.map((h, j) => (
                  <th key={j} className="border-r border-[var(--color-border)] p-0 text-left last:border-r-0">
                    <input
                      value={h}
                      onChange={(e) => setHead(j, e.target.value)}
                      className={`${cellInp} label font-medium text-[var(--color-ink-3)]`}
                    />
                  </th>
                ))}
                <th className="w-8" />
              </tr>
            </thead>
            <tbody>
              {t.rows.map((row, i) => (
                <tr key={i} className="group border-b border-[var(--color-border)] last:border-b-0">
                  {row.map((v, j) => (
                    <td key={j} className="border-r border-[var(--color-border)] p-0 last:border-r-0">
                      <input
                        value={v}
                        onChange={(e) => setCell(i, j, e.target.value)}
                        className={`${cellInp} tabular-nums ${v.includes('?') ? 'text-[var(--color-warning)]' : ''}`}
                      />
                    </td>
                  ))}
                  <td className="w-8 text-center">
                    <button
                      type="button"
                      onClick={() => dropRow(i)}
                      aria-label="删掉这一行"
                      title="删掉这一行"
                      className="px-1 text-[14px] leading-none text-[var(--color-ink-4)] opacity-0 hover:text-[var(--color-overdue)] group-hover:opacity-100"
                    >
                      ×
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <button
            type="button"
            onClick={addRow}
            className="w-full border-t border-[var(--color-border)] py-2 text-[12.5px] text-[var(--color-ink-3)] hover:bg-[var(--color-active-bg)] hover:text-[var(--color-ink)]"
          >
            + 加一行
          </button>
        </div>
      )}

      {zoom && scan.preview && (
        <div
          onClick={() => setZoom(false)}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-6"
        >
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={scan.preview} alt="" className="max-h-full max-w-full object-contain" />
        </div>
      )}
    </section>
  )
}
