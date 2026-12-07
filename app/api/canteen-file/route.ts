import { NextRequest } from 'next/server'
import { revalidatePath } from 'next/cache'
import { canEditCanteen, currentUser } from '@/lib/auth'
import { addCanteenFile, deleteCanteenFile, isAllowedCanteenFile } from '@/lib/canteen'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const MAX_BYTES = 16 * 1024 * 1024

// 食堂采购凭证 (lib/canteen) —— 小票、收据、付款截图, 挂在一笔采购上。跟记账
// 同一个人传、删 (canEditCanteen)。
export async function POST(request: NextRequest) {
  const user = await currentUser()
  if (!user || !canEditCanteen(user)) {
    return Response.json({ ok: false, error: '食堂账由于海伟来记' }, { status: 403 })
  }
  const form = await request.formData()
  const id = form.get('id')
  const fs = form.getAll('file').filter((f): f is File => f instanceof File)
  if (typeof id !== 'string' || !id || fs.length === 0) {
    return Response.json({ ok: false, error: 'bad request' }, { status: 400 })
  }
  if (fs.some((f) => !isAllowedCanteenFile(f.name, f.type))) {
    return Response.json({ ok: false, error: '只能传图片或 PDF' }, { status: 415 })
  }
  if (fs.some((f) => f.size > MAX_BYTES)) {
    return Response.json({ ok: false, error: '文件太大（一张上限 16MB）' }, { status: 413 })
  }
  try {
    for (const f of fs) {
      await addCanteenFile(id, { buf: await f.arrayBuffer(), fileName: f.name, contentType: f.type }, user.name)
    }
    revalidatePath('/finance')
    return Response.json({ ok: true })
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err)
    return Response.json({ ok: false, error: message }, { status: 500 })
  }
}

export async function DELETE(request: NextRequest) {
  const user = await currentUser()
  if (!user || !canEditCanteen(user)) {
    return Response.json({ ok: false, error: '食堂账由于海伟来改' }, { status: 403 })
  }
  const url = new URL(request.url)
  const id = url.searchParams.get('id')
  const fileId = url.searchParams.get('fileId')
  if (!id || !fileId) return Response.json({ ok: false, error: 'bad request' }, { status: 400 })
  await deleteCanteenFile(id, fileId)
  revalidatePath('/finance')
  return Response.json({ ok: true })
}
