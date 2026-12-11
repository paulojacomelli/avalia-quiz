-- Modelos do Google que declaram generateContent mas não servem para gerar quizzes.
UPDATE public.settings
SET config = jsonb_set(config, '{text_excluded_patterns}',
    '["image","robotics","tts","nano-banana","lyria","omni","transcribe","antigravity","deep-research","computer-use"]'::jsonb)
WHERE id = 'model_exclusions';
