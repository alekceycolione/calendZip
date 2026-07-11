-- Adiciona um campo para referenciar um vídeo armazenado FORA do app.
-- O app NÃO armazena o arquivo de vídeo — apenas guarda o caminho absoluto
-- no disco do usuário. O usuário cola o path manualmente no formulário.
--
-- Caso de uso: reels/animações em vídeo pesados que o cliente edita em software
-- local (CapCut, Premiere, DaVinci). O app só rastreia "onde está" o arquivo final.

ALTER TABLE public.entradas
  ADD COLUMN IF NOT EXISTS video_path TEXT;

COMMENT ON COLUMN public.entradas.video_path IS 'Caminho absoluto do vídeo na máquina do usuário (não é URL pública). Apenas referência — o arquivo não é enviado ao app.';
