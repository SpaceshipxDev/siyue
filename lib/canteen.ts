import 'server-only'
import { supabase, STORAGE_BUCKET } from './supabase'
import { proxiedKeyUrl, storageKeyFromUrl } from './storage-url'
import type { VoucherFile } from './data'

/*
 * 食堂 (于海伟 2026-12-04) —— 食堂每天买了什么、花了多少, 按日期一笔一行记,
 * 一天一个小计, 一个月一个合计。老板和于海伟看, 于海伟记 (lib/auth
 * canSeeCanteen / canEditCanteen)。只是一本账, 不进支出台账、不进月度现金流。
 *
 * TABLE-FREE, 没有 migration:
 *   finance/canteen.json   [CanteenRow, …]
 */

export type CanteenRow = {
  id: string
  date: string // YYYY-MM-DD
  item: string // 品名
  qty?: number // 数量
  unit?: string // 单位 (斤 / 箱 / 袋…)
  unitPrice?: number // 单价
  amountCny: number // 金额 —— 数量 × 单价都填了就是它们的乘积, 不然手填
  note?: string // 备注 (在哪儿买的、谁去买的)
  /** 采购凭证 —— 小票、收据、付款截图 (于海伟 2026-12-04)。图片或 PDF。 */
  files: VoucherFile[]
  by: string
  at: string
}

export type CanteenPatch = Partial<
  Pick<CanteenRow, 'date' | 'item' | 'qty' | 'unit' | 'unitPrice' | 'amountCny' | 'note'>
>

const KEY = 'finance/canteen.json'

let chain: Promise<unknown> = Promise.resolve()
function withLock<T>(fn: () => Promise<T>): Promise<T> {
  const next = chain.then(fn, fn)
  chain = next.catch(() => undefined)
  return next
}

function str(v: unknown, max = 200): string {
  return typeof v === 'string' ? v.trim().slice(0, max) : ''
}

function num(v: unknown): number | undefined {
  return typeof v === 'number' && Number.isFinite(v) && v >= 0 && v < 10_000_000
    ? Math.round(v * 100) / 100
    : undefined
}

const isDay = (v: unknown): v is string => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v)

// 数量 × 单价都有就按它算, 不然用填的金额。
function amountOf(r: { qty?: number; unitPrice?: number; amountCny?: number }): number {
  if (r.qty !== undefined && r.unitPrice !== undefined) return Math.round(r.qty * r.unitPrice * 100) / 100
  return r.amountCny ?? 0
}

function clean(v: unknown): CanteenRow | undefined {
  if (typeof v !== 'object' || v === null) return undefined
  const r = v as Record<string, unknown>
  if (typeof r.id !== 'string' || !isDay(r.date)) return undefined
  const row: CanteenRow = {
    id: r.id,
    date: r.date,
    item: str(r.item, 80),
    qty: num(r.qty),
    unit: str(r.unit, 10) || undefined,
    unitPrice: num(r.unitPrice),
    amountCny: num(r.amountCny) ?? 0,
    note: str(r.note) || undefined,
    files: Array.isArray(r.files)
      ? (r.files as unknown[]).flatMap((x) => {
          if (typeof x !== 'object' || x === null) return []
          const f = x as Record<string, unknown>
          if (typeof f.id !== 'string' || typeof f.url !== 'string') return []
          return [
            {
              id: f.id,
              url: f.url,
              filename: str(f.filename) || '凭证',
              contentType: str(f.contentType, 80) || undefined,
              uploadedBy: str(f.uploadedBy, 40) || undefined,
              createdAt: str(f.createdAt, 40),
            },
          ]
        })
      : [],
    by: str(r.by, 40),
    at: str(r.at, 40),
  }
  return row
}

