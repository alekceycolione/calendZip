-- Adiciona a coluna horario_sugerido (TIME) à tabela entradas.
--
-- Diferente de hora_prevista (que é o horário real/efetivo de publicação,
-- preenchido pelo admin), horario_sugerido é uma SUGESTÃO do planejador
-- no momento do import xlsx — indica o melhor horário para postar segundo
-- o template de calendário.
--
-- O app não sobrescreve hora_prevista com horario_sugerido: são campos
-- independentes. O admin pode usar o sugerido como ponto de partida ao
-- definir o efetivo.

ALTER TABLE public.entradas
  ADD COLUMN IF NOT EXISTS horario_sugerido TIME;

COMMENT ON COLUMN public.entradas.horario_sugerido IS
  'Horário sugerido para a publicação (TIME, HH:MM:SS). Vem do xlsx de import. Diferente de hora_prevista (horário efetivo/real).';
