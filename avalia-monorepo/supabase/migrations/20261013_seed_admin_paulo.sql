-- Migration: 20261013_seed_admin_paulo.sql
-- Adiciona paulo.jacomelli2001@gmail.com como administrador do sistema e PRO

INSERT INTO public.admins (user_id, email, active)
SELECT id, email, true
FROM auth.users
WHERE email = 'paulo.jacomelli2001@gmail.com'
ON CONFLICT (email) DO UPDATE SET active = true;

INSERT INTO public.admins (email, active)
VALUES ('paulo.jacomelli2001@gmail.com', true)
ON CONFLICT (email) DO UPDATE SET active = true;

UPDATE public.profiles
SET is_pro = true
WHERE email = 'paulo.jacomelli2001@gmail.com';
