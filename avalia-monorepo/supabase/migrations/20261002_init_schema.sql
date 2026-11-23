-- ==============================================================================
-- Migration: 20261002_init_schema.sql (Revisado v5 - Arquitetura de Defesa em Profundidade)
-- Projeto: Avalia Quiz
-- Descrição: 
--   - Rate limit atômico (sem race condition) com duplo teto (Dispositivo + IP Kong/Supabase).
--   - Extração do último hop confiável de x-forwarded-for.
--   - Auto-purge probabilístico de janelas expiradas.
--   - Posse do Quiz via auth.uid() (created_by) com anon-auth.
--   - Upload de áudio TTS restrito exclusivamente ao criador do quiz (limite de 1MB por arquivo).
-- ==============================================================================

-- 1. Extensões
CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- 2. Concessão de uso do schema public
GRANT USAGE ON SCHEMA public TO anon, authenticated;

-- 3. Tabela: generated_quizzes com vínculo de posse (created_by)
CREATE TABLE IF NOT EXISTS public.generated_quizzes (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    title TEXT NOT NULL,
    focal_theme TEXT,
    app_name TEXT NOT NULL,
    theme TEXT NOT NULL DEFAULT 'Geral',
    sub_topic TEXT DEFAULT '',
    keywords TEXT[] NOT NULL DEFAULT '{}',
    questions JSONB NOT NULL DEFAULT '[]',
    client_id TEXT NOT NULL DEFAULT 'anonymous',
    created_by UUID NOT NULL DEFAULT auth.uid(), -- Vincula estritamente ao auth.uid() do usuário
    user_agent TEXT,
    ai_model TEXT,
    status TEXT NOT NULL DEFAULT 'published',
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),

    -- Constraints de integridade e proteção contra payloads abusivos
    CONSTRAINT chk_quiz_title_len CHECK (char_length(title) BETWEEN 3 AND 200),
    CONSTRAINT chk_quiz_app_len CHECK (char_length(app_name) BETWEEN 2 AND 80),
    CONSTRAINT chk_quiz_theme_len CHECK (char_length(theme) <= 100),
    CONSTRAINT chk_quiz_client_len CHECK (char_length(client_id) BETWEEN 2 AND 120),
    CONSTRAINT chk_quiz_status CHECK (status IN ('published', 'flagged', 'hidden')),
    CONSTRAINT chk_quiz_questions_count CHECK (jsonb_array_length(questions) BETWEEN 1 AND 50),
    CONSTRAINT chk_quiz_questions_size CHECK (pg_column_size(questions) <= 65536) -- Máx 64KB
);

CREATE INDEX IF NOT EXISTS idx_quizzes_app_theme_status ON public.generated_quizzes(app_name, theme, status);
CREATE INDEX IF NOT EXISTS idx_quizzes_created_at ON public.generated_quizzes(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_quizzes_creator ON public.generated_quizzes(created_by);

-- 4. Tabela: telemetry_logs
CREATE TABLE IF NOT EXISTS public.telemetry_logs (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    event_type TEXT NOT NULL,
    app_name TEXT NOT NULL,
    topic TEXT,
    client_id TEXT NOT NULL,
    anonymous_uid TEXT,
    user_agent TEXT,
    metadata JSONB NOT NULL DEFAULT '{}',
    iso_date TIMESTAMPTZ NOT NULL DEFAULT now(),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),

    -- Constraints de tamanho para evitar exaustão de disco por spam
    CONSTRAINT chk_telem_event_len CHECK (char_length(event_type) BETWEEN 2 AND 100),
    CONSTRAINT chk_telem_app_len CHECK (char_length(app_name) BETWEEN 2 AND 80),
    CONSTRAINT chk_telem_client_len CHECK (char_length(client_id) BETWEEN 2 AND 120),
    CONSTRAINT chk_telem_metadata_size CHECK (pg_column_size(metadata) <= 32768) -- Máx 32KB
);

