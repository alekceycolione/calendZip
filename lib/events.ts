import { createClient, createAdminClient } from '@/lib/supabase/server'

export type TipoEvento =
  | 'backup_gerado'
  | 'export_completo'
  | 'importar_backup'
  | 'cliente_criado'
  | 'cliente_excluido'
  | 'usuario_criado'
  | 'usuario_excluido'
  | 'importar_xlsx'
  | 'entrada_reagendada'
  | 'entrada_enviada_aprovacao'
  | 'entrada_aprovada'
  | 'entrada_modificacoes_pedidas'
  | 'entrada_publicada'
  | 'entrada_status_alterado'
  | 'calendario_excluido'
  | 'entrada_excluida'

export type EventoMetadata = Record<string, unknown>

type RegistrarEventoArgs = {
  tipo: TipoEvento
  descricao: string
  usuarioId: string | null
  metadata?: EventoMetadata
}

/**
 * Registra um evento no audit log do sistema.
 *
 * Tabela `eventos` (diferente de `alteracoes` que é por entrada):
 * - `alteracoes` → mudanças em entradas específicas (campo a campo)
 * - `eventos`   → ações do sistema (backup, criar/excluir usuário, importar, etc.)
 *
 * Eventos são imutáveis: a policy do RLS bloqueia UPDATE e DELETE.
 */
export async function registrarEvento(args: RegistrarEventoArgs): Promise<void> {
  const supabase = await createClient()
  const { error } = await supabase.from('eventos').insert({
    tipo: args.tipo,
    descricao: args.descricao,
    usuario_id: args.usuarioId,
    metadata: args.metadata ?? {},
  })
  if (error) {
    // Audit log é best-effort: não bloqueia a ação principal
    console.error('[eventos] Falha ao registrar evento:', error.message)
  }
}

/**
 * Variante para Route Handlers que rodam após requireAdmin().
 * Usa service role bypassa RLS se necessário; mantém fallback silencioso.
 */
export async function registrarEventoAdmin(args: RegistrarEventoArgs): Promise<void> {
  try {
    const supabase = await createAdminClient()
    const { error } = await supabase.from('eventos').insert({
      tipo: args.tipo,
      descricao: args.descricao,
      usuario_id: args.usuarioId,
      metadata: args.metadata ?? {},
    })
    if (error) {
      console.error('[eventos] Falha ao registrar evento (admin):', error.message)
    }
  } catch (err) {
    console.error('[eventos] Exceção ao registrar evento:', err)
  }
}
