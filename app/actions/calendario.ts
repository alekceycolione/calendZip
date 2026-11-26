'use server'

import { revalidatePath } from 'next/cache'
import { createClient, createAdminClient } from '@/lib/supabase/server'
import { getProfile, requireCliente, requireAdmin } from '@/lib/auth'
import { extrairPathStorage } from '@/lib/utils-storage'
import { registrarEvento, registrarEventoAdmin } from '@/lib/events'
import { ehColunaAusente } from '@/lib/supabase/erros'
import type { Database, DocumentoPost } from '@/lib/supabase/database.types'
import type { AlteracaoComDetalhes } from '@/app/actions/admin'

type Entrada = Database['public']['Tables']['entradas']['Row']

type AlteracaoPayload = {
  id: string
  campos: Partial<Entrada>
}

export async function getCalendarioDoCliente(): Promise<CalendarioComEntradas | null> {
  const { profile } = await requireCliente()
  const supabase = await createClient()

  // useClienteId pode ser null se a conta do cliente não foi vinculada
  if (!profile.cliente_id) {
    console.error('[getCalendarioDoCliente] profile sem cliente_id', profile.id)
    return null
  }

  const { data: calendario, error } = await supabase
    .from('calendarios')
    .select('*, entradas(*)')
    .eq('cliente_id', profile.cliente_id)
    .maybeSingle()

  if (error) {
    console.error('[getCalendarioDoCliente] Erro Supabase:', error)
    return null
  }

  if (!calendario) {
    // Caso comum: cliente foi criado mas o admin ainda não importou o xlsx.
    // Não é um erro do sistema — apenas estado inicial.
    return null
  }

  return calendario as unknown as CalendarioComEntradas
}

export type CalendarioComEntradas = {
  id: string
  cliente_id: string
  titulo: string
  created_at: string
  entradas: Entrada[]
  clientes: { nome: string } | null
}

export async function getCalendarioAdmin(): Promise<CalendarioComEntradas[]>
export async function getCalendarioAdmin(calendarioId: string): Promise<CalendarioComEntradas | null>
export async function getCalendarioAdmin(calendarioId?: string): Promise<CalendarioComEntradas | CalendarioComEntradas[] | null> {
  await requireAdmin()
  const supabase = await createClient()

  if (calendarioId) {
    const { data, error } = await supabase
      .from('calendarios')
      .select('*, clientes(nome), entradas(*)')
      .eq('id', calendarioId)
      .maybeSingle()

    if (error) {
      console.error('[getCalendarioAdmin] Erro Supabase:', error)
      return null
    }

    if (!data) {
      console.warn(`[getCalendarioAdmin] Calendário não encontrado: ${calendarioId}`)
      return null
    }

    return data as unknown as CalendarioComEntradas
  }

  const { data, error } = await supabase
    .from('calendarios')
    .select('*, clientes(nome), entradas(*)')

  if (error) {
    console.error('[getCalendarioAdmin] Erro Supabase:', error)
    return []
  }

  return (data || []) as unknown as CalendarioComEntradas[]
}

