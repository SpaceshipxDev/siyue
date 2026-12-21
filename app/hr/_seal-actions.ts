'use server'

import { revalidatePath } from 'next/cache'
import { currentUser } from '@/lib/auth'
import { advanceSealRequest, submitSealRequest } from '@/lib/seal-requests'

export async function saveSealRequest(form: FormData): Promise<string | null> {
  const user = await currentUser()
  if (!user) return '请重新登录'
  try {
    const error = form.has('intent') ? await advanceSealRequest(user, form) : await submitSealRequest(user, form)
    if (!error) revalidatePath('/hr')
    return error
  } catch (error) {
    console.error('用印处理失败', error)
    return '用印记录暂时保存失败，请重试'
  }
}