CREATE INDEX IF NOT EXISTS idx_telemetry_created_at ON public.telemetry_logs(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_telemetry_event_app ON public.telemetry_logs(event_type, app_name);

-- 5. Tabela: admins
CREATE TABLE IF NOT EXISTS public.admins (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID REFERENCES auth.users(id) ON DELETE SET NULL,
    email TEXT UNIQUE NOT NULL,
    active BOOLEAN NOT NULL DEFAULT true,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 6. Tabela: settings
CREATE TABLE IF NOT EXISTS public.settings (
    id TEXT PRIMARY KEY,
    config JSONB NOT NULL DEFAULT '{}',
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Conceder permissões para os roles da API REST do Supabase
GRANT ALL ON TABLE public.generated_quizzes TO anon, authenticated;
GRANT ALL ON TABLE public.telemetry_logs TO anon, authenticated;
GRANT ALL ON TABLE public.admins TO anon, authenticated;
GRANT ALL ON TABLE public.settings TO anon, authenticated;

-- ─── RATE LIMIT ATÔMICO COM DUPLO TETO (IP + DISPOSITIVO) ──────────────────────
CREATE TABLE IF NOT EXISTS public.rate_limits (
    rate_key TEXT PRIMARY KEY,
    request_count INT NOT NULL DEFAULT 1,
    window_start TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_rate_limits_window ON public.rate_limits(window_start);

-- Proteção total de rate_limits: RLS ativo, sem policies, REVOKE total para anon/authenticated
ALTER TABLE public.rate_limits ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.rate_limits FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.check_rate_limit()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    headers JSON;
    raw_forwarded TEXT;
    ip_parts TEXT[];
    client_ip TEXT;
    device_id TEXT;
    key_device TEXT;
    key_ip TEXT;
    count_device INT;
    count_ip INT;
    limit_device INT;
    limit_ip INT;
    window_interval INTERVAL;
BEGIN
    -- 1. Obter o IP do cliente de headers validados pelo Gateway Cloudflare/Kong do Supabase
    -- Comprovado empiricamente: 'sb-forwarded-for' e 'cf-connecting-ip' são imutáveis e protegidos contra spoof na borda
    BEGIN
        headers := current_setting('request.headers', true)::json;
        client_ip := COALESCE(headers->>'sb-forwarded-for', headers->>'cf-connecting-ip');
        IF client_ip IS NULL THEN
            raw_forwarded := headers->>'x-forwarded-for';
            IF raw_forwarded IS NOT NULL AND length(trim(raw_forwarded)) > 0 THEN
                ip_parts := regexp_split_to_array(raw_forwarded, '\s*,\s*');
                client_ip := trim(ip_parts[array_length(ip_parts, 1)]);
            ELSE
                client_ip := NULL;
            END IF;
        END IF;
    EXCEPTION WHEN OTHERS THEN
        client_ip := NULL;
    END;

    -- FAIL-CLOSED: Rejeita sumariamente requisições sem identificador de rede confiável
    IF client_ip IS NULL OR length(trim(client_ip)) = 0 THEN
        RAISE EXCEPTION 'Acesso negado: identificador de rede ausente ou invalido.';
    END IF;

    -- Normalização segura de rede com tratamento de erro (fail-closed em caso de IP malformado)
    BEGIN
        IF family(client_ip::inet) = 6 THEN
            client_ip := host(network(set_masklen(client_ip::inet, 64))) || '/64';
        ELSE
            client_ip := host(client_ip::inet);
        END IF;
    EXCEPTION WHEN OTHERS THEN
        RAISE EXCEPTION 'Acesso negado: formato de IP invalido.';
    END;

    device_id := COALESCE(NULLIF(trim(NEW.client_id), ''), 'anon_dev');

    -- 2. Configurar parâmetros de duplo teto (dispositivo estrito + IP amplo para NAT)
    IF TG_TABLE_NAME = 'generated_quizzes' THEN
        limit_device := 10; -- Máximo 10 quizzes/hora por dispositivo
        limit_ip := 30;     -- Máximo 30 quizzes/hora por rede/IP público /64 (tolera NAT escolar/móvel)
        window_interval := INTERVAL '1 hour';
        key_device := 'dev:quiz:' || client_ip || ':' || device_id;
        key_ip := 'ip:quiz:' || client_ip;
    ELSIF TG_TABLE_NAME = 'telemetry_logs' THEN
        limit_device := 120; -- Máximo 120 logs/min por dispositivo
        limit_ip := 600;     -- Máximo 600 logs/min por rede/IP público
        window_interval := INTERVAL '1 minute';
        key_device := 'dev:telem:' || client_ip || ':' || device_id;
        key_ip := 'ip:telem:' || client_ip;
    END IF;

    -- 3. Auto-purge probabilístico (~5% das requests) para limpeza de janelas expiradas
    IF random() < 0.05 THEN
        DELETE FROM public.rate_limits WHERE rate_limits.window_start < (now() - INTERVAL '2 hours');
    END IF;

    -- 4. UPSERT ATÔMICO para limite de DISPOSITIVO (sem race condition)
    INSERT INTO public.rate_limits (rate_key, request_count, window_start)
    VALUES (key_device, 1, now())
    ON CONFLICT (rate_key) DO UPDATE
    SET request_count = CASE 
            WHEN now() - rate_limits.window_start > window_interval THEN 1 
            ELSE rate_limits.request_count + 1 
        END,
        window_start = CASE 
            WHEN now() - rate_limits.window_start > window_interval THEN now() 
            ELSE rate_limits.window_start 
        END
    RETURNING request_count INTO count_device;

    IF count_device > limit_device THEN
        RAISE EXCEPTION 'Rate limit excedido por dispositivo: maximo de % por janela.', limit_device;
    END IF;

    -- 5. UPSERT ATÔMICO para limite de IP (impede rotação maliciosa de device_id no mesmo IP)
    INSERT INTO public.rate_limits (rate_key, request_count, window_start)
    VALUES (key_ip, 1, now())
    ON CONFLICT (rate_key) DO UPDATE
    SET request_count = CASE 
            WHEN now() - rate_limits.window_start > window_interval THEN 1 
            ELSE rate_limits.request_count + 1 
        END,
        window_start = CASE 
            WHEN now() - rate_limits.window_start > window_interval THEN now() 
            ELSE rate_limits.window_start 
        END
    RETURNING request_count INTO count_ip;

    IF count_ip > limit_ip THEN
        RAISE EXCEPTION 'Rate limit excedido para a rede (IP): maximo de % por janela.', limit_ip;
    END IF;

    RETURN NEW;
END;
$$;

-- Revogar execução da função de trigger de rate limit (não invocável via RPC)
REVOKE ALL ON FUNCTION public.check_rate_limit() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_quiz_rate_limit ON public.generated_quizzes;
CREATE TRIGGER trg_quiz_rate_limit
    BEFORE INSERT ON public.generated_quizzes
    FOR EACH ROW
    EXECUTE FUNCTION public.check_rate_limit();

DROP TRIGGER IF EXISTS trg_telemetry_rate_limit ON public.telemetry_logs;
CREATE TRIGGER trg_telemetry_rate_limit
    BEFORE INSERT ON public.telemetry_logs
    FOR EACH ROW
    EXECUTE FUNCTION public.check_rate_limit();

-- ─── ROW LEVEL SECURITY (RLS) ─────────────────────────────────────────────────
ALTER TABLE public.generated_quizzes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.telemetry_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.admins ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.settings ENABLE ROW LEVEL SECURITY;

-- Helper function de verificação de admin (Segura, claim validada, provider oficial)
CREATE OR REPLACE FUNCTION public.is_admin()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
    SELECT EXISTS (
        SELECT 1 FROM public.admins
        WHERE LOWER(admins.email) = LOWER(auth.jwt() ->> 'email')
          AND admins.active = true
          AND (auth.jwt() ->> 'aud') = 'authenticated'
          AND (
              (auth.jwt() ->> 'email_verified')::boolean = true
              OR (auth.jwt() -> 'app_metadata' ->> 'provider') = 'google'
          )
    );
$$;

REVOKE EXECUTE ON FUNCTION public.is_admin() FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.is_admin() FROM anon;
GRANT EXECUTE ON FUNCTION public.is_admin() TO authenticated;

-- Regras: generated_quizzes (Leitura restrita a status='published' ou admin)
DROP POLICY IF EXISTS "Quizzes são públicos para leitura" ON public.generated_quizzes;
CREATE POLICY "Quizzes são públicos para leitura"
    ON public.generated_quizzes FOR SELECT
    TO anon, authenticated
    USING (status = 'published' OR public.is_admin());

-- Inserção de quizzes permitida exclusivamente a usuários com sessão válida (anônima ou autenticada)
-- WITH CHECK estrito: created_by DEVE coincidir exatamente com auth.uid(), impedindo personificação de posse
DROP POLICY IF EXISTS "Inserção pública de quizzes" ON public.generated_quizzes;
DROP POLICY IF EXISTS "Inserção autenticada de quizzes" ON public.generated_quizzes;
CREATE POLICY "Inserção autenticada de quizzes"
    ON public.generated_quizzes FOR INSERT
    TO authenticated
    WITH CHECK (
        created_by = (SELECT auth.uid())
        AND auth.uid() IS NOT NULL
        AND status = 'published'
    );

DROP POLICY IF EXISTS "Admins gerenciam quizzes" ON public.generated_quizzes;
CREATE POLICY "Admins gerenciam quizzes"
    ON public.generated_quizzes FOR UPDATE
    TO authenticated
    USING (public.is_admin())
    WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS "Admins excluem quizzes" ON public.generated_quizzes;
CREATE POLICY "Admins excluem quizzes"
    ON public.generated_quizzes FOR DELETE
    TO authenticated
    USING (public.is_admin());

-- Regras: telemetry_logs (Inserção pública; Leitura restrita a administradores)
DROP POLICY IF EXISTS "Inserção irrestrita de telemetria" ON public.telemetry_logs;
CREATE POLICY "Inserção irrestrita de telemetria"
    ON public.telemetry_logs FOR INSERT
    TO anon, authenticated
    WITH CHECK (true);

DROP POLICY IF EXISTS "Admins consultam telemetria" ON public.telemetry_logs;
CREATE POLICY "Admins consultam telemetria"
    ON public.telemetry_logs FOR SELECT
    TO authenticated
    USING (public.is_admin());

-- Regras: admins
DROP POLICY IF EXISTS "Usuário consulta seu próprio status de admin" ON public.admins;
CREATE POLICY "Usuário consulta seu próprio status de admin"
    ON public.admins FOR SELECT
    TO authenticated
    USING (
        LOWER(admins.email) = LOWER(auth.jwt() ->> 'email')
        OR admins.user_id = (SELECT auth.uid())
    );

DROP POLICY IF EXISTS "Admins gerenciam lista de admins" ON public.admins;
CREATE POLICY "Admins gerenciam lista de admins"
    ON public.admins FOR ALL
    TO authenticated
    USING (public.is_admin())
    WITH CHECK (public.is_admin());

-- Regras: settings
DROP POLICY IF EXISTS "Configurações públicas para leitura" ON public.settings;
CREATE POLICY "Configurações públicas para leitura"
    ON public.settings FOR SELECT
    TO anon, authenticated
    USING (true);

DROP POLICY IF EXISTS "Admins alteram configurações" ON public.settings;
CREATE POLICY "Admins alteram configurações"
    ON public.settings FOR ALL
    TO authenticated
    USING (public.is_admin())
    WITH CHECK (public.is_admin());

-- ─── STORAGE BUCKET: quiz-audio ──────────────────────────────────────────────
-- Limite reduzido para 300KB (otimizado para áudio TTS de questões individuais)
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
    'quiz-audio',
    'quiz-audio',
    true,
    307200, -- 300 KB limite por áudio TTS
    ARRAY['audio/mpeg', 'audio/mp3']
)
ON CONFLICT (id) DO UPDATE SET
    public = true,
    file_size_limit = 307200,
    allowed_mime_types = ARRAY['audio/mpeg', 'audio/mp3'];

DROP POLICY IF EXISTS "Áudios públicos para reprodução" ON storage.objects;
CREATE POLICY "Áudios públicos para reprodução"
    ON storage.objects FOR SELECT
    TO anon, authenticated
    USING (bucket_id = 'quiz-audio');

-- Upload permitido exclusivamente ao CRIADOR do quiz (vinculado por auth.uid() anônimo ou logado)
DROP POLICY IF EXISTS "Upload de áudios de quiz permitido" ON storage.objects;
CREATE POLICY "Upload de áudios de quiz permitido"
    ON storage.objects FOR INSERT
    TO authenticated
    WITH CHECK (
        bucket_id = 'quiz-audio'
        AND (storage.extension(name) IN ('mp3', 'mpeg'))
        -- Exige formato exato: {uuid}/q_{index}.mp3 onde index varia de 0 a 49
        AND name ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/q_([0-9]|[1-4][0-9])\.mp3$'
        -- O usuário que faz o upload DEVE ser o criador legítimo do quiz
        AND EXISTS (
            SELECT 1 FROM public.generated_quizzes
            WHERE id = (storage.foldername(name))[1]::uuid
              AND created_by = (SELECT auth.uid())
              AND status = 'published'
        )
    );

-- UPDATE e DELETE são estritamente negados para usuários comuns (sobrescrita bloqueada)
DROP POLICY IF EXISTS "Admins gerenciam áudios" ON storage.objects;
CREATE POLICY "Admins gerenciam áudios"
    ON storage.objects FOR ALL
    TO authenticated
    USING (public.is_admin())
    WITH CHECK (public.is_admin());