export async function salvarAlteracoes(alteracoes: AlteracaoPayload[]) {
  const { user, profile } = await getProfile()
  const supabase = await createClient()

  if (!alteracoes.length) {
    return { error: 'Nenhuma alteração para salvar.' }
  }

  // Busca entradas atuais para diff
  const ids = alteracoes.map((a) => a.id)
  const { data: entradasAtuais, error: fetchError } = await supabase
    .from('entradas')
    .select('*')
    .in('id', ids)

  if (fetchError || !entradasAtuais) {
    return { error: 'Erro ao carregar entradas para comparação.' }
  }

  const mapaAtuais = new Map(entradasAtuais.map((e) => [e.id, e]))

  // Validação básica
  for (const alt of alteracoes) {
    const atual = mapaAtuais.get(alt.id)
    if (!atual) {
      return { error: `Entrada ${alt.id} não encontrada.` }
    }
    if (profile.papel === 'cliente' && alt.campos.status) {
      // Cliente só pode marcar como 'aprovado' (ou manter o status atual)
      const statusEnviado = alt.campos.status as string
      if (statusEnviado !== 'aprovado' && statusEnviado !== atual.status) {
        return {
          error: 'Cliente só pode alterar o status para "aprovado".',
        }
      }
    }
    if (alt.campos.nota !== undefined && alt.campos.nota !== null) {
      const nota = alt.campos.nota
      if (!Number.isInteger(nota) || nota < 1 || nota > 5) {
        return { error: 'A nota deve ser um número inteiro de 1 a 5.' }
      }
    }
  }

  // Prepara updates com updated_at
  const updates = alteracoes.map((alt) => {
    const atual = mapaAtuais.get(alt.id)!
    const novoStatus =
      alt.campos.status !== undefined ? alt.campos.status : atual.status

    return {
      id: alt.id,
      calendario_id: atual.calendario_id,
      numero: alt.campos.numero ?? atual.numero,
      data_post: alt.campos.data_post ?? atual.data_post,
      hora_prevista: alt.campos.hora_prevista ?? atual.hora_prevista,
      plataforma: alt.campos.plataforma ?? atual.plataforma,
      pilar: alt.campos.pilar ?? atual.pilar,
      tema: alt.campos.tema ?? atual.tema,
      objetivo: alt.campos.objetivo ?? atual.objetivo,
      formato: alt.campos.formato ?? atual.formato,
      gancho: alt.campos.gancho ?? atual.gancho,
      legenda: alt.campos.legenda ?? atual.legenda,
      briefing: alt.campos.briefing ?? atual.briefing,
      cta: alt.campos.cta ?? atual.cta,
      compliance: alt.campos.compliance ?? atual.compliance,
      hashtags: alt.campos.hashtags !== undefined ? alt.campos.hashtags : atual.hashtags,
      status: novoStatus,
      imagens: alt.campos.imagens ?? atual.imagens,
      video_path: alt.campos.video_path !== undefined ? alt.campos.video_path : atual.video_path,
      horario_sugerido:
        alt.campos.horario_sugerido !== undefined
          ? alt.campos.horario_sugerido
          : atual.horario_sugerido,
      documentos:
        alt.campos.documentos !== undefined ? alt.campos.documentos : atual.documentos,
      nota: alt.campos.nota !== undefined ? alt.campos.nota : atual.nota,
      modificacoes:
        alt.campos.modificacoes !== undefined ? alt.campos.modificacoes : atual.modificacoes,
      updated_at: new Date().toISOString(),
    }
  })

  // Campos introduzidos pela migration 0015 (revisão de posts). Se a migration
  // ainda não foi aplicada no banco, o PostgREST rejeita o upsert inteiro —
  // nesse caso salvamos sem eles para o app não travar, e avisamos o usuário.
  const CAMPOS_REVISAO = ['documentos', 'nota', 'modificacoes'] as const
  type ChaveRevisao = (typeof CAMPOS_REVISAO)[number]
  type UpdateEntrada = (typeof updates)[number]
  type UpdateSemRevisao = Omit<UpdateEntrada, ChaveRevisao>

  let { error: updateError } = await supabase.from('entradas').upsert(updates)
  let camposIndisponiveis: string[] = []

  if (updateError && ehColunaAusente(updateError)) {
    const faltantes = CAMPOS_REVISAO.filter((campo) =>
      updateError!.message.includes(`'${campo}'`)
    )

    if (faltantes.length > 0) {
      camposIndisponiveis = [...faltantes]
      const updatesSemNovos: UpdateSemRevisao[] = updates.map((u) => {
        const { documentos, nota, modificacoes, ...resto } = u
        return resto
      })

      const retry = await supabase.from('entradas').upsert(updatesSemNovos)
      updateError = retry.error ?? null

      if (!updateError) {
        console.warn(
          '[salvarAlteracoes] Migration 0015 ainda não aplicada no banco. Salvos sem:',
          faltantes.join(', ')
        )
      }
    }
  }

  if (updateError) {
    return { error: 'Erro ao salvar alterações: ' + updateError.message }
  }

  // Limpeza de arquivos removidos: se o usuário removeu uma imagem ou um
  // documento pelo dialog, o array no DB foi atualizado mas o arquivo ainda
  // está no bucket. Calculamos o diff de URLs (antigas que não estão nas
  // novas) e apagamos do Storage via service_role. Operação best-effort: se
  // falhar, o save já foi feito e os arquivos serão limpos depois pelo script
  // scripts/cleanup-orphan-images.js.
  const arquivosParaRemover: string[] = []
  for (const alt of alteracoes) {
    const atual = mapaAtuais.get(alt.id)
    if (!atual) continue

    if (alt.campos.imagens !== undefined) {
      const atuaisArr: string[] = Array.isArray(atual.imagens) ? atual.imagens : []
      const novasArr: string[] = Array.isArray(alt.campos.imagens) ? alt.campos.imagens : []
      const conjuntoNovas = new Set(novasArr)
      for (const url of atuaisArr) {
        if (typeof url === 'string' && url.length > 0 && !conjuntoNovas.has(url)) {
          arquivosParaRemover.push(url)
        }
      }
    }

    if (alt.campos.documentos !== undefined && camposIndisponiveis.length === 0) {
      const atuaisDocs: DocumentoPost[] = Array.isArray(atual.documentos)
        ? atual.documentos
        : []
      const novasDocs: DocumentoPost[] = Array.isArray(alt.campos.documentos)
        ? alt.campos.documentos
        : []
      const conjuntoNovas = new Set(novasDocs.map((d) => d?.url))
      for (const doc of atuaisDocs) {
        if (doc?.url && !conjuntoNovas.has(doc.url)) {
          arquivosParaRemover.push(doc.url)
        }
      }
    }
  }

  if (arquivosParaRemover.length > 0) {
    const supabaseAdmin = await createAdminClient()
    const paths = arquivosParaRemover
      .map(extrairPathStorage)
      .filter((p): p is string => p !== null)

    if (paths.length > 0) {
      const { error: storageError } = await supabaseAdmin.storage
        .from('postagens')
        .remove(paths)

      if (storageError) {
        console.error(
          '[salvarAlteracoes] Falha ao remover do Storage (best-effort):',
          storageError.message
        )
      }
    }
  }

  // Registra alterações e notificações
  const alteracoesInserir = []
  const notificacoesInserir = []

  for (const alt of alteracoes) {
    const atual = mapaAtuais.get(alt.id)!
    const diff: Record<string, { de: unknown; para: unknown }> = {}

    for (const [chave, valor] of Object.entries(alt.campos)) {
      // Campos que não existem no banco não foram gravados — não entram no diff.
      if (camposIndisponiveis.includes(chave)) continue
      const de = atual[chave as keyof Entrada]
      if (de !== valor) {
        diff[chave] = { de, para: valor }
      }
    }

    if (Object.keys(diff).length === 0) continue

    alteracoesInserir.push({
      entrada_id: alt.id,
      usuario_id: user.id,
      diff,
    })
  }

  if (alteracoesInserir.length > 0) {
    const supabaseAdmin = await createAdminClient()
    const { data: alteracoesSalvas, error: alteracaoError } = await supabaseAdmin
      .from('alteracoes')
      .insert(alteracoesInserir)
      .select('id')

    if (alteracaoError) {
      return { error: 'Erro ao registrar histórico: ' + alteracaoError.message }
    }

    for (const alt of alteracoesSalvas || []) {
      notificacoesInserir.push({
        alteracao_id: alt.id,
        canal: 'email',
        estado: 'pendente' as const,
      })
    }

    if (notificacoesInserir.length > 0) {
      await supabaseAdmin.from('notificacoes').insert(notificacoesInserir)
    }

    // Evento de sistema: cliente aprovou uma entrada.
    // Útil para o admin ver no audit log sem precisar abrir o diff da entrada.
    for (let i = 0; i < alteracoesInserir.length; i++) {
      const inserida = alteracoesInserir[i]
      if (inserida.diff.status?.para === 'aprovado') {
        const entrada = mapaAtuais.get(inserida.entrada_id)
        if (!entrada) continue
        await registrarEvento({
          tipo: 'entrada_aprovada',
          descricao: `Postagem #${entrada.numero} "${entrada.tema || 'sem tema'}" aprovada por ${profile.nome}`,
          usuarioId: user.id,
          metadata: {
            entrada_id: inserida.entrada_id,
            calendario_id: entrada.calendario_id,
            numero: entrada.numero,
            data_post: entrada.data_post,
            status_anterior: inserida.diff.status.de,
          },
        })
      }
    }
  }

  revalidatePath('/cliente')
  revalidatePath('/admin')

  const avisos: string[] = []
  if (camposIndisponiveis.length > 0) {
    avisos.push(
      `Migration 0015 ainda não aplicada no banco: ${camposIndisponiveis.join(', ')} não foram salvos.`
    )
  }

  return { success: true, salvas: alteracoesInserir.length, avisos }
}

