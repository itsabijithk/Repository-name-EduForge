-- Populate profiles for Supabase Auth users that existed before the signup
-- trigger was installed by 202612070001_initial_schema.sql.
-- Run after the base schema and before the messaging migration.

BEGIN;

INSERT INTO public.profiles (id, display_name)
SELECT
    u.id,
    left(nullif(u.raw_user_meta_data ->> 'display_name', ''), 120)
FROM auth.users AS u
ON CONFLICT (id) DO NOTHING;

COMMIT;
