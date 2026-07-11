-- Adiciona a coluna briefing (TEXT) à tabela entradas.
--
-- O briefing é um texto de contexto/instruções rápidas para o conteúdo da postagem
-- (público-alvo, pontos a destacar, referências, restrições, etc.) — fica entre
-- "Legenda completa" e "CTA" no fluxo de planejamento.
--
-- Diferente de `legenda` (que é o texto FINAL pronto para publicar), o briefing
-- é um rascunho/instrução de produção: pode ser editado tanto pelo admin quanto
-- pelo cliente e fica visível no diálogo Editar postagem.

ALTER TABLE public.entradas
  ADD COLUMN IF NOT EXISTS briefing TEXT;

COMMENT ON COLUMN public.entradas.briefing IS
  'Briefing/instruções de produção do conteúdo (público-alvo, pontos a destacar, referências, restrições). Diferente de `legenda` (texto final pronto para publicar) e de `legenda_final` (legenda produzida pelo admin na aba Post pronto).';