export async function marcarPublicado(entradaId: string, publicado: boolean) {
  await requireAdmin()
  const supabase = await createClient()

  const { error } = await supabase
    .from('entradas')
    .update({ status: publicado ? 'publicado' : 'planejado' })
    .eq('id', entradaId)

  if (error) {
    return { error: error.message }
  }

  revalidatePath('/admin')
  return { success: true }
}

function isValidDateStr(s: unknown): s is string {
  if (typeof s !== 'string') return false
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false
  const d = new Date(`${s}T00:00:00`)
  return !Number.isNaN(d.getTime())
}

function isValidTimeStr(s: unknown): s is string {
  if (typeof s !== 'string') return false
  return /^\d{2}:\d{2}(:\d{2})?$/.test(s)
}

export async function reagendarEntrada(
  entradaId: string,
  novaData: string,
  novaHora?: string
): Promise<{ ok: true } | { error: string }> {
  const { profile } = await getProfile()
  if (!profile.ativo) {
    return { error: 'Usuário inativo.' }
  }
  if (!isValidDateStr(novaData)) {
    return { error: 'Data inválida. Use YYYY-MM-DD.' }
  }
  if (novaHora !== undefined && !isValidTimeStr(novaHora)) {
    return { error: 'Hora inválida. Use HH:MM ou HH:MM:SS.' }
  }
  const hoje = new Date()
  hoje.setHours(0, 0, 0, 0)
  if (new Date(`${novaData}T00:00:00`) < hoje) {
    return { error: 'Não é possível reagendar para uma data no passado.' }
  }

  const supabase = await createClient()

  const { data: entrada, error: entradaErr } = await supabase
    .from('entradas')
    .select('id, data_post, hora_prevista, calendario_id, calendarios(cliente_id)')
    .eq('id', entradaId)
    .single()

  if (entradaErr || !entrada) {
    return { error: 'Entrada não encontrada.' }
  }

  const horaFinal = novaHora ?? entrada.hora_prevista
  const dataMudou = entrada.data_post !== novaData
  const horaMudou = novaHora !== undefined && entrada.hora_prevista !== novaHora

  if (!dataMudou && !horaMudou) {
    return { ok: true }
  }

  const updates: { data_post?: string; hora_prevista?: string } = {}
  if (dataMudou) updates.data_post = novaData
  if (horaMudou) updates.hora_prevista = horaFinal

  const { error: updateErr } = await supabase
    .from('entradas')
    .update(updates)
    .eq('id', entradaId)

  if (updateErr) {
    return { error: 'Erro ao reagendar: ' + updateErr.message }
  }

  const diff: Record<string, { de: unknown; para: unknown }> = {}
  if (dataMudou) diff.data_post = { de: entrada.data_post, para: novaData }
  if (horaMudou) diff.hora_prevista = { de: entrada.hora_prevista, para: horaFinal }

  if (Object.keys(diff).length > 0) {
    await supabase.from('alteracoes').insert({
      entrada_id: entradaId,
      usuario_id: profile.id,
      diff,
    })
  }

  revalidatePath('/admin/calendarios')
  revalidatePath('/cliente/calendario')
  return { ok: true }
}

