'use client'

import { useLinkStatus } from 'next/link'
import type { ReactNode } from 'react'

export function FinanceLinkLabel({ children }: { children: ReactNode }) {
  const { pending } = useLinkStatus()
  return (
    <span className="relative inline-block" aria-busy={pending}>
      <span className={pending ? 'opacity-35' : undefined}>{children}</span>
      {pending && (
        <>
          <span className="pointer-events-none absolute inset-x-0 -bottom-1 border-b border-current motion-safe:animate-pulse" aria-hidden="true" />
          <span className="sr-only" role="status">加载中</span>
        </>
      )}
    </span>
  )
}
