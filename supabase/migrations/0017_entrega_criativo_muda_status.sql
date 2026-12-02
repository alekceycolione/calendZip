-- Colocar o criativo (documentos) na postagem é o que a leva para
-- "aguardando aprovação" — o "gera HTML e coloca no sistema, deixando o item
-- no status (aguardando aprovação)" do fluxo (regra em lib/status.ts).
--
-- Até aqui o status só mudava por action explícita, então postagens cujo
-- criativo já estava entregue ficaram em 'planejado'. A inconsistência:
--
--   status = 'planejado'  →  "criativo ainda não entregue"
--
-- ... mas com documento anexado o criativo ESTÁ entregue. Corrige o estado
-- dessas linhas para que a contagem do dashboard do cliente bata com a
-- realidade.
--
-- Idempotente: só mexe em linhas que ainda estão inconsistentes.

UPDATE public.entradas
SET status = 'aguardando_aprovacao'
WHERE status = 'planejado'
  AND jsonb_typeof(documentos) = 'array'
  AND jsonb_array_length(documentos) > 0;
