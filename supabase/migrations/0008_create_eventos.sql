-- Tabela de eventos do sistema (audit log)
-- Armazena ações executadas no sistema (backups, criação de usuários/clientes, importações, etc.)
-- DIFERENTE de `alteracoes` que registra mudanças em entradas específicas.

CREATE TABLE IF NOT EXISTS public.eventos (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tipo TEXT NOT NULL,
  descricao TEXT NOT NULL,
  usuario_id UUID REFERENCES public.usuarios(id) ON DELETE SET NULL,
  metadata JSONB NOT NULL DEFAULT '{}',
  criado_em TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Índices para queries comuns
CREATE INDEX IF NOT EXISTS idx_eventos_tipo ON public.eventos(tipo);
CREATE INDEX IF NOT EXISTS idx_eventos_criado_em ON public.eventos(criado_em DESC);
CREATE INDEX IF NOT EXISTS idx_eventos_usuario ON public.eventos(usuario_id);

-- Habilita RLS
ALTER TABLE public.eventos ENABLE ROW LEVEL SECURITY;

-- Admin pode ler todos os eventos
DROP POLICY IF EXISTS "eventos_admin_read" ON public.eventos;
CREATE POLICY "eventos_admin_read" ON public.eventos FOR SELECT TO authenticated
  USING (public.current_user_is_admin());

-- Admin pode inserir (para Server Actions e Route Handlers que rodam como o usuário autenticado)
DROP POLICY IF EXISTS "eventos_admin_insert" ON public.eventos;
CREATE POLICY "eventos_admin_insert" ON public.eventos FOR INSERT TO authenticated
  WITH CHECK (public.current_user_is_admin());

-- Ninguém pode atualizar/deletar eventos (imutável)
DROP POLICY IF EXISTS "eventos_no_update" ON public.eventos;
CREATE POLICY "eventos_no_update" ON public.eventos FOR UPDATE TO authenticated
  USING (false);

DROP POLICY IF EXISTS "eventos_no_delete" ON public.eventos;
CREATE POLICY "eventos_no_delete" ON public.eventos FOR DELETE TO authenticated
  USING (false);
