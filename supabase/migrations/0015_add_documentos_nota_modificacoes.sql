-- Adiciona à tabela `entradas` três campos ligados à REVISÃO dos posts:
--
--   documentos   → JSONB com os artefatos da postagem (png, svg, mp4, html)
--   nota         → nota geral da postagem (1-5) dada pelo cliente
--   modificacoes → texto do cliente com o que não gostou e quer trocar
--
-- Contexto: a cliente pediu para VER os posts antes de aprovar. Por isso
-- `documentos` guarda a URL pública de cada arquivo no bucket "postagens"
-- (mesmo bucket das imagens) — assim o cliente abre png/svg/mp4/html direto
-- pelo app e só depois aprova.
--
-- Formato de cada item em `documentos`:
--   { id, nome, tipo: 'png'|'svg'|'mp4'|'html', url, tamanho, nota }
-- `nota` por documento é a avaliação individual do cliente (1-5).

ALTER TABLE public.entradas
  ADD COLUMN IF NOT EXISTS documentos JSONB NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS nota SMALLINT,
  ADD COLUMN IF NOT EXISTS modificacoes TEXT;

-- Nota válida de 1 a 5 (NULL = ainda não avaliada).
-- O constraint anterior (se existir) é dropado primeiro para o script ser
-- idempotente em qualquer ambiente.
ALTER TABLE public.entradas
  DROP CONSTRAINT IF EXISTS entradas_nota_check;

ALTER TABLE public.entradas
  ADD CONSTRAINT entradas_nota_check
  CHECK (nota IS NULL OR nota BETWEEN 1 AND 5);

COMMENT ON COLUMN public.entradas.documentos IS
  'Artefatos da postagem (png, svg, mp4, html) enviados ao bucket "postagens". Array JSON: [{id, nome, tipo, url, tamanho, nota}].';

COMMENT ON COLUMN public.entradas.nota IS
  'Nota geral da postagem (1-5) dada pelo cliente. NULL = ainda não avaliada.';

COMMENT ON COLUMN public.entradas.modificacoes IS
  'Pedido de alteração do cliente: o que não gostou e o que quer trocar.';
