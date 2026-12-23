-- ============================================================
-- 402_core_role_underneath.sql
-- A role the group made replaces the built-in one (23 Dec 2026,
-- outstanding core 752).
--
-- Giving an owner or admin a role the group made set custom_role_id and
-- left users.role as it was, so every requireRole('owner') and
-- requireRole('admin', 'owner') route still let them in: they could invite
-- people, change roles and switch areas on or off. PATCH /api/team/:userId
-- now stores 'operator' underneath, as an invite always did. This does the
-- same for the people given such a role before.
--
-- A group is never left without an owner: where no active owner who has
-- signed in is free of such a role, the one there longest stays an owner.
-- (custom_role_id may also point at a built-in role's row, migration 038:
-- that person's role is the built-in one, so they are left alone.)
-- ============================================================

UPDATE users u
   SET role = 'operator', updated_at = now()
  FROM tenant_roles r
 WHERE r.id = u.custom_role_id
   AND r.tenant_id = u.tenant_id
   AND NOT r.is_builtin
   AND (
     u.role = 'admin'
     -- The owner the group keeps, one without such a role first. None at all:
     -- the comparison is null, and its owners stay as they are.
     OR (u.role = 'owner' AND u.id <> (
       SELECT o.id
         FROM users o
    LEFT JOIN tenant_roles ro ON ro.id = o.custom_role_id
        WHERE o.tenant_id = u.tenant_id
          AND o.role = 'owner'
          AND o.is_active
          AND o.auth0_user_id IS NOT NULL
        ORDER BY COALESCE(ro.is_builtin, true) DESC, o.created_at, o.id
        LIMIT 1
     ))
   );
