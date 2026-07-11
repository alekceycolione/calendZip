'use server'

import { revalidatePath } from 'next/cache'
import { createClient, createAdminClient } from '@/lib/supabase/server'
import { getProfile, requireCliente, requireAdmin } from '@/lib/auth'
import { extrairPathStorage } from '@/lib/utils-storage'
import { registrarEvento, registrarEventoAdmin } from '@/lib/events'
import type { Database, Slide } from '@/lib/supabase/database.types'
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
      status: novoStatus,
      imagens: alt.campos.imagens ?? atual.imagens,
      video_path: alt.campos.video_path !== undefined ? alt.campos.video_path : atual.video_path,
      horario_sugerido:
        alt.campos.horario_sugerido !== undefined
          ? alt.campos.horario_sugerido
          : atual.horario_sugerido,
      updated_at: new Date().toISOString(),
    }
  })

  const { error: updateError } = await supabase.from('entradas').upsert(updates)

  if (updateError) {
    return { error: 'Erro ao salvar alterações: ' + updateError.message }
  }

  // Limpeza de imagens removidas: se o usuário removeu uma imagem pelo
  // dialog, o array no DB foi atualizado mas o arquivo ainda está no bucket.
  // Calculamos o diff de URLs (antigas que não estão nas novas) e apagamos
  // do Storage via service_role. Operação best-effort: se falhar, o save
  // já foi feito e os arquivos serão limpos depois pelo script
  // scripts/cleanup-orphan-images.js.
  const arquivosParaRemover: string[] = []
  for (const alt of alteracoes) {
    if (alt.campos.imagens === undefined) continue
    const atual = mapaAtuais.get(alt.id)
    if (!atual) continue
    const atuaisArr: string[] = Array.isArray(atual.imagens) ? atual.imagens : []
    const novasArr: string[] = Array.isArray(alt.campos.imagens) ? alt.campos.imagens : []
    const conjuntoNovas = new Set(novasArr)
    for (const url of atuaisArr) {
      if (typeof url === 'string' && url.length > 0 && !conjuntoNovas.has(url)) {
        arquivosParaRemover.push(url)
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

  return { success: true, salvas: alteracoesInserir.length }
}

export type PostCompletoPayload = {
  legenda_final: string | null
  hashtags: string | null
  slides: Slide[]
}

/**
 * Salva o "post completo" (legenda final, hashtags e descrição dos slides) de uma entrada.
 * Restrito ao admin — é o admin que produz o post depois que o cliente ajusta o calendário.
 * Registra evento no audit log (best-effort).
 */
export async function salvarPostCompleto(
  entradaId: string,
  payload: PostCompletoPayload
): Promise<{ ok: true } | { error: string }> {
  const { profile } = await requireAdmin()

  if (!entradaId || typeof entradaId !== 'string') {
    return { error: 'ID da entrada inválido.' }
  }

  if (!Array.isArray(payload.slides)) {
    return { error: 'Lista de slides inválida.' }
  }

  // Validação de cada slide: numero e texto obrigatórios
  for (let i = 0; i < payload.slides.length; i++) {
    const s = payload.slides[i]
    if (!s || typeof s !== 'object') {
      return { error: `Slide ${i + 1} inválido.` }
    }
    if (typeof s.texto !== 'string') {
      return { error: `Slide ${i + 1}: texto é obrigatório.` }
    }
    if (typeof s.numero !== 'number' || s.numero < 1) {
      return { error: `Slide ${i + 1}: número é obrigatório.` }
    }
    if (s.titulo !== undefined && s.titulo !== null && typeof s.titulo !== 'string') {
      return { error: `Slide ${i + 1}: título inválido.` }
    }
    if (s.visual !== undefined && s.visual !== null && typeof s.visual !== 'string') {
      return { error: `Slide ${i + 1}: descrição visual inválida.` }
    }
  }

  const hashtagsTrimmed = payload.hashtags?.trim() || null
  const legendaTrimmed = payload.legenda_final?.trim() || null

  const supabase = await createClient()

  // Confirma que a entrada existe e pega calendario_id pro log
  const { data: entrada, error: entradaErr } = await supabase
    .from('entradas')
    .select('id, numero, calendario_id')
    .eq('id', entradaId)
    .single()

  if (entradaErr || !entrada) {
    return { error: 'Entrada não encontrada.' }
  }

  const { error: updateErr } = await supabase
    .from('entradas')
    .update({
      legenda_final: legendaTrimmed,
      hashtags: hashtagsTrimmed,
      slides_json: payload.slides,
    })
    .eq('id', entradaId)

  if (updateErr) {
    return { error: 'Erro ao salvar post: ' + updateErr.message }
  }

  await registrarEventoAdmin({
    tipo: 'post_atualizado',
    descricao: `Post #${entrada.numero} atualizado (${payload.slides.length} slide(s))`,
    usuarioId: profile.id,
    metadata: {
      entrada_id: entradaId,
      calendario_id: entrada.calendario_id,
      total_slides: payload.slides.length,
      tem_legenda: !!legendaTrimmed,
      tem_hashtags: !!hashtagsTrimmed,
    },
  })

  revalidatePath('/admin/calendarios')
  revalidatePath('/cliente/calendario')
  return { ok: true }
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

  // Busca entradas para limpar imagens do Storage
  const { data: entradas } = await supabase
    .from('entradas')
    .select('imagens')
    .eq('calendario_id', calendarioId)

  // Limpa imagens do Storage (best-effort)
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
    .select('id, numero, tema, data_post, calendario_id, imagens')
    .eq('id', entradaId)
    .single()

  if (fetchErr || !entrada) {
    return { error: 'Entrada não encontrada.' }
  }

  // Limpa imagens do Storage (best-effort)
  const imgs = entrada.imagens as string[] | null
  if (imgs && imgs.length > 0) {
    const paths = imgs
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
