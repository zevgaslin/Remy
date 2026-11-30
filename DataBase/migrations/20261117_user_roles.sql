-- PostgreSQL / Supabase: application account roles, not database login roles.
BEGIN;
ALTER TABLE public.users ADD COLUMN IF NOT EXISTS role varchar(20) DEFAULT 'USER';
UPDATE public.users SET role = 'USER' WHERE role IS NULL;
ALTER TABLE public.users ALTER COLUMN role SET DEFAULT 'USER';
ALTER TABLE public.users ALTER COLUMN role SET NOT NULL;
ALTER TABLE public.users DROP CONSTRAINT IF EXISTS users_role_check;
ALTER TABLE public.users ADD CONSTRAINT users_role_check CHECK (role IN ('USER', 'ADMIN'));
COMMIT;
