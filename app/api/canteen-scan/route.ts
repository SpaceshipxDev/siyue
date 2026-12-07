import { NextRequest } from 'next/server'
import { revalidatePath } from 'next/cache'
import { canEditCanteen, currentUser } from '@/lib/auth'
import { addCanteenRowsWithFile, isAllowedCanteenFile, type CanteenPatch } from '@/lib/canteen'
import { extractReceiptItems } from '@/lib/gemini'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 60

const MAX_BYTES = 16 * 1024 * 1024

// 食堂 · 认凭证 (于海伟 2026-12-04) —— 一张小票 / 收据 / 送货单, 认出来直接
// 生成一笔一笔的采购清单, 记进食堂账, 这张凭证挂在每一笔上 (只存一份)。认错
// 的在表上点着改、删 (于海伟: 自动识别后生成清单, 不用再点一次确认)。
//   mode=read  只认不记 (留着备用);
//   mode=save  照传上来的几行记;
//   其它       认完直接记 —— date 是没认出日期时用的那天。
export async function POST(request: NextRequest) {
  const user = await currentUser()
  if (!user || !canEditCanteen(user)) {
    return Response.json({ ok: false, error: '食堂账由于海伟来记' }, { status: 403 })
  }
  const form = await request.formData()
  const file = form.get('file')
  if (!(file instanceof File)) return Response.json({ ok: false, error: '没有收到凭证' }, { status: 400 })
  if (!isAllowedCanteenFile(file.name, file.type)) {
    return Response.json({ ok: false, error: '凭证要是图片或 PDF' }, { status: 415 })
  }
  if (file.size > MAX_BYTES) {
    return Response.json({ ok: false, error: '文件太大（上限 16MB）' }, { status: 413 })
  }
  const buf = await file.arrayBuffer()

  if (form.get('mode') === 'save') {
    let rows: CanteenPatch[]
    try {
      const raw = JSON.parse(String(form.get('rows') ?? '[]')) as unknown
      rows = Array.isArray(raw) ? (raw.filter((x) => typeof x === 'object' && x !== null) as CanteenPatch[]) : []
    } catch {
      return Response.json({ ok: false, error: 'bad rows' }, { status: 400 })
    }
    try {
      const count = await addCanteenRowsWithFile(
        rows,
        { buf, fileName: file.name, contentType: file.type },
        user.name,
      )
      revalidatePath('/finance')
      return Response.json({ ok: true, count })
    } catch (e) {
      return Response.json({ ok: false, error: e instanceof Error ? e.message : '记不上' }, { status: 400 })
    }
  }

  let got: Awaited<ReturnType<typeof extractReceiptItems>>
  try {
    got = await extractReceiptItems({
      base64: Buffer.from(buf).toString('base64'),
      mimeType: file.type || (/\.pdf$/i.test(file.name) ? 'application/pdf' : 'image/jpeg'),
    })
  } catch (e) {
    console.error('[canteen-scan]', e)
    return Response.json({ ok: false, error: '识别不出来，换一张清楚点的再试' }, { status: 500 })
  }
  if (form.get('mode') === 'read') return Response.json({ ok: true, ...got })

  if (got.items.length === 0) {
    return Response.json({ ok: false, error: '这张凭证上没认出买了什么 —— 换一张清楚点的，或者手记' })
  }
  const fallback = String(form.get('date') ?? '')
  const date = got.date ?? (/^\d{4}-\d{2}-\d{2}$/.test(fallback) ? fallback : undefined)
  const priced = got.items.filter((x) => (x.amountCny ?? 0) > 0)
  if (priced.length === 0) {
    return Response.json({ ok: false, error: '认出了东西但没认出金额 —— 换一张清楚点的，或者手记' })
  }
  try {
    const count = await addCanteenRowsWithFile(
      priced.map((x) => ({
        date,
        item: x.item,
        qty: x.qty ?? undefined,
        unit: x.unit ?? undefined,
        unitPrice: x.unitPrice ?? undefined,
        amountCny: x.amountCny ?? undefined,
      })),
      { buf, fileName: file.name, contentType: file.type },
      user.name,
    )
    revalidatePath('/finance')
    return Response.json({
      ok: true,
      count,
      date,
      skipped: got.items.length - priced.length,
      totalCny: Math.round(priced.reduce((s, x) => s + (x.amountCny ?? 0), 0) * 100) / 100,
    })
  } catch (e) {
    return Response.json({ ok: false, error: e instanceof Error ? e.message : '记不上' }, { status: 400 })
  }
}
