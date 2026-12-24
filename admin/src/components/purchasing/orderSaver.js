// src/components/purchasing/orderSaver.js
//
// An order's quantities, saved as they are typed (the one place in
// purchasing where Save is not a button). As a stock count's lines are
// (components/stock/lineSaver.js):
//
//   - One save at a time, so what was typed last is what the server ends
//     with, and flush() is over only when nothing is on its way.
//   - A line the server says no to is found by sending the lines one by one,
//     and doesn't hold the others back.
//   - A line that didn't get there is kept and sent again: with the next
//     change, on Try again, when the connection is back and before the order
//     is reviewed, which stops if it still fails.
//   - Leaving the page sends what still waits. Loading it again or closing it can't be
//     relied on to: the browser asks first while something is on its way.
//
//   useOrderSaver(orderId) -> { state, busy, failed, queue, flush, drop }
//     state          item id -> 'waiting' | 'saving' | { error }; nothing once saved
//     queue(line)    { item_id, qty, quote_id? }
//     flush()        sends everything not saved; true once all of it is
//     drop(itemId)   forgets a line being taken off the order -> the line, to queue again if it stays on

import { useEffect, useMemo, useRef, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { useApi } from '@/lib/api'
import { errorText } from '@/components/kit'

const SAVE_AFTER_MS = 700
// The server read the lines and said no to one: another try with the same lines gets the same answer.
const refused = e => [400, 404, 409, 422].includes(e?.status)

/** An order as it is once these lines are saved. */
function withLines(order, lines) {
  if (!order?.items) return order
  const by = new Map(lines.map(l => [l.item_id, l]))
  return {
    ...order,
    items: order.items.map(it => {
      const l = by.get(it.item_id)
      if (!l) return it
      const quote = it.quotes.find(q => q.id === l.quote_id)
      const next = { ...it, qty: l.qty, quote: quote || it.quote }
      if (quote || !(l.qty > 0)) delete next.gone   // on a price that is sold, or off the order
      return next
    }),
  }
}

export function useOrderSaver(orderId) {
  // useApi() is a new object on every render: in a ref, so the saver stays one object.
  const api = useApi()
  const apiRef = useRef(api)
  apiRef.current = api
  const qc = useQueryClient()
  const [state, setState] = useState({})
  const saver = useMemo(() => {
    const key = ['supply-order', orderId]
    const waiting = new Map()   // item id -> the line typed last, not sent yet
    const kept = new Map()      // item id -> a line that didn't save
    let timer = null
    let running = Promise.resolve()
    let sending = false
    const mark = (ids, v) => setState(s => {
      const next = { ...s }
      for (const id of ids) { if (v) next[id] = v; else delete next[id] }
      return next
    })
    const put = lines => apiRef.current.put(`/purchasing/orders/${orderId}/lines`, { lines })
    // The page's copy of the order follows, so it opens again with these quantities. A read that went
    // out before the save has the old ones: it is stopped, and asked for again.
    async function keepCopy(lines) {
      const reading = qc.isFetching({ queryKey: key }) > 0
      await qc.cancelQueries({ queryKey: key })
      qc.setQueryData(key, o => withLines(o, lines))
      if (reading) qc.invalidateQueries({ queryKey: key })
    }
    async function send(lines) {
      try { await put(lines); return [] } catch (error) {
        if (lines.length === 1 || !refused(error)) return lines.map(line => ({ line, error }))
        const bad = []
        for (const line of lines) await put([line]).catch(e => bad.push({ line, error: e }))
        return bad
      }
    }
    async function sendAll() {
      while (waiting.size) {
        const lines = [...waiting.values()]
        waiting.clear()
        mark(lines.map(l => l.item_id), 'saving')
        sending = true
        const bad = await send(lines).finally(() => { sending = false })
        const failed = new Set(bad.map(b => b.line.item_id))
        const saved = lines.filter(l => !failed.has(l.item_id))
        if (saved.length) await keepCopy(saved)
        // Typed over while it was on its way: that one says how it goes.
        mark(saved.map(l => l.item_id).filter(id => !waiting.has(id)), null)
        for (const { line, error } of bad) {
          if (waiting.has(line.item_id)) continue
          kept.set(line.item_id, line)
          mark([line.item_id], { error: errorText(error) })
        }
      }
      return !kept.size
    }
    function flush() {
      clearTimeout(timer)
      for (const [id, line] of kept) if (!waiting.has(id)) waiting.set(id, line)
      kept.clear()
      running = running.then(sendAll, sendAll)
      return running
    }
    return {
      flush,
      queue(line) {
        const id = line.item_id
        const before = waiting.get(id) || kept.get(id)
        kept.delete(id)
        waiting.set(id, { ...before, ...line })
        mark([id], 'waiting')
        clearTimeout(timer)
        timer = setTimeout(flush, SAVE_AFTER_MS)
      },
      drop(id) {
        const line = waiting.get(id) || kept.get(id) || null
        waiting.delete(id); kept.delete(id); mark([id], null)
        return line
      },
      holds: () => waiting.size + kept.size > 0,
      busyNow: () => sending || waiting.size + kept.size > 0,
    }
  }, [qc, orderId])
  useEffect(() => {
    const send = () => { if (saver.holds()) saver.flush() }
    const hidden = () => { if (document.visibilityState === 'hidden') send() }
    // Only the browser's own leaving: a move inside the app asks these listeners too (shared/signIn.js), and
    // there what waits is sent.
    const closing = e => { if (e.isTrusted && saver.busyNow()) { send(); e.preventDefault() } }
    document.addEventListener('visibilitychange', hidden)
    window.addEventListener('online', send)
    window.addEventListener('beforeunload', closing)
    return () => {
      document.removeEventListener('visibilitychange', hidden)
      window.removeEventListener('online', send)
      window.removeEventListener('beforeunload', closing)
      // What waits goes on leaving; the Order tab's counts are read after it.
      if (saver.holds()) saver.flush().then(() => qc.invalidateQueries({ queryKey: ['supply-orders'] }))
      else qc.invalidateQueries({ queryKey: ['supply-orders'] })
    }
  }, [saver, qc])
  const all = Object.values(state)
  return {
    ...saver, state,
    busy: all.filter(v => v === 'waiting' || v === 'saving').length,
    failed: all.filter(v => v?.error).length,
  }
}
