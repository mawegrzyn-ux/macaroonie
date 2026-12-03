// canvas/canvasRegistry.js
//
// Maps block.type → canvas component used in the new page builder.

import {
  HeroCanvas, TextCanvas, ImageCanvas,
  CtaStripCanvas, DividerCanvas, FaqCanvas,
  ColumnsCanvas, TabsCanvas, HeadingCanvas,
} from './blockCanvas'
import {
  HeaderCanvas, FooterCanvas, ScrollingTextCanvas,
  StoryWithStampCanvas, DishListCanvas, ReviewsBandCanvas,
  OrderOptionsCanvas,
} from './siteBlocks'
import {
  GalleryCanvas, OpeningHoursCanvas, FindUsCanvas, ContactCanvas,
  ReservationsWidgetCanvas, MenuPdfsCanvas, AllergensCanvas, MenuInlineCanvas,
  GuestplanWidgetCanvas, OnlineOrderingCanvas, PromoCtaCanvas, LoyaltyCtaCanvas, LoyaltyCardCanvas, AiChatCanvas,
} from './dataBlocks'
import { VoucherShopCanvas, VoucherBalanceCanvas } from './voucherBlocks'

export const CANVAS_BY_TYPE = {
  // Site shell
  header:           HeaderCanvas,
  footer:           FooterCanvas,
  // Themed content
  scrolling_text:   ScrollingTextCanvas,
  story_with_stamp: StoryWithStampCanvas,
  dish_list:        DishListCanvas,
  reviews_band:     ReviewsBandCanvas,
  order_options:    OrderOptionsCanvas,
  // Layout / generic
  hero:           HeroCanvas,
  heading:        HeadingCanvas,
  text:           TextCanvas,
  image:          ImageCanvas,
  cta_strip:      CtaStripCanvas,
  divider:        DividerCanvas,
  faq:            FaqCanvas,
  columns:        ColumnsCanvas,
  tabs:           TabsCanvas,
  // Live-data blocks (canvas/dataBlocks.jsx). Most read the venue
  // config / website tables / chosen menu and render the same shape the SSR
  // partial does. Those whose look comes from data drawn in the guest's
  // browser (online ordering, the loyalty card, the AI chat, Guestplan,
  // reviews from the reviews list) show the site's own render in a frame
  // (LiveBlockFrame, GET /_preview/block).
  gallery:        GalleryCanvas,
  opening_hours:  OpeningHoursCanvas,
  find_us:        FindUsCanvas,
  contact:        ContactCanvas,
  reservations_widget: ReservationsWidgetCanvas,
  guestplan_widget: GuestplanWidgetCanvas,
  online_ordering: OnlineOrderingCanvas,
  promo_cta:      PromoCtaCanvas,
  loyalty_cta:    LoyaltyCtaCanvas,
  loyalty_card:   LoyaltyCardCanvas,
  voucher_shop:   VoucherShopCanvas,
  voucher_balance: VoucherBalanceCanvas,
  ai_chat:        AiChatCanvas,
  menu_pdfs:      MenuPdfsCanvas,
  allergens:      AllergensCanvas,
  menu_inline:    MenuInlineCanvas,
}

export function getCanvasComponent(type) {
  return CANVAS_BY_TYPE[type] || null
}
