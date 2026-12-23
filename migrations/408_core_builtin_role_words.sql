-- 408_core_builtin_role_words.sql
--
-- The line under each built-in role on Roles and access, in words a manager
-- uses (BUILTIN_ROLES in api/src/config/modules.js seeds new tenants with the
-- same). A line an owner has rewritten is left alone.

UPDATE tenant_roles r
   SET description = w.new_words, updated_at = now()
  FROM (VALUES
  ('owner', 'Full access to all enabled modules + can manage team and roles.',
   'Runs the business. The only one who invites people, changes roles and switches areas on or off.'),
  ('admin', 'Manages venues, rules, website, emails, schedule. Cannot manage team or roles.',
   'Runs the office: venues, menus, the website, emails and money.'),
  ('operator', 'Front-of-house. Manages bookings, views the timeline, handles walk-ins.',
   'Runs the day: bookings, walk-ins, checks and the cash-up.'),
  ('viewer', 'Read-only access to bookings and timeline.',
   'Looks things up and changes nothing.')
  ) AS w(key, old_words, new_words)
 WHERE r.is_builtin AND r.key = w.key AND r.description = w.old_words;
