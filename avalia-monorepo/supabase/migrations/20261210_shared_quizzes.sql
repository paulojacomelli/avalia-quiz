-- Quizzes compartilhados (?quiz=id) e limite de escrita do servidor MCP.
-- Sem policies: clientes não listam nem escrevem; leem um quiz por id via RPC.
BEGIN;

CREATE TABLE IF NOT EXISTS public.shared_quizzes (
    id TEXT PRIMARY KEY DEFAULT replace(gen_random_uuid()::text, '-', ''),
    data JSONB NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE public.shared_quizzes ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.shared_quizzes FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.shared_quizzes TO service_role;

CREATE OR REPLACE FUNCTION public.get_shared_quiz(p_id TEXT)
RETURNS JSONB LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
    SELECT data || jsonb_build_object('id', id) FROM public.shared_quizzes WHERE id = p_id;
$$;
REVOKE ALL ON FUNCTION public.get_shared_quiz(TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_shared_quiz(TEXT) TO anon, authenticated, service_role;

CREATE TABLE IF NOT EXISTS public.mcp_rate_limits (
    rate_key TEXT PRIMARY KEY,
    hits TIMESTAMPTZ[] NOT NULL DEFAULT '{}'
);
ALTER TABLE public.mcp_rate_limits ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.mcp_rate_limits FROM PUBLIC, anon, authenticated;

-- Janela deslizante atômica: a linha fica travada durante a checagem.
CREATE OR REPLACE FUNCTION public.check_mcp_rate_limit(p_key TEXT, p_max INT, p_window_ms BIGINT)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
    v_window INTERVAL := p_window_ms * INTERVAL '1 millisecond';
    v_hits TIMESTAMPTZ[];
    v_now TIMESTAMPTZ;
BEGIN
    INSERT INTO public.mcp_rate_limits (rate_key) VALUES (p_key) ON CONFLICT DO NOTHING;
    SELECT hits INTO v_hits FROM public.mcp_rate_limits WHERE rate_key = p_key FOR UPDATE;
    v_now := clock_timestamp();
    v_hits := ARRAY(SELECT h FROM unnest(v_hits) AS h WHERE h > v_now - v_window ORDER BY h);

    IF cardinality(v_hits) >= p_max THEN
        RETURN jsonb_build_object('allowed', false, 'remaining', 0, 'retryAfterSeconds',
            GREATEST(1, CEIL(EXTRACT(EPOCH FROM (v_hits[1] + v_window - v_now)))::INT));
    END IF;

    UPDATE public.mcp_rate_limits SET hits = v_hits || v_now WHERE rate_key = p_key;
    RETURN jsonb_build_object('allowed', true, 'remaining', p_max - cardinality(v_hits) - 1, 'retryAfterSeconds', 0);
END;
$$;
REVOKE ALL ON FUNCTION public.check_mcp_rate_limit(TEXT, INT, BIGINT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.check_mcp_rate_limit(TEXT, INT, BIGINT) TO service_role;

COMMIT;
