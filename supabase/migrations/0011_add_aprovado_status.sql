-- Adiciona o status 'aprovado' ao CHECK constraint da coluna entradas.status.
-- Fluxo:
--   planejado → (admin marca alterado/publicado) OU (cliente aprova) → aprovado
--   aprovado  → (admin publica) → publicado
--
-- O constraint anterior foi criado inline em 0001/0003/0004 com nome
-- auto-gerado pelo Postgres (entradas_status_check). Para garantir
-- idempotência em qualquer ambiente, dropamos o nome conhecido e
-- recriamos de forma nomeada.

ALTER TABLE public.entradas
  DROP CONSTRAINT IF EXISTS entradas_status_check;

ALTER TABLE public.entradas
  ADD CONSTRAINT entradas_status_check
  CHECK (status IN ('planejado', 'alterado', 'publicado', 'aprovado'));