export async function listarAlteracoesDoCalendario(calendarioId: string): Promise<AlteracaoComDetalhes[]> {
  await getProfile()
  const supabase = await createClient()

  const { data, error } = await supabase
    .from('alteracoes')
    .select('*, entradas!inner(numero, tema, data_post, calendario_id), usuarios(nome, email)')
    .eq('entradas.calendario_id', calendarioId)
    .order('criado_em', { ascending: false })
    .limit(10)

  if (error) {
    throw new Error('Erro ao buscar histórico do calendário: ' + error.message)
  }

  return (data || []) as unknown as AlteracaoComDetalhes[]
}

export async function excluirCalendario(
  calendarioId: string
): Promise<{ success: true } | { error: string }> {
  const { profile } = await requireAdmin()

  const supabase = await createClient()
  const supabaseAdmin = await createAdminClient()

  // Verifica se o calendário existe
  const { data: calendario, error: calErr } = await supabase
    .from('calendarios')
    .select('id, titulo, cliente_id, clientes(nome)')
    .eq('id', calendarioId)
    .single()

  if (calErr || !calendario) {
    return { error: 'Calendário não encontrado.' }
  }

  // Busca entradas para limpar imagens e documentos do Storage
  const { data: entradas } = await supabase
    .from('entradas')
    .select('imagens, documentos')
    .eq('calendario_id', calendarioId)

  // Limpa arquivos do Storage (best-effort)
  if (entradas && entradas.length > 0) {
    const paths: string[] = []
    for (const e of entradas) {
      const imgs = e.imagens as string[] | null
      if (imgs) {
        for (const url of imgs) {
          const p = extrairPathStorage(url)
          if (p) paths.push(p)
        }
      }
      const docs = e.documentos as DocumentoPost[] | null
      if (docs) {
        for (const doc of docs) {
          const p = doc?.url ? extrairPathStorage(doc.url) : null
          if (p) paths.push(p)
        }
      }
    }
    if (paths.length > 0) {
      await supabaseAdmin.storage.from('postagens').remove(paths)
    }
  }

  // Exclui o calendário (CASCADE apaga entradas, alterações, notificações)
  const { error: deleteErr } = await supabase
    .from('calendarios')
    .delete()
    .eq('id', calendarioId)

  if (deleteErr) {
    return { error: 'Erro ao excluir calendário: ' + deleteErr.message }
  }

  const nomeCliente = (calendario as unknown as { clientes: { nome: string } | null }).clientes?.nome || 'N/A'

  await registrarEventoAdmin({
    tipo: 'calendario_excluido',
    descricao: `Calendário "${calendario.titulo}" (cliente: ${nomeCliente}) excluído`,
    usuarioId: profile.id,
    metadata: {
      calendario_id: calendarioId,
      cliente_id: calendario.cliente_id,
      titulo: calendario.titulo,
      entradas_removidas: entradas?.length ?? 0,
    },
  })

  revalidatePath('/admin/calendarios')
  revalidatePath('/admin')
  return { success: true }
}

