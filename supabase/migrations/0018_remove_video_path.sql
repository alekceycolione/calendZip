-- Remove o campo `video_path` (caminho local do vídeo na máquina do admin).
--
-- Por que: o campo nunca foi usado — o app não faz upload de vídeo, só
-- guardava um caminho absoluto que o cliente não tem como abrir. Ficava como
-- um campo morto na UI (dialog, tabela e card do board), no export JSON e no
-- tipo do banco.
--
-- O que substitui: o criativo de vídeo entra como documento mp4 em
-- `entradas.documentos` (bucket "postagens"), que o cliente consegue abrir.
--
-- A coluna some do banco, do tipo gerado, do export JSON e da UI.

ALTER TABLE public.entradas
  DROP COLUMN IF EXISTS video_path;
