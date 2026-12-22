-- A third kind of family member: a helper (housekeeper, nanny, cleaner, grandparent…).
-- Its own migration: a new enum value can only be used after this commits.
alter type public.member_role add value if not exists 'helper';