export async function excluirEntrada(
  entradaId: string
): Promise<{ success: true } | { error: string }> {
  const { profile } = await requireAdmin()
  const supabase = await createClient()
  const supabaseAdmin = await createAdminClient()

  // Busca a entrada para verificar que existe e obter dados para o log
  const { data: entrada, error: fetchErr } = await supabase
    .from('entradas')
    .select('id, numero, tema, data_post, calendario_id, imagens, documentos')
    .eq('id', entradaId)
    .single()

  if (fetchErr || !entrada) {
    return { error: 'Entrada não encontrada.' }
  }

  // Limpa arquivos do Storage (best-effort)
  const imgs = entrada.imagens as string[] | null
  const docs = entrada.documentos as DocumentoPost[] | null
  const urlsArquivos: string[] = [
    ...(imgs ?? []),
    ...(docs ?? []).map((d) => d?.url).filter((u): u is string => typeof u === 'string'),
  ]
  if (urlsArquivos.length > 0) {
    const paths = urlsArquivos
      .map(extrairPathStorage)
      .filter((p): p is string => p !== null)
    if (paths.length > 0) {
      await supabaseAdmin.storage.from('postagens').remove(paths)
    }
  }

  // Exclui a entrada (CASCADE apaga alterações e notificações associadas)
  const { error: deleteErr } = await supabase
    .from('entradas')
    .delete()
    .eq('id', entradaId)

  if (deleteErr) {
    return { error: 'Erro ao excluir postagem: ' + deleteErr.message }
  }

  await registrarEventoAdmin({
    tipo: 'entrada_excluida',
    descricao: `Postagem #${entrada.numero} "${entrada.tema || 'sem tema'}" excluída`,
    usuarioId: profile.id,
    metadata: {
      entrada_id: entradaId,
      calendario_id: entrada.calendario_id,
      numero: entrada.numero,
      data_post: entrada.data_post,
    },
  })

  revalidatePath('/admin/calendarios')
  revalidatePath('/cliente/calendario')
  return { success: true }
}
