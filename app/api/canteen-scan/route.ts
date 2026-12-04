import { NextRequest } from 'next/server'
import { revalidatePath } from 'next/cache'
import { canEditCanteen, currentUser } from '@/lib/auth'
import { addCanteenRowsWithFile, isAllowedCanteenFile, type CanteenPatch } from '@/lib/canteen'
import { extractReceiptItems } from '@/lib/gemini'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 60

const MAX_BYTES = 16 * 1024 * 1024

// 食堂 · 认凭证 (于海伟 2026-12-04) —— 一张小票 / 收据 / 送货单:
//   mode=read  机器先列出来 (不落库), 页面上过一眼、改一改;
//   mode=save  确认的那几行一次记进食堂账, 这张凭证挂在每一笔上 (只存一份)。
export async function POST(request: NextRequest) {
  const user = await currentUser()
  if (!user || !canEditCanteen(user)) {
    return Response.json({ ok: false, error: '食堂账由于海伟来记' }, { status: 403 })
  }
  const form = await request.formData()
  const file = form.get('file')
  if (!(file instanceof File)) return Response.json({ ok: false, error: '没有收到凭证' }, { status: 400 })
  if (!isAllowedCanteenFile(file.name)) {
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

  try {
    const got = await extractReceiptItems({
      base64: Buffer.from(buf).toString('base64'),
      mimeType: file.type || (/\.pdf$/i.test(file.name) ? 'application/pdf' : 'image/jpeg'),
    })
    return Response.json({ ok: true, ...got })
  } catch (e) {
    console.error('[canteen-scan]', e)
    return Response.json({ ok: false, error: '识别不出来，换一张清楚点的再试' }, { status: 500 })
  }
}
