// The Loyalty page's own small parts; everything else is the office kit's.

import { useState } from 'react'
import { Copy, ExternalLink, Loader2 } from 'lucide-react'
import { cn } from '@/lib/utils'
import { Btn, Note, btnCls, inputCls } from '@/components/kit'

export const Spinner = () => <Loader2 className="w-5 h-5 animate-spin text-muted-foreground my-8" aria-label="Loading" />

/** A whole number between min and max: said as it is typed while it is one, and settled when the box is left. `allowEmpty`: empty is an answer (null). */
export function WholeNumber({ value, onChange, min = 0, max, allowEmpty, className, ...rest }) {
  const [text, setText] = useState(null)
  return (
    <input {...rest} type="text" inputMode="numeric" value={text ?? (value == null ? '' : String(value))}
      onFocus={() => setText(value == null ? '' : String(value))}
      onChange={e => {
        const t = e.target.value.replace(/[^\d]/g, '')
        setText(t)
        if (t === '' ? allowEmpty : Number(t) >= min && (max == null || Number(t) <= max)) onChange(t === '' ? null : Number(t))
      }}
      onBlur={() => {
        const n = text === '' || text == null ? null : Number(text)
        setText(null)
        if (n == null) onChange(allowEmpty ? null : min)
        else onChange(Math.max(min, max != null ? Math.min(max, n) : n))
      }}
      className={cn(inputCls, 'w-28 tabular-nums', className)} />
  )
}

/** What a guest agrees to, there to be read out before the tick. */
export const ReadToThem = ({ words }) => (
  <Note tone="info" testid="loy-read-out"><span className="block font-semibold">Read this to them first</span>{words}</Note>
)

/** A web address with Copy and Open. */
export function CopyLink({ url, testId }) {
  const [copied, setCopied] = useState(null)   // null | 'yes' | 'no'
  if (!url) return null
  function copy() {
    const said = ok => { setCopied(ok); setTimeout(() => setCopied(null), 2500) }
    if (!navigator.clipboard) return said('no')
    navigator.clipboard.writeText(url).then(() => said('yes'), () => said('no'))
  }
  return (
    <div className="flex flex-wrap items-center gap-2" data-testid={testId}>
      <span className="text-sm font-medium break-all flex-1 min-w-[14rem] select-all">{url}</span>
      <Btn onClick={copy}><Copy className="w-4 h-4" /> {copied === 'yes' ? 'Copied' : copied === 'no' ? 'Select it to copy' : 'Copy'}</Btn>
      <a href={url} target="_blank" rel="noreferrer" className={btnCls('plain')}><ExternalLink className="w-4 h-4" /> Open</a>
    </div>
  )
}
