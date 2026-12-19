import { NextRequest } from 'next/server'
import { canSeeReport, currentUser } from '@/lib/auth'
import { extractTableFromImage } from '@/lib/gemini'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 60

const MAX_BYTES = 16 * 1024 * 1024

// 报工 · 识图 (于海伟 2026-12-19) —— 一张报工单的照片 / 截图 / PDF, 认成一张
// 表交回去。只认不记: 不存图, 不动报工数据; 表在页面上改、导出。
export async function POST(request: NextRequest) {
  const user = await currentUser()
  if (!user || !canSeeReport(user)) {
    return Response.json({ ok: false, error: '没有报工的权限' }, { status: 403 })
  }
  const form = await request.formData()
  const file = form.get('file')
  if (!(file instanceof File)) return Response.json({ ok: false, error: '没有收到图片' }, { status: 400 })
  const isPdf = file.type === 'application/pdf' || /\.pdf$/i.test(file.name)
  if (!isPdf && !file.type.startsWith('image/')) {
    return Response.json({ ok: false, error: '要是图片或 PDF' }, { status: 415 })
  }
  if (file.size > MAX_BYTES) {
    return Response.json({ ok: false, error: '文件太大（上限 16MB）' }, { status: 413 })
  }
  const buf = await file.arrayBuffer()
  try {
    const table = await extractTableFromImage({
      base64: Buffer.from(buf).toString('base64'),
      mimeType: isPdf ? 'application/pdf' : file.type || 'image/jpeg',
    })
    if (table.rows.length === 0) {
      return Response.json({ ok: false, error: '这张图上没认出能列成表的内容，换一张清楚点的再试' })
    }
    return Response.json({ ok: true, table })
  } catch (e) {
    console.error('[report-scan]', e)
    return Response.json({ ok: false, error: '识别不出来，换一张清楚点的再试' }, { status: 500 })
  }
}
