-- Visitantes (anon) não podem executar is_admin(), então a policy de leitura
-- deles não pode chamá-la (erro 42501).
BEGIN;

DROP POLICY IF EXISTS "Quizzes são públicos para leitura" ON public.generated_quizzes;
CREATE POLICY "Quizzes são públicos para leitura"
    ON public.generated_quizzes FOR SELECT
    TO anon
    USING (status = 'published');

DROP POLICY IF EXISTS "Usuários logados leem quizzes" ON public.generated_quizzes;
CREATE POLICY "Usuários logados leem quizzes"
    ON public.generated_quizzes FOR SELECT
    TO authenticated
    USING (status = 'published' OR public.is_admin());

COMMIT;
