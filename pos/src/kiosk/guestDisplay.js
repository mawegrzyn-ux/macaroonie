// The kiosk's order on its customer display (docs/CUSTOMER_DISPLAY.md 4): the basket as
// it grows, the same while the guest pays, and the order as it was placed.
import { useEffect } from 'react'
import { basketCheck } from '@shared/kiosk.js'
import { displayView } from '@shared/customerDisplay.js'
import { showGuest, orderEntries, orderCharges, loyaltyForOrder } from './store.js'

const PAYING = ['pay', 'card', 'voucher', 'placing']

function viewOf(s) {
  if (s.screen === 'done' && s.result?.check) return displayView(s.result.check, 'thanks', { orderNo: s.result.order_no })
  if (s.screen === 'start' || !s.basket.length) return displayView(null)
  const r = basketCheck(s.config, orderEntries(s), { device: s.device, order_type_id: s.orderType, loyalty: loyaltyForOrder(s), charges: orderCharges(s) })
  // It is no order of the till's until it is placed: there is nothing to put an entry on.
  if (!r.ok) return displayView(null)
  const v = displayView(r.check, PAYING.includes(s.screen) ? 'pay' : 'order')
  const voucher = Math.min(v.total, s.voucher?.amount || 0)
  return { ...v, check_id: null, order_no: null, paid: voucher, left: v.total - voucher }
}

export function useKioskGuestDisplay(s) {
  const on = !s.preview && !!s.config?.displays
  useEffect(() => { if (on) showGuest(viewOf(s)) }, [on, s.screen, s.basket, s.result, s.orderType, s.flowsOff, s.flowsAsked, s.loyalty, s.voucher]) // eslint-disable-line react-hooks/exhaustive-deps
}
