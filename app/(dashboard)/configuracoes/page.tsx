import { getProfile } from '@/lib/auth'
import { createClient } from '@/lib/supabase/server'
import ConfiguracoesClient from '@/components/configuracoes-client'

export default async function ConfiguracoesPage() {
  const { profile } = await getProfile()
  const supabase = await createClient()

  let nomeCliente: string | null = null
  if (profile.cliente_id) {
    const { data } = await supabase
      .from('clientes')
      .select('nome')
      .eq('id', profile.cliente_id)
      .single()
    nomeCliente = data?.nome ?? null
  }

  return (
    <ConfiguracoesClient
      perfil={{
        nome: profile.nome,
        email: profile.email,
        papel: profile.papel,
        cliente_id: profile.cliente_id,
        created_at: profile.created_at,
      }}
      nomeCliente={nomeCliente}
    />
  )
}
