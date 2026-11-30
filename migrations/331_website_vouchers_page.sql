-- ============================================================
-- 331_website_vouchers_page.sql
--
-- A built-in Gift vouchers page (gift vouchers step W2, docs/VOUCHERS.md 9),
-- like Order online (migration 126) and Loyalty (migration 214): a
-- tenant-level website page the operator designs in Website -> Pages &
-- modals, at /vouchers, holding the "Gift voucher shop" block (pick a
-- design and an amount, for me or for someone else, pay by card) and the
-- balance look-up block.
--
--   website_pages.system_key   now 'order' | 'loyalty' | 'vouchers'. One of
--                              each per tenant, tenant-level only; can't be
--                              deleted, unpublished, moved or made a modal.
--
-- Seeds the page for every tenant that has a website ('gift-vouchers' where
-- 'vouchers' is taken). New sites get it from ensureTenantSite()
-- (services/systemPages.js ensureVouchersPage()). The page carries both
-- blocks now, so it needs no second migration: the balance block
-- (voucher_balance) has no renderer until gift vouchers step W3 and shows
-- nothing on the site until then. /vouchers answers 404 while Vouchers are
-- off (routes/siteRenderer.js), whatever the page holds.
-- ============================================================

ALTER TABLE website_pages DROP CONSTRAINT IF EXISTS website_pages_system_key_check;
ALTER TABLE website_pages
  ADD CONSTRAINT website_pages_system_key_check CHECK (system_key IN ('order', 'loyalty', 'vouchers'));

INSERT INTO website_pages
  (tenant_id, venue_id, slug, title, content, blocks, kind, is_published, sort_order, system_key)
SELECT ts.tenant_id, NULL,
       CASE WHEN EXISTS (SELECT 1 FROM website_pages p
                          WHERE p.tenant_id = ts.tenant_id AND p.venue_id IS NULL AND p.slug = 'vouchers')
            THEN 'gift-vouchers' ELSE 'vouchers' END,
       'Gift vouchers', NULL,
       jsonb_build_array(
         jsonb_build_object(
           'id', 'vouchers-' || substr(md5(ts.tenant_id::text), 1, 8),
           'type', 'voucher_shop',
           'data', '{}'::jsonb),
         jsonb_build_object(
           'id', 'balance-' || substr(md5(ts.tenant_id::text), 1, 8),
           'type', 'voucher_balance',
           'data', '{}'::jsonb)),
       'page', true, 1002, 'vouchers'
  FROM tenant_site ts
 WHERE NOT EXISTS (SELECT 1 FROM website_pages p
                    WHERE p.tenant_id = ts.tenant_id AND p.system_key = 'vouchers')
ON CONFLICT DO NOTHING;