async function read(): Promise<CanteenRow[]> {
  const { data, error } = await supabase.storage.from(STORAGE_BUCKET).download(KEY)
  if (error || !data) return []
  try {
    const raw = JSON.parse(await data.text()) as unknown
    return Array.isArray(raw) ? raw.map(clean).filter((x): x is CanteenRow => !!x) : []
  } catch {
    return []
  }
}

async function write(rows: CanteenRow[]): Promise<void> {
  const { error } = await supabase.storage
    .from(STORAGE_BUCKET)
    .upload(KEY, Buffer.from(JSON.stringify(rows), 'utf8'), {
      contentType: 'application/json',
      upsert: true,
    })
  if (error) throw error
}

/** 一个月的 (YYYY-MM), 日期新的在前, 同一天按记的先后。 */
export async function getCanteenMonth(month: string): Promise<CanteenRow[]> {
  return (await read())
    .filter((r) => r.date.startsWith(month))
    .sort((a, b) => b.date.localeCompare(a.date) || a.at.localeCompare(b.at))
}

export function isCanteenPatch(v: unknown): v is CanteenPatch {
  return typeof v === 'object' && v !== null && !Array.isArray(v)
}

function applyPatch(row: CanteenRow, p: CanteenPatch): void {
  const raw = p as Record<string, unknown>
  if (isDay(raw.date)) row.date = raw.date
  if ('item' in raw) row.item = str(raw.item, 80)
  if ('qty' in raw) row.qty = num(raw.qty)
  if ('unit' in raw) row.unit = str(raw.unit, 10) || undefined
  if ('unitPrice' in raw) row.unitPrice = num(raw.unitPrice)
  if ('amountCny' in raw) row.amountCny = num(raw.amountCny) ?? 0
  if ('note' in raw) row.note = str(raw.note) || undefined
  row.amountCny = amountOf(row)
}

export async function addCanteenRow(p: CanteenPatch, by: string): Promise<CanteenRow> {
  const now = new Date().toISOString()
  const row: CanteenRow = {
    id: crypto.randomUUID(),
    date: now.slice(0, 10),
    item: '',
    amountCny: 0,
    files: [],
    by,
    at: now,
  }
  applyPatch(row, p)
  if (!row.item) throw new Error('写一下买的是什么')
  if (!(row.amountCny > 0)) throw new Error('金额要填')
  await withLock(async () => {
    const rows = await read()
    rows.push(row)
    await write(rows)
  })
  return row
}

export async function updateCanteenRow(id: string, p: CanteenPatch, by: string): Promise<void> {
  await withLock(async () => {
    const rows = await read()
    const row = rows.find((r) => r.id === id)
    if (!row) throw new Error('这一笔已经没有了，刷新看看')
    applyPatch(row, p)
    row.by = by
    await write(rows)
  })
}

export async function deleteCanteenRow(id: string): Promise<void> {
  const gone = await withLock(async () => {
    const rows = await read()
    const hit = rows.find((r) => r.id === id)
    if (!hit) return []
    const rest = rows.filter((r) => r.id !== id)
    await write(rest)
    return unshared(hit.files, rest)
  })
  await forget(gone)
}

// 一张凭证可以挂在好几笔上 (识别一张小票记了好几样) —— 别的笔还挂着的不删。
function unshared(files: VoucherFile[], rows: CanteenRow[]): VoucherFile[] {
  const used = new Set(rows.flatMap((r) => r.files.map((f) => f.url)))
  return files.filter((f) => !used.has(f.url))
}

/**
 * 认一张凭证记好几笔 —— 凭证只存一份, 挂在这几笔上。金额为 0 或者没写品名
 * 的那几行不记。返回记了几笔。
 */
