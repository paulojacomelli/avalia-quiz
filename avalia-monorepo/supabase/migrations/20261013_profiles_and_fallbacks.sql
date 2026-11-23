-- ==============================================================================
-- Migration: 20261013_profiles_and_fallbacks.sql
-- Descrição:
--   - Criação da tabela profiles para gestão de planos (PRO vs Free/BYOK).
--   - Registro de fallbacks configuráveis de IA na tabela settings.
--   - Funções auxiliares de checagem de plano PRO.
-- ==============================================================================

CREATE TABLE IF NOT EXISTS public.profiles (
    id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
    email TEXT,
    display_name TEXT,
    avatar_url TEXT,
    is_pro BOOLEAN NOT NULL DEFAULT false,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

GRANT ALL ON TABLE public.profiles TO anon, authenticated;

-- Inserção de configuração dinâmica de resiliência (sem modelos fixos chumbados)
INSERT INTO public.settings (id, config)
VALUES ('ai_fallback_config', '{
  "enabled": true,
  "max_attempts": 3,
  "timeout_seconds": 30,
  "only_validated": true,
  "preferred_order": {}
}')
ON CONFLICT (id) DO UPDATE SET config = excluded.config;
