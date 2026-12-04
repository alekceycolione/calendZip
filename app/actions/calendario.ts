'use server'

import { revalidatePath } from 'next/cache'
import { createClient, createAdminClient } from '@/lib/supabase/server'
import { getProfile, requireCliente, requireAdmin } from '@/lib/auth'
import { extrairPathStorage } from '@/lib/utils-storage'
import { registrarEventoAdmin } from '@/lib/events'
import type { TipoEvento } from '@/lib/events'
import { ehColunaAusente, ehConstraintDeStatusViolada } from '@/lib/supabase/erros'
import { valoresIguais } from '@/lib/valores'
import {
  labelDe,
  statusAposEdicaoDoAdmin,
  statusAposEdicaoDoCliente,
  transicaoValida,
  type StatusEntrada,
} from '@/lib/status'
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

  if (!profile.ativo) {
    return { error: 'Usuário inativo.' }
  }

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
    // O status NÃO vem do payload: ele só muda por uma ação explícita do
    // fluxo (enviar_para_aprovacao / aprovar / solicitar_alteracoes /
    // publicar) ou pela regra do cliente em `statusAposEdicaoDoCliente`.
    // Qualquer `status` enviado aqui é ignorado.
    if (alt.campos.nota !== undefined && alt.campos.nota !== null) {
      const nota = alt.campos.nota
      if (!Number.isInteger(nota) || nota < 1 || nota > 5) {
        return { error: 'A nota deve ser um número inteiro de 1 a 5.' }
      }
    }
  }

  // Diff real de cada entrada (só os campos que MUDARAM) + status derivado.
  //
  // O diff é calculado ANTES do write porque o status sai dele, e não do
  // payload cru: um campo tocado e revertido não pode contar como alteração.
  //
  // O status nunca vem do payload:
  //  - admin: colocar o criativo (`documentos`) na postagem é o que a leva
  //    para `aguardando_aprovacao` (regra `statusAposEdicaoDoAdmin`); os
  //    outros campos não mexem no status.
  //  - cliente: a regra `statusAposEdicaoDoCliente` move a postagem para
  //    `modificacoes_pedidas` quando ela escreve o pedido de alteração, e
  //    devolve para `aguardando_aprovacao` quando edita uma postagem que
  //    já estava aprovada.
  const diffsPorEntrada = new Map<string, Record<string, { de: unknown; para: unknown }>>()
  const statusPorEntrada = new Map<string, StatusEntrada>()
  const camposFinaisPorEntrada = new Map<string, Record<string, unknown>>()

  for (const alt of alteracoes) {
    const atual = mapaAtuais.get(alt.id)!
    const diff: Record<string, { de: unknown; para: unknown }> = {}
    const valoresAlterados: Record<string, unknown> = {}

    for (const [chave, valor] of Object.entries(alt.campos)) {
      // O status é calculado (não vem do payload).
      if (chave === 'status') continue
      const de = atual[chave as keyof Entrada]
      // Comparação por CONTEÚDO: `documentos`/`imagens` são JSONB e o `===`
      // compararia só a referência — o array do banco e o do cliente são
      // sempre referências diferentes, o que marcaria alteração fantasma
      // (e derrubaria o status de `aprovado` sem motivo).
      if (!valoresIguais(de, valor)) {
        diff[chave] = { de, para: valor }
        valoresAlterados[chave] = valor
      }
    }

    const statusAtual = atual.status as StatusEntrada
    const novoStatus =
      profile.papel === 'cliente'
        ? statusAposEdicaoDoCliente(statusAtual, valoresAlterados)
        : statusAposEdicaoDoAdmin(statusAtual, valoresAlterados)

    // O admin que reenvia o criativo resolveu o pedido do cliente: o texto
    // é limpo para a próxima revisão começar do zero.
    if (
      profile.papel === 'admin' &&
      statusAtual === 'modificacoes_pedidas' &&
      novoStatus === 'aguardando_aprovacao' &&
      valoresAlterados.modificacoes === undefined
    ) {
      diff.modificacoes = { de: atual.modificacoes, para: null }
      valoresAlterados.modificacoes = null
    }

    diffsPorEntrada.set(alt.id, diff)
    camposFinaisPorEntrada.set(alt.id, valoresAlterados)
    statusPorEntrada.set(alt.id, novoStatus)
  }

  // Prepara updates com updated_at
  const updates = alteracoes.map((alt) => {
    const atual = mapaAtuais.get(alt.id)!
    const novoStatus = statusPorEntrada.get(alt.id)!
    const finais = camposFinaisPorEntrada.get(alt.id) ?? {}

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
      horario_sugerido:
        alt.campos.horario_sugerido !== undefined
          ? alt.campos.horario_sugerido
          : atual.horario_sugerido,
      documentos:
        alt.campos.documentos !== undefined ? alt.campos.documentos : atual.documentos,
      nota: alt.campos.nota !== undefined ? alt.campos.nota : atual.nota,
      modificacoes:
        finais.modificacoes !== undefined
          ? (finais.modificacoes as string | null)
          : alt.campos.modificacoes !== undefined
            ? alt.campos.modificacoes
            : atual.modificacoes,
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

      // O status foi derivado do diff, que inclui os campos que agora não
      // podem ser gravados. Um campo que não foi salvo não pode virar status:
      // a postagem ficaria em "Modificações pedidas" sem o pedido existir.
      // Recalcula o status ignorando os campos indisponíveis.
      for (const alt of alteracoes) {
        const statusAtual = mapaAtuais.get(alt.id)!.status as StatusEntrada
        const valoresSemIndisponiveis: Record<string, unknown> = {}
        for (const [chave, valor] of Object.entries(
          diffsPorEntrada.get(alt.id) ?? {}
        )) {
          if (camposIndisponiveis.includes(chave)) continue
          valoresSemIndisponiveis[chave] = valor.para
        }
        statusPorEntrada.set(
          alt.id,
          profile.papel === 'cliente'
            ? statusAposEdicaoDoCliente(statusAtual, valoresSemIndisponiveis)
            : statusAposEdicaoDoAdmin(statusAtual, valoresSemIndisponiveis)
        )
      }

      const updatesSemNovos: UpdateSemRevisao[] = updates.map((u, i) => {
        const { documentos, nota, modificacoes, ...resto } = u
        return { ...resto, status: statusPorEntrada.get(alteracoes[i].id) ?? u.status } as UpdateSemRevisao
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
    if (ehConstraintDeStatusViolada(updateError)) {
      return {
        error:
          'A migration 0016 (fluxo de aprovação) ainda não foi aplicada no banco. ' +
          'Aplique-a antes de usar o fluxo de aprovação.',
      }
    }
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
    // Diff já calculado antes do write (só campos que realmente mudaram).
    const diff: Record<string, { de: unknown; para: unknown }> = {
      ...(diffsPorEntrada.get(alt.id) ?? {}),
    }

    // Campos que não existem no banco não foram gravados — não entram no diff.
    for (const indisponivel of camposIndisponiveis) {
      delete diff[indisponivel]
    }

    // A mudança de status é parte da alteração e precisa aparecer no diff.
    const statusNovo = statusPorEntrada.get(alt.id)
    if (statusNovo && statusNovo !== atual.status) {
      diff.status = { de: atual.status, para: statusNovo }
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
  }

  revalidatePath('/cliente/calendario')
  revalidatePath('/cliente')
  revalidatePath('/admin/calendarios')
  revalidatePath('/admin')

  const avisos: string[] = []
  if (camposIndisponiveis.length > 0) {
    avisos.push(
      `Migration 0015 ainda não aplicada no banco: ${camposIndisponiveis.join(', ')} não foram salvos.`
    )
  }

  // Informa quando a edição moveu a postagem no fluxo — o status muda por
  // regra (admin entrega o criativo / cliente pede alteração / cliente edita
  // postagem aprovada), e o usuário precisa saber disso.
  //
  // A transição implícita também é registrada em `eventos`: é uma mudança de
  // status real, mesmo sem action explícita.
  const fluxo: string[] = []
  const statusMovido = alteracoesInserir.filter((a) => a.diff.status)
  for (const movida of statusMovido) {
    const para = movida.diff.status!.para as StatusEntrada
    const de = movida.diff.status!.de as StatusEntrada
    if (de === para) continue
    const entrada = mapaAtuais.get(movida.entrada_id)
    const numero = entrada?.numero ?? ''
    const tema = entrada?.tema || 'sem tema'

    // Entrega do criativo pelo admin é o evento "enviada para aprovação";
    // os demais são mudanças de status genéricas.
    const adminEntregouCriativo =
      profile.papel === 'admin' && para === 'aguardando_aprovacao'

    if (adminEntregouCriativo) {
      // Só em `fluxo`: a UI mostra como sucesso, sem duplicar no aviso.
      fluxo.push(`Postagem #${numero} enviada para aprovação.`)
    } else {
      avisos.push(
        `Postagem #${numero}: status "${labelDe(de)}" → "${labelDe(para)}".`
      )
    }

    await registrarEventoAdmin({
      tipo: adminEntregouCriativo
        ? 'entrada_enviada_aprovacao'
        : 'entrada_status_alterado',
      descricao: adminEntregouCriativo
        ? `Postagem #${numero} "${tema}" enviada para aprovação por ${profile.nome}`
        : `Postagem #${numero} "${tema}" — status "${labelDe(de)}" → "${labelDe(para)}" por ${profile.nome}`,
      usuarioId: user.id,
      metadata: {
        entrada_id: movida.entrada_id,
        calendario_id: entrada?.calendario_id,
        numero: entrada?.numero,
        status_anterior: de,
        status_novo: para,
        origem: profile.papel === 'admin' ? 'entrega_criativo' : 'edicao_cliente',
      },
    })
  }

  return { success: true, salvas: alteracoesInserir.length, avisos, fluxo }
}

// ---------------------------------------------------------------------------
// Ações do fluxo de aprovação/publicação
//
// O status de uma postagem só muda por estas ações. Cada uma valida o papel
// de quem chama e se a transição é permitida a partir do status atual
// (matriz em `lib/status.ts`).
// ---------------------------------------------------------------------------

type ResultadoFluxo = { ok: true } | { error: string }

/** Busca a entrada e devolve já com o status tipado. */
async function buscarEntrada(
  supabase: Awaited<ReturnType<typeof createClient>>,
  entradaId: string
): Promise<{ entrada: Entrada } | { error: string }> {
  const { data, error } = await supabase
    .from('entradas')
    .select('*')
    .eq('id', entradaId)
    .maybeSingle()

  if (error) {
    return { error: 'Erro ao carregar a postagem: ' + error.message }
  }
  if (!data) {
    return { error: 'Postagem não encontrada.' }
  }
  return { entrada: data as Entrada }
}

/**
 * Grava a nova status da postagem e registra o histórico (diff) da mudança.
 *
 * O diff vai para `alteracoes` (auditoria por entrada) e dispara a mesma
 * notificação best-effort de `salvarAlteracoes`.
 */
async function aplicarTransicaoStatus(
  entrada: Entrada,
  statusAnterior: StatusEntrada,
  statusNovo: StatusEntrada,
  usuarioId: string,
  opcoes: {
    campos?: Record<string, unknown>
    evento: {
      tipo: TipoEvento
      descricao: string
      metadata?: Record<string, unknown>
    }
  }
): Promise<{ erro?: string }> {
  const supabase = await createClient()
  const campos = opcoes.campos ?? {}

  const update: Record<string, unknown> = {
    status: statusNovo,
    updated_at: new Date().toISOString(),
  }
  for (const [chave, valor] of Object.entries(campos)) {
    update[chave] = valor
  }

  let { error: updateError } = await supabase
    .from('entradas')
    .update(update as Database['public']['Tables']['entradas']['Update'])
    .eq('id', entrada.id)

  // Coluna ausente (migration 0015 não aplicada): o status é o essencial —
  // grava só ele para não travar a ação de fluxo.
  let camposSalvos = true
  if (updateError && ehColunaAusente(updateError)) {
    camposSalvos = false
    const { error: retryError } = await supabase
      .from('entradas')
      .update({
        status: statusNovo,
        updated_at: new Date().toISOString(),
      })
      .eq('id', entrada.id)
    updateError = retryError ?? null
    if (!updateError) {
      console.warn(
        '[aplicarTransicaoStatus] Migration 0015 ainda não aplicada no banco. Salvos só o status.'
      )
    }
  }

  if (updateError) {
    if (ehConstraintDeStatusViolada(updateError)) {
      return {
        erro:
          'A migration 0016 (fluxo de aprovação) ainda não foi aplicada no banco. ' +
          'Aplique-a antes de usar o fluxo de aprovação.',
      }
    }
    return { erro: 'Erro ao alterar o status: ' + updateError.message }
  }

  const diff: Record<string, { de: unknown; para: unknown }> = {}
  const entradaComoRecord = entrada as unknown as Record<string, unknown>
  // Campos que não foram gravados (coluna ausente) não entram no diff.
  if (camposSalvos) {
    for (const [chave, valor] of Object.entries(campos)) {
      const de = entradaComoRecord[chave]
      if (!valoresIguais(de, valor)) {
        diff[chave] = { de, para: valor }
      }
    }
  }
  diff.status = { de: statusAnterior, para: statusNovo }

  const supabaseAdmin = await createAdminClient()
  const { data: alteracao, error: alteracaoError } = await supabaseAdmin
    .from('alteracoes')
    .insert({ entrada_id: entrada.id, usuario_id: usuarioId, diff })
    .select('id')
    .single()

  if (alteracaoError) {
    return { erro: 'Erro ao registrar histórico: ' + alteracaoError.message }
  }

  // Mesma tratagem best-effort de `salvarAlteracoes`.
  await supabaseAdmin.from('notificacoes').insert({
    alteracao_id: alteracao.id,
    canal: 'email',
    estado: 'pendente' as const,
  })

  // `registrarEventoAdmin` usa service role: a policy de `eventos` só
  // permite INSERT para admin, e estas ações são executadas pelo CLIENTE
  // tanto quanto pelo admin.
  await registrarEventoAdmin({
    tipo: opcoes.evento.tipo,
    descricao: opcoes.evento.descricao,
    usuarioId,
    metadata: opcoes.evento.metadata ?? {},
  })

  return {}
}

/**
 * Revalida as telas dos dois lados — o fluxo atravessa admin e cliente.
 * Os paths são específicos: `revalidatePath('/admin')` só invalida a página
 * `/admin`, não as rotas aninhadas como `/admin/calendarios`.
 */
function revalidarFluxo() {
  revalidatePath('/admin/calendarios')
  revalidatePath('/admin')
  revalidatePath('/cliente/calendario')
  revalidatePath('/cliente')
}

/**
 * ALEKCEY entrega o criativo (HTML/artefatos) e manda a postagem para o
 * cliente revisar. É o ponto de entrada do ciclo de aprovação.
 */
export async function enviarParaAprovacao(entradaId: string): Promise<ResultadoFluxo> {
  const { user, profile } = await getProfile()
  if (profile.papel !== 'admin' || !profile.ativo) {
    return { error: 'Apenas o administrador envia postagens para aprovação.' }
  }

  const supabase = await createClient()
  const resultado = await buscarEntrada(supabase, entradaId)
  if ('error' in resultado) return resultado

  const entrada = resultado.entrada
  const statusAtual = entrada.status as StatusEntrada

  if (!transicaoValida('enviar_para_aprovacao', statusAtual, 'admin')) {
    return {
      error: `Não é possível mandar para aprovação a partir de "${labelDe(statusAtual)}".`,
    }
  }

  // Sem criativo o cliente não tem o que revisar.
  const documentos = Array.isArray(entrada.documentos) ? entrada.documentos : []
  if (documentos.length === 0) {
    return {
      error:
        'Envie pelo menos um documento (o criativo) antes de mandar para aprovação.',
    }
  }

  // O admin está entregando uma versão nova para o cliente revisar: qualquer
  // pedido de alteração anterior ficou sem objeto (e sem virar ruído na
  // revisão seguinte).
  const { erro } = await aplicarTransicaoStatus(
    entrada,
    statusAtual,
    'aguardando_aprovacao',
    user.id,
    {
      campos: { modificacoes: null },
      evento: {
        tipo: 'entrada_enviada_aprovacao',
        descricao: `Postagem #${entrada.numero} "${entrada.tema || 'sem tema'}" enviada para aprovação por ${profile.nome}`,
        metadata: {
          entrada_id: entrada.id,
          calendario_id: entrada.calendario_id,
          numero: entrada.numero,
          status_anterior: statusAtual,
        },
      },
    }
  )

  if (erro) return { error: erro }

  revalidarFluxo()
  return { ok: true }
}

/**
 * A postagem é aprovada. Quem aprova é o CLIENTE — mas o ADMIN também pode:
 * uma postagem em "aguardando aprovação" não tinha nenhuma ação disponível
 * para o admin, e o dono do produto precisa aprovar sem trocar de conta.
 */
export async function aprovarPostagem(entradaId: string): Promise<ResultadoFluxo> {
  const { user, profile } = await getProfile()
  if ((profile.papel !== 'cliente' && profile.papel !== 'admin') || !profile.ativo) {
    return { error: 'Apenas o cliente ou o administrador aprova postagens.' }
  }

  const supabase = await createClient()
  const resultado = await buscarEntrada(supabase, entradaId)
  if ('error' in resultado) return resultado

  const entrada = resultado.entrada
  const statusAtual = entrada.status as StatusEntrada

  if (!transicaoValida('aprovar', statusAtual, profile.papel)) {
    return {
      error: `Esta postagem não está aguardando aprovação (status atual: "${labelDe(statusAtual)}").`,
    }
  }

  const { erro } = await aplicarTransicaoStatus(
    entrada,
    statusAtual,
    'aprovado',
    user.id,
    {
      // Aprovar descarta qualquer pedido de alteração em aberto: não se
      // aprova e pede mudança ao mesmo tempo. Sem isso, um texto de
      // "Modificações solicitadas" sobreviveria à aprovação e voltaria a
      // aparecer no pedido para o admin corrigir.
      campos: { modificacoes: null },
      evento: {
        tipo: 'entrada_aprovada',
        descricao: `Postagem #${entrada.numero} "${entrada.tema || 'sem tema'}" aprovada por ${profile.nome}`,
        metadata: {
          entrada_id: entrada.id,
          calendario_id: entrada.calendario_id,
          numero: entrada.numero,
          status_anterior: statusAtual,
        },
      },
    }
  )

  if (erro) return { error: erro }

  revalidarFluxo()
  return { ok: true }
}

/**
 * CLIENTE escreve o que quer alterar. O pedido fica em `entradas.modificacoes`
 * e a postagem vai para `modificacoes_pedidas`, aguardando o ALEKCEY corrigir.
 */
export async function solicitarAlteracoes(
  entradaId: string,
  texto: string
): Promise<ResultadoFluxo> {
  const { user, profile } = await getProfile()
  if (profile.papel !== 'cliente' || !profile.ativo) {
    return { error: 'Apenas o cliente solicita alterações.' }
  }

  const pedido = (texto ?? '').trim()
  if (!pedido) {
    return { error: 'Descreva o que você quer alterar antes de enviar.' }
  }

  const supabase = await createClient()
  const resultado = await buscarEntrada(supabase, entradaId)
  if ('error' in resultado) return resultado

  const entrada = resultado.entrada
  const statusAtual = entrada.status as StatusEntrada

  if (!transicaoValida('solicitar_alteracoes', statusAtual, 'cliente')) {
    return {
      error: `Esta postagem não está aguardando aprovação (status atual: "${labelDe(statusAtual)}").`,
    }
  }

  const { erro } = await aplicarTransicaoStatus(
    entrada,
    statusAtual,
    'modificacoes_pedidas',
    user.id,
    {
      campos: { modificacoes: pedido },
      evento: {
        tipo: 'entrada_modificacoes_pedidas',
        descricao: `Postagem #${entrada.numero} "${entrada.tema || 'sem tema'}" — alteração solicitada por ${profile.nome}`,
        metadata: {
          entrada_id: entrada.id,
          calendario_id: entrada.calendario_id,
          numero: entrada.numero,
          status_anterior: statusAtual,
          pedido,
        },
      },
    }
  )

  if (erro) return { error: erro }

  revalidarFluxo()
  return { ok: true }
}

/** ALEKCEY revisa e publica uma postagem já aprovada pelo cliente. */
export async function publicarPostagem(entradaId: string): Promise<ResultadoFluxo> {
  const { user, profile } = await getProfile()
  if (profile.papel !== 'admin' || !profile.ativo) {
    return { error: 'Apenas o administrador publica postagens.' }
  }

  const supabase = await createClient()
  const resultado = await buscarEntrada(supabase, entradaId)
  if ('error' in resultado) return resultado

  const entrada = resultado.entrada
  const statusAtual = entrada.status as StatusEntrada

  if (!transicaoValida('publicar', statusAtual, 'admin')) {
    return {
      error: `Só é possível publicar uma postagem aprovada pelo cliente (status atual: "${labelDe(statusAtual)}").`,
    }
  }

  const { erro } = await aplicarTransicaoStatus(
    entrada,
    statusAtual,
    'publicado',
    user.id,
    {
      evento: {
        tipo: 'entrada_publicada',
        descricao: `Postagem #${entrada.numero} "${entrada.tema || 'sem tema'}" publicada por ${profile.nome}`,
        metadata: {
          entrada_id: entrada.id,
          calendario_id: entrada.calendario_id,
          numero: entrada.numero,
          status_anterior: statusAtual,
        },
      },
    }
  )

  if (erro) return { error: erro }

  revalidarFluxo()
  return { ok: true }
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