export async function addCanteenRowsWithFile(
  inputs: CanteenPatch[],
  upload: { buf: ArrayBuffer; fileName: string; contentType: string } | null,
  by: string,
): Promise<number> {
  const now = new Date().toISOString()
  const rows: CanteenRow[] = []
  for (const p of inputs) {
    const row: CanteenRow = { id: crypto.randomUUID(), date: now.slice(0, 10), item: '', amountCny: 0, files: [], by, at: now }
    applyPatch(row, p)
    if (row.item && row.amountCny > 0) rows.push(row)
  }
  if (rows.length === 0) throw new Error('没有能记的 —— 每一行要有品名和金额')
  const file = upload ? await storeFile(rows[0].id, upload, by) : null
  if (file) for (const r of rows) r.files = [file]
  await withLock(async () => {
    const all = await read()
    all.push(...rows)
    await write(all)
  })
  return rows.length
}

// ── 采购凭证 ─────────────────────────────────────────────────────────────

const FILE_EXTS = ['png', 'jpg', 'jpeg', 'webp', 'heic', 'pdf'] as const

// 后缀认得的, 或者文件本身就是图片 / PDF —— 微信里复制、粘贴来的图常常没有后缀。
export function isAllowedCanteenFile(fileName: string, contentType = ''): boolean {
  const m = fileName.toLowerCase().match(/\.([a-z0-9]+)$/)
  if (m && (FILE_EXTS as readonly string[]).includes(m[1])) return true
  return contentType.startsWith('image/') || contentType === 'application/pdf'
}

// 删掉的那几张 —— 删不掉也无害 (没人看得见的孤儿文件)。
async function forget(files: VoucherFile[]): Promise<void> {
  const keys = files.map((f) => storageKeyFromUrl(f.url)).filter((k): k is string => !!k)
  if (keys.length === 0) return
  try {
    await supabase.storage.from(STORAGE_BUCKET).remove(keys)
  } catch {
    // 见上
  }
}

/** 给一笔挂一张凭证。 */
export async function addCanteenFile(
  id: string,
  upload: { buf: ArrayBuffer; fileName: string; contentType: string },
  by: string,
): Promise<VoucherFile> {
  const file = await storeFile(id, upload, by)
  await withLock(async () => {
    const rows = await read()
    const row = rows.find((r) => r.id === id)
    if (!row) throw new Error('这一笔已经没有了，刷新看看')
    row.files = [...row.files, file]
    await write(rows)
  })
  return file
}

async function storeFile(
  id: string,
  upload: { buf: ArrayBuffer; fileName: string; contentType: string },
  by: string,
): Promise<VoucherFile> {
  const m = upload.fileName.toLowerCase().match(/\.([a-z0-9]+)$/)
  // 没后缀的 (微信里复制来的) 按文件本身的类型定。
  const byType = upload.contentType === 'application/pdf' ? 'pdf' : upload.contentType === 'image/png' ? 'png' : upload.contentType === 'image/webp' ? 'webp' : 'jpg'
  const ext = m && (FILE_EXTS as readonly string[]).includes(m[1]) ? m[1] : byType
  const fid = crypto.randomUUID()
  const key = `finance/canteen/${id.replace(/[^a-zA-Z0-9._-]/g, '_')}/${fid}.${ext}`
  const up = await supabase.storage.from(STORAGE_BUCKET).upload(key, Buffer.from(upload.buf), {
    contentType: upload.contentType || 'application/octet-stream',
    upsert: false,
  })
  if (up.error) throw up.error
  const file: VoucherFile = {
    id: fid,
    url: proxiedKeyUrl(key),
    filename: upload.fileName || `凭证.${ext}`,
    filesize: upload.buf.byteLength,
    contentType: upload.contentType || undefined,
    uploadedBy: by,
    createdAt: new Date().toISOString(),
  }
  return file
}

export async function deleteCanteenFile(id: string, fileId: string): Promise<void> {
  const gone = await withLock(async () => {
    const rows = await read()
    const row = rows.find((r) => r.id === id)
    const hit = row?.files.find((f) => f.id === fileId)
    if (!row || !hit) return []
    row.files = row.files.filter((f) => f.id !== fileId)
    await write(rows)
    return unshared([hit], rows)
  })
  await forget(gone)
}
