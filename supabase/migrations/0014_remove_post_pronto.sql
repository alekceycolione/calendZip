-- Remove as colunas `legenda_final` e `slides_json` (e o índice GIN associado).
--
-- Por que: o app agora consolida tudo em uma única aba "Calendário" no diálogo
-- de edição. O conteúdo que ia em `legenda_final` (legenda final produzida
-- pelo admin) some — a versão final da legenda passa a ser a própria coluna
-- `legenda`, que já vinha do xlsx. A descrição dos slides do carrossel passa
-- a ser escrita em texto livre dentro do campo `briefing` (entre `legenda` e
-- `cta`).
--
-- A coluna `hashtags` (que vivia na mesma aba "Post pronto") é MANTIDA — ela
-- continua sendo importada/exportada via xlsx, e o Textarea de hashtags apenas
-- muda de aba na UI, indo para "Calendário".
--
-- A coluna `legenda_final` não é renomeada para `legenda` porque `legenda` já
-- existia e já é populada pelo import xlsx. Os dados que existiam em
-- `legenda_final` (se houver) NÃO são migrados — assume-se que durante o
-- período de transição o admin já tinha a versão final em `legenda`.
--
-- ATENÇÃO: rodar esta migration em produção APÓS o deploy do código novo
-- (calendario-cliente.tsx sem aba "Post pronto"). Caso contrário a aba
-- "Post pronto" deixará de funcionar com erro de coluna inexistente.

DROP INDEX IF EXISTS idx_entradas_slides_gin;

ALTER TABLE public.entradas
  DROP COLUMN IF EXISTS slides_json,
  DROP COLUMN IF EXISTS legenda_final;
