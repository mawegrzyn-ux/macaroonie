// Something to copy as it is (an address, a record's name): the words, which
// can be selected too, and Copy. A browser that won't copy says so.

import { useEffect, useRef, useState } from 'react'
import { Check, Copy } from 'lucide-react'
import { cn } from '@/lib/utils'
import { Btn } from '@/components/kit'

/** [copy(text), 'copied' | 'refused' | null]: copy() answers whether it did. "Copied" goes after a moment, "refused" stays until the next try. */
export function useCopy() {
  const [state, setState] = useState(null)
  const timer = useRef(null)
  useEffect(() => () => clearTimeout(timer.current), [])
  async function copy(text) {
    clearTimeout(timer.current)
    try {
      await navigator.clipboard.writeText(text)
      setState('copied')
      timer.current = setTimeout(() => setState(null), 1800)
      return true
    } catch {
      setState('refused')
      return false
    }
  }
  return [copy, state]
}

export function CopyChip({ value, what, className, testid }) {
  const [copy, state] = useCopy()
  if (!value) return null
  return (
    <span className={cn('flex flex-wrap items-center gap-x-2', className)} data-testid={testid}>
      <span className="flex-1 min-w-0 basis-32 font-mono text-sm break-all select-all">{value}</span>
      <Btn onClick={() => copy(value)} aria-label={'Copy ' + (what || value)}>
        {state === 'copied' ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />} {state === 'copied' ? 'Copied' : 'Copy'}
      </Btn>
      {state === 'refused' && <span className="basis-full text-sm text-red-700" role="alert">This browser didn&apos;t copy it. Select the words and copy them yourself.</span>}
    </span>
  )
}
