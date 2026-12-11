-- 1. profiles: ninguém pode se promover a PRO.
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.profiles FROM anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.profiles TO authenticated;

DROP POLICY IF EXISTS "Usuário lê o próprio perfil" ON public.profiles;
CREATE POLICY "Usuário lê o próprio perfil"
    ON public.profiles FOR SELECT TO authenticated
    USING (id = (SELECT auth.uid()) OR public.is_admin());

DROP POLICY IF EXISTS "Admins gerenciam perfis" ON public.profiles;
CREATE POLICY "Admins gerenciam perfis"
    ON public.profiles FOR ALL TO authenticated
    USING (public.is_admin())
    WITH CHECK (public.is_admin());

-- 2. O código de acesso sai da tabela pública; passa a ser o segredo ACCESS_CODE.
UPDATE public.settings
SET config = config - 'access_code' - 'secret_code'
WHERE id = 'auth_config';

-- 3. Limite de uso para a função quiz-proxy.
CREATE OR REPLACE FUNCTION public.hit_rate_limit(p_key TEXT, p_limit INT, p_window_seconds INT)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    hits INT;
    win INTERVAL := make_interval(secs => p_window_seconds);
BEGIN
    INSERT INTO public.rate_limits AS r (rate_key, request_count, window_start)
    VALUES (p_key, 1, now())
    ON CONFLICT (rate_key) DO UPDATE
    SET request_count = CASE WHEN now() - r.window_start > win THEN 1 ELSE r.request_count + 1 END,
        window_start = CASE WHEN now() - r.window_start > win THEN now() ELSE r.window_start END
    RETURNING request_count INTO hits;
    RETURN hits <= p_limit;
END;
$$;

REVOKE ALL ON FUNCTION public.hit_rate_limit(TEXT, INT, INT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.hit_rate_limit(TEXT, INT, INT) TO service_role;
