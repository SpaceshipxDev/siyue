import 'server-only'
import { supabase, STORAGE_BUCKET } from './supabase'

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
  const row: CanteenRow = { id: crypto.randomUUID(), date: now.slice(0, 10), item: '', amountCny: 0, by, at: now }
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
  await withLock(async () => {
    const rows = await read()
    const next = rows.filter((r) => r.id !== id)
    if (next.length !== rows.length) await write(next)
  })
}
