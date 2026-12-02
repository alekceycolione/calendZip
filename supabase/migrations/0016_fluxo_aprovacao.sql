-- Fluxo de aprovação/publicação entre ALEKCEY e CLIENTE.
--
-- ⚠️ APLICAR ANTES de usar o fluxo novo. Sem esta migration o CHECK
--    constraint rejeita `aguardando_aprovacao` e `modificacoes_pedidas`, e
--    toda mudança de status falha com violação de constraint.
--
--    Como aplicar (escolha uma):
--    1. Supabase CLI:  supabase db push
--    2. Dashboard do Supabase → SQL Editor → colar este arquivo → Run
--
-- Novo conjunto de status (o fluxo do criativo até a publicação):
--
--   planejado              → criativo no calendário, ainda não entregue
--   aguardando_aprovacao   → ALEKCEY entregou o HTML; cliente vai revisar
--   modificacoes_pedidas   → cliente escreveu o que quer mudar
--   aprovado               → cliente aprovou; falta o ALEKCEY publicar
--   publicado              → no ar
--
-- Sai o status 'alterado': ele existia no CHECK constraint desde a
-- migration 0001 mas NUNCA era setado por nenhuma action (só aparecia
-- num <select> do admin). Linhas legadas com 'alterado' migram para
-- 'modificacoes_pedidas', que é o estado mais próximo do fluxo atual.

-- 1) DROP do CHECK antigo. Precisa ser ANTES do UPDATE: o constraint
--    vigente só aceita ('planejado', 'alterado', 'publicado', 'aprovado'),
--    então gravar 'modificacoes_pedidas' com ele ainda no lugar viola
--    23514 e aborta a migration.
ALTER TABLE public.entradas
  DROP CONSTRAINT IF EXISTS entradas_status_check;

-- 2) Migra os dados legados para o novo conjunto (agora sem constraint).
--
--    O destino de cada linha depende do que ela tem:
--      - com pedido de alteração → modificacoes_pedidas (o cliente espera
--        a correção)
--      - sem pedido, mas com criativo entregue → aguardando_aprovacao (o
--        criativo está no ar interno, esperando revisão)
--      - sem pedido e sem criativo → planejado (volta para "criativo ainda
--        não entregue", que é o estado real)
UPDATE public.entradas
SET status = CASE
  WHEN modificacoes IS NOT NULL AND btrim(modificacoes) <> ''
    THEN 'modificacoes_pedidas'
  WHEN jsonb_array_length(
         CASE WHEN jsonb_typeof(documentos) = 'array' THEN documentos ELSE '[]'::jsonb END
       ) > 0
    THEN 'aguardando_aprovacao'
  ELSE 'planejado'
END
WHERE status = 'alterado';

-- 3) CHECK novo, já com os dados migrados.
ALTER TABLE public.entradas
  ADD CONSTRAINT entradas_status_check
  CHECK (status IN (
    'planejado',
    'aguardando_aprovacao',
    'modificacoes_pedidas',
    'aprovado',
    'publicado'
  ));

-- 4) Índice para as consultas do board por status (quebra por calendário).
CREATE INDEX IF NOT EXISTS idx_entradas_calendario_status
  ON public.entradas (calendario_id, status);

COMMENT ON COLUMN public.entradas.status IS
  'Fluxo de revisão/publicação: planejado → aguardando_aprovacao → (aprovado → publicado | modificacoes_pedidas → aguardando_aprovacao).';
