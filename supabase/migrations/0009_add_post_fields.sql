-- Adiciona campos para armazenar o "post completo" (legenda final, hashtags, slides do carrossel).
-- Esses campos ficam na própria `entradas` (1:1) — preenchidos pelo admin depois de produzir o post.
-- RLS já existente de `entradas` continua aplicando (cliente só vê/edita do próprio calendário;
-- mas aqui só admin preenche — vamos reforçar a checagem no server action).

ALTER TABLE public.entradas
  ADD COLUMN IF NOT EXISTS legenda_final TEXT,
  ADD COLUMN IF NOT EXISTS hashtags TEXT,
  ADD COLUMN IF NOT EXISTS slides_json JSONB NOT NULL DEFAULT '[]'::jsonb;

-- Índice GIN em slides_json pra queries futuras (ex: buscar por texto de um slide)
CREATE INDEX IF NOT EXISTS idx_entradas_slides_gin ON public.entradas USING GIN (slides_json);
