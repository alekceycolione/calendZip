'use server'

import { revalidatePath } from 'next/cache'
import { createClient, createAdminClient } from '@/lib/supabase/server'
import { requireAdmin } from '@/lib/auth'
import { importarBanco, reUploadImagens, reUploadDocumentos, type ExportCompleto, type ImportResult, type ImagemZip } from '@/lib/backup-completo'
import { registrarEvento } from '@/lib/events'
import * as XLSX from 'xlsx'
import type { AdminUserAttributes } from '@supabase/supabase-js'

const COLUNAS_OBRIGATORIAS = [
  'Nº',
  'Data',
  'Plataforma',
  'Pilar',
  'Tema',
  'Objetivo',
  'Formato',
  'Gancho',
  'Legenda Completa',
  'CTA',
  'Compliance',
]

/**
 * Converte uma célula de data do xlsx para o formato DATE do Postgres (YYYY-MM-DD).
 *
 * Aceita os seguintes formatos:
 *   - "DD/MM/AAAA", "DD-MM-AAAA", "DD.MM.AAAA" (com ou sem sufixo "(Seg)")
 *   - "D/M/AA" ou "DD/MM/AA" (ano 2 dígitos → assume 20xx)
 *   - "AAAA-MM-DD" (ISO 8601)
 *   - Número serial do Excel (ex: 45841)
 *   - Objeto Date do JS
 *
 * Retorna null para vazio ou inválido. O caller é responsável por logar o
 * valor original para diagnóstico.
 */
function formatDate(value: unknown): string | null {
  if (value === null || value === undefined || value === '') return null

  if (value instanceof Date) {
    if (isNaN(value.getTime())) return null
    return value.toISOString().split('T')[0]
  }

  if (typeof value === 'number') {
    const date = XLSX.SSF.parse_date_code(value)
    if (date && date.y && date.m && date.d) {
      const y = date.y
      const m = String(date.m).padStart(2, '0')
      const d = String(date.d).padStart(2, '0')
      return `${y}-${m}-${d}`
    }
  }

  if (typeof value === 'string') {
    const trimmed = value.trim()
    if (!trimmed) return null

    // Remove sufixos de dia da semana: " (Seg)", "(Monday)", " - segunda", etc.
    // Só remove se o conteúdo for alfabético (não dígitos) para não comer partes de data.
    const cleanValue = trimmed
      .replace(/\s*[(\[][A-Za-zÀ-ÿ]+[)\]]\s*$/, '')
      .replace(/\s+[\-–—]\s+[A-Za-zÀ-ÿ]+$/, '')
      .trim()

    // Tenta formato BR com /, - ou . como separador: DD/MM/AAAA, DD-MM-AAAA, DD.MM.AAAA
    const brMatch = cleanValue.match(/^(\d{1,2})[\/\-.](\d{1,2})[\/\-.](\d{2,4})$/)
    if (brMatch) {
      const d = brMatch[1].padStart(2, '0')
      const m = brMatch[2].padStart(2, '0')
      let y = brMatch[3]
      if (y.length === 2) y = '20' + y
      if (y.length === 4) {
        return `${y}-${m}-${d}`
      }
    }

    // Tenta ISO: AAAA-MM-DD (com ou sem hora)
    const isoMatch = cleanValue.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/)
    if (isoMatch) {
      const y = isoMatch[1]
      const m = isoMatch[2].padStart(2, '0')
      const d = isoMatch[3].padStart(2, '0')
      return `${y}-${m}-${d}`
    }

    // Fallback: tenta new Date() (ISO completo, RFC 2822, etc.)
    const parsed = new Date(cleanValue)
    if (!isNaN(parsed.getTime())) return parsed.toISOString().split('T')[0]
  }

  return null
}

/**
 * Trunca um valor para log/erro, mostrando tipo e preview.
 */
function previewValor(value: unknown, maxLen = 30): string {
  if (value === null || value === undefined) return 'vazio'
  if (value instanceof Date) return `Date(${value.toISOString().split('T')[0]})`
  if (typeof value === 'string') {
    const s = value.trim()
    if (s.length === 0) return 'string vazia'
    if (s.length <= maxLen) return `"${s}"`
    return `"${s.slice(0, maxLen)}…"`
  }
  return `${typeof value}(${String(value).slice(0, maxLen)})`
}

/**
 * Converte uma célula de horário do xlsx para o formato TIME do Postgres (HH:MM:SS).
 * Aceita: string "HH:MM" ou "H:MM", número serial Excel, Date.
 * Retorna null para vazio ou inválido.
 */
function formatTime(value: string | Date | number | undefined): string | null {
  if (value === null || value === undefined || value === '') return null
  if (value instanceof Date) {
    const h = String(value.getHours()).padStart(2, '0')
    const m = String(value.getMinutes()).padStart(2, '0')
    return `${h}:${m}:00`
  }
  if (typeof value === 'number') {
    const d = XLSX.SSF.parse_date_code(value)
    if (d) {
      const h = String(d.H ?? 0).padStart(2, '0')
      const m = String(d.M ?? 0).padStart(2, '0')
      return `${h}:${m}:00`
    }
  }
  if (typeof value === 'string') {
    const match = value.trim().match(/^(\d{1,2}):(\d{2})/)
    if (match) {
      const h = match[1].padStart(2, '0')
      const m = match[2]
      return `${h}:${m}:00`
    }
  }
  return null
}

export async function criarCliente(
  prevState: unknown,
  formData: FormData
) {
  await requireAdmin()
  const supabase = await createClient()
  const supabaseAdmin = await createAdminClient()

  const nome = String(formData.get('nome') || '').trim()
  const email = String(formData.get('email') || '').trim().toLowerCase()
  const nomeUsuario = String(formData.get('nome_usuario') || '').trim()
  const senha = String(formData.get('senha') || '')

  if (!nome || !email || !nomeUsuario || !senha) {
    return { error: 'Preencha todos os campos.' }
  }

  const { data: cliente, error: clienteError } = await supabase
    .from('clientes')
    .insert({ nome })
    .select('id')
    .single()

  if (clienteError || !cliente) {
    return { error: 'Erro ao criar cliente: ' + (clienteError?.message || '') }
  }

  const { data: authUser, error: authError } = await supabaseAdmin.auth.admin.createUser({
    email,
    password: senha,
    email_confirm: true,
    user_metadata: {
      nome: nomeUsuario,
      papel: 'cliente',
      cliente_id: cliente.id,
    },
  })

  if (authError || !authUser.user) {
    await supabase.from('clientes').delete().eq('id', cliente.id)
    return { error: 'Erro ao criar usuário: ' + (authError?.message || '') }
  }

  const { error: calError } = await supabase
    .from('calendarios')
    .insert({ cliente_id: cliente.id, titulo: `Calendário ${nome}` })

  if (calError) {
    return { error: 'Cliente criado, mas erro ao criar calendário: ' + calError.message }
  }

  revalidatePath('/admin')
  return { success: true, message: 'Cliente e usuário criados.' }
}

export type UsuarioComCliente = {
  id: string
  nome: string
  email: string
  papel: 'admin' | 'cliente'
  cliente_id: string | null
  ativo: boolean
  created_at: string
  clientes: { nome: string } | null
}

export type AlteracaoComDetalhes = {
  id: string
  entrada_id: string
  usuario_id: string
  diff: Record<string, { de: unknown; para: unknown }>
  criado_em: string
  entradas: { numero: number; tema: string | null; data_post: string; calendario_id: string } | null
  usuarios: { nome: string; email: string; clientes: { nome: string } | null } | null
}

export async function listarUsuarios(): Promise<UsuarioComCliente[]> {
  await requireAdmin()
  const supabase = await createClient()

  const { data, error } = await supabase
    .from('usuarios')
    .select('*, clientes(nome)')
    .order('created_at', { ascending: false })

  if (error) {
    throw new Error('Erro ao listar usuários: ' + error.message)
  }

  return (data || []) as unknown as UsuarioComCliente[]
}

export type ClienteSimples = {
  id: string
  nome: string
}

export async function listarClientes(): Promise<ClienteSimples[]> {
  await requireAdmin()
  const supabase = await createClient()

  const { data, error } = await supabase
    .from('clientes')
    .select('id, nome')
    .order('nome', { ascending: true })

  if (error) {
    throw new Error('Erro ao listar clientes: ' + error.message)
  }

  return (data || []) as unknown as ClienteSimples[]
}

export type ClienteEstatisticas = {
  id: string
  nome: string
  totalEntradas: number
  dataMaisAntiga: string | null
  dataMaisRecente: string | null
}

export async function obterEstatisticasClientes(): Promise<ClienteEstatisticas[]> {
  await requireAdmin()
  const supabase = await createClient()

  const { data: clientes, error: cliErr } = await supabase
    .from('clientes')
    .select('id, nome, calendarios(id)')
    .order('nome', { ascending: true })

  if (cliErr) {
    throw new Error('Erro ao listar clientes: ' + cliErr.message)
  }

  const lista = (clientes || []) as unknown as Array<{
    id: string
    nome: string
    calendarios: { id: string }[] | null
  }>

  const resultado: ClienteEstatisticas[] = []

  for (const cli of lista) {
    const calIds = (cli.calendarios || []).map((c) => c.id)
    if (calIds.length === 0) {
      resultado.push({
        id: cli.id,
        nome: cli.nome,
        totalEntradas: 0,
        dataMaisAntiga: null,
        dataMaisRecente: null,
      })
      continue
    }

    const { data: agg, error: aggErr } = await supabase
      .from('entradas')
      .select('data_post', { count: 'exact', head: false })
      .in('calendario_id', calIds)
      .order('data_post', { ascending: true })
      .limit(1)

    if (aggErr) {
      resultado.push({
        id: cli.id,
        nome: cli.nome,
        totalEntradas: 0,
        dataMaisAntiga: null,
        dataMaisRecente: null,
      })
      continue
    }

    const { count } = await supabase
      .from('entradas')
      .select('id', { count: 'exact', head: true })
      .in('calendario_id', calIds)

    const { data: maisRecente } = await supabase
      .from('entradas')
      .select('data_post')
      .in('calendario_id', calIds)
      .order('data_post', { ascending: false })
      .limit(1)

    const dataMaisAntiga = agg && agg.length > 0 ? agg[0].data_post : null
    const dataMaisRecente =
      maisRecente && maisRecente.length > 0 ? maisRecente[0].data_post : null

    resultado.push({
      id: cli.id,
      nome: cli.nome,
      totalEntradas: count ?? 0,
      dataMaisAntiga,
      dataMaisRecente,
    })
  }

  return resultado
}

export type PreviewBackup = {
  totalEntradas: number
  totalAlteracoes: number
  porStatus: Record<string, number>
}

export async function obterPreviewBackup(
  clienteId: string,
  inicio: string,
  fim: string
): Promise<PreviewBackup> {
  await requireAdmin()
  const supabase = await createClient()

  const dataRegex = /^\d{4}-\d{2}-\d{2}$/
  if (!dataRegex.test(inicio) || !dataRegex.test(fim) || fim < inicio) {
    return { totalEntradas: 0, totalAlteracoes: 0, porStatus: {} }
  }

  const { data: cliente } = await supabase
    .from('clientes')
    .select('id, calendarios(id)')
    .eq('id', clienteId)
    .single()

  const calIds = ((cliente as unknown as { calendarios: { id: string }[] | null } | null)?.calendarios || []).map(
    (c) => c.id
  )
  if (calIds.length === 0) {
    return { totalEntradas: 0, totalAlteracoes: 0, porStatus: {} }
  }

  const { data: entradas, count } = await supabase
    .from('entradas')
    .select('id, status', { count: 'exact' })
    .in('calendario_id', calIds)
    .gte('data_post', inicio)
    .lte('data_post', fim)

  const entradaIds = (entradas || []).map((e) => e.id)
  const porStatus: Record<string, number> = {}
  for (const e of (entradas || []) as Array<{ status: string }>) {
    porStatus[e.status] = (porStatus[e.status] || 0) + 1
  }

  let totalAlteracoes = 0
  if (entradaIds.length > 0) {
    const { count: altCount } = await supabase
      .from('alteracoes')
      .select('id', { count: 'exact', head: true })
      .in('entrada_id', entradaIds)
    totalAlteracoes = altCount ?? 0
  }

  return {
    totalEntradas: count ?? 0,
    totalAlteracoes,
    porStatus,
  }
}

export async function listarAlteracoes(): Promise<AlteracaoComDetalhes[]> {
  await requireAdmin()
  const supabase = await createClient()

  const { data, error } = await supabase
    .from('alteracoes')
    .select('*, entradas(numero, tema, data_post, calendario_id), usuarios(nome, email, clientes(nome))')
    .order('criado_em', { ascending: false })
    .limit(200)

  if (error) {
    throw new Error('Erro ao listar alterações: ' + error.message)
  }

  return (data || []) as unknown as AlteracaoComDetalhes[]
}

export type AlteracoesPaginadas = {
  data: AlteracaoComDetalhes[]
  totalCount: number
  page: number
  pageSize: number
  totalPages: number
}

const PAGE_SIZE_PADRAO = 20

export async function listarAlteracoesPaginadas(
  page: number = 1,
  pageSize: number = PAGE_SIZE_PADRAO
): Promise<AlteracoesPaginadas> {
  await requireAdmin()
  const supabase = await createClient()

  const paginaAtual = Math.max(1, Math.floor(page))
  const tamanho = Math.max(1, Math.min(100, Math.floor(pageSize)))
  const inicio = (paginaAtual - 1) * tamanho
  const fim = inicio + tamanho - 1

  const { data, error, count } = await supabase
    .from('alteracoes')
    .select('*, entradas(numero, tema, data_post, calendario_id), usuarios(nome, email, clientes(nome))', { count: 'exact' })
    .order('criado_em', { ascending: false })
    .range(inicio, fim)

  if (error) {
    throw new Error('Erro ao listar alterações: ' + error.message)
  }

  const totalCount = count ?? 0
  const totalPages = totalCount === 0 ? 0 : Math.ceil(totalCount / tamanho)

  return {
    data: (data || []) as unknown as AlteracaoComDetalhes[],
    totalCount,
    page: paginaAtual,
    pageSize: tamanho,
    totalPages,
  }
}

export type EventoComDetalhes = {
  id: string
  tipo: string
  descricao: string
  metadata: Record<string, unknown>
  criado_em: string
  usuario_id: string | null
  usuarios: { nome: string; email: string; clientes: { nome: string } | null } | null
}

export type EventosPaginados = {
  data: EventoComDetalhes[]
  totalCount: number
  page: number
  pageSize: number
  totalPages: number
}

export async function listarEventosPaginados(
  page: number = 1,
  pageSize: number = PAGE_SIZE_PADRAO
): Promise<EventosPaginados> {
  await requireAdmin()
  const supabase = await createClient()

  const paginaAtual = Math.max(1, Math.floor(page))
  const tamanho = Math.max(1, Math.min(100, Math.floor(pageSize)))
  const inicio = (paginaAtual - 1) * tamanho
  const fim = inicio + tamanho - 1

  const { data, error, count } = await supabase
    .from('eventos')
    .select('*, usuarios(nome, email, clientes(nome))', { count: 'exact' })
    .order('criado_em', { ascending: false })
    .range(inicio, fim)

  if (error) {
    throw new Error('Erro ao listar eventos: ' + error.message)
  }

  const totalCount = count ?? 0
  const totalPages = totalCount === 0 ? 0 : Math.ceil(totalCount / tamanho)

  return {
    data: (data || []) as unknown as EventoComDetalhes[],
    totalCount,
    page: paginaAtual,
    pageSize: tamanho,
    totalPages,
  }
}

export async function alternarUsuario(id: string, ativo: boolean) {
  await requireAdmin()
  const supabase = await createClient()

  const { error } = await supabase.from('usuarios').update({ ativo }).eq('id', id)

  if (error) {
    return { error: error.message }
  }

  revalidatePath('/admin')
  return { success: true }
}

export async function importarCalendario(
  clienteId: string,
  workbookBuffer: ArrayBuffer
): Promise<{ success: boolean; mensagem?: string; erros?: string[]; importados?: number }> {
  await requireAdmin()
  const supabase = await createClient()

  const workbook = XLSX.read(new Uint8Array(workbookBuffer), { type: 'array' })
  const sheet = workbook.Sheets['Calendário'] || workbook.Sheets[workbook.SheetNames[0]]

  if (!sheet) {
    return { success: false, erros: ['Planilha não encontrada.'] }
  }

  const rows = XLSX.utils.sheet_to_json<unknown[]>(sheet, { header: 1, defval: '' })

  // Encontra cabeçalho
  let headerIndex = -1
  for (let i = 0; i < rows.length; i++) {
    const row = rows[i]
    if (Array.isArray(row) && row.includes('Nº')) {
      headerIndex = i
      break
    }
  }

  if (headerIndex === -1) {
    return { success: false, erros: ['Cabeçalho não encontrado. A planilha precisa ter a coluna Nº.'] }
  }

  const headers = rows[headerIndex].map((h) => String(h).trim())
  const missing = COLUNAS_OBRIGATORIAS.filter((c) => !headers.includes(c))
  if (missing.length > 0) {
    return {
      success: false,
      erros: [
        `Colunas obrigatórias faltando: ${missing.join(', ')}. ` +
          `Cabeçalho encontrado: [${headers.join(', ')}]. ` +
          `Esperado: ${COLUNAS_OBRIGATORIAS.join(', ')}.`,
      ],
    }
  }

  // Busca o calendário do cliente. Se não existir, cria um automaticamente
  // para evitar que o admin precise criar manualmente antes de importar.
  const { data: calendarioEncontrado, error: calError } = await supabase
    .from('calendarios')
    .select('id')
    .eq('cliente_id', clienteId)
    .maybeSingle()

  if (calError) {
    return {
      success: false,
      erros: [`Erro ao buscar calendário do cliente: ${calError.message}`],
    }
  }

  // `calendario` é reatribuído abaixo, quando o calendário ainda não existe.
  let calendario = calendarioEncontrado

  if (!calendario) {
    // Verifica se o cliente existe antes de criar o calendário
    const { data: cliente, error: cliErr } = await supabase
      .from('clientes')
      .select('id, nome')
      .eq('id', clienteId)
      .maybeSingle()

    if (cliErr) {
      return {
        success: false,
        erros: [`Erro ao buscar cliente: ${cliErr.message}`],
      }
    }
    if (!cliente) {
      return {
        success: false,
        erros: [
          `Cliente não encontrado (id: ${clienteId}). Verifique se o cliente foi criado em Clientes e usuários.`,
        ],
      }
    }

    // Cria o calendário automaticamente
    const agora = new Date().toLocaleDateString('pt-BR')
    const { data: novoCal, error: createErr } = await supabase
      .from('calendarios')
      .insert({ cliente_id: clienteId, titulo: `Calendário ${cliente.nome}` })
      .select('id')
      .single()

    if (createErr || !novoCal) {
      return {
        success: false,
        erros: [
          `Calendário do cliente não existia e falhou ao criar: ${createErr?.message ?? 'erro desconhecido'}. Crie manualmente em Clientes e usuários.`,
        ],
      }
    }
    calendario = novoCal
  }

  const dataRows = rows.slice(headerIndex + 1)
  const entradas = []
  const erros: string[] = []

  for (let i = 0; i < dataRows.length; i++) {
    const row = dataRows[i]
    if (!Array.isArray(row) || row.every((c) => c === '' || c == null)) continue

    const get = (name: string): unknown => {
      const idx = headers.indexOf(name)
      return idx >= 0 ? row[idx] : undefined
    }

    const numero = Number(get('Nº'))
    const dataRaw = get('Data')
    const dataPost = formatDate(dataRaw)
    const horarioSugeridoRaw = get('Horário Sugerido') as string | number | Date | undefined
    const horarioSugerido = formatTime(horarioSugeridoRaw)

    if (!numero || isNaN(numero)) {
      erros.push(`Linha ${headerIndex + i + 2}: Nº inválido (recebido: ${previewValor(get('Nº'))}).`)
      continue
    }
    if (!dataPost) {
      erros.push(
        `Linha ${headerIndex + i + 2}: Data inválida (recebido: ${previewValor(dataRaw)}). ` +
          `Formatos aceitos: DD/MM/AAAA, DD-MM-AAAA, AAAA-MM-DD, ou número serial do Excel.`
      )
      console.warn(
        `[importarCalendario] Data inválida na linha ${headerIndex + i + 2}:`,
        { valor: dataRaw, tipo: typeof dataRaw }
      )
      continue
    }
    if (horarioSugeridoRaw !== undefined && horarioSugeridoRaw !== '' && !horarioSugerido) {
      erros.push(
        `Linha ${headerIndex + i + 2}: Horário Sugerido inválido (recebido: ${previewValor(horarioSugeridoRaw)}). ` +
          `Formato aceito: HH:MM.`
      )
      continue
    }

    entradas.push({
      calendario_id: calendario.id,
      numero,
      data_post: dataPost,
      hora_prevista: '12:00:00',
      plataforma: String(get('Plataforma') || '').trim() || null,
      pilar: String(get('Pilar') || '').trim() || null,
      tema: String(get('Tema') || '').trim() || null,
      objetivo: String(get('Objetivo') || '').trim() || null,
      formato: String(get('Formato') || '').trim() || null,
      gancho: String(get('Gancho') || '').trim() || null,
      legenda: String(get('Legenda Completa') || '').trim() || null,
      briefing: String(get('Briefing') || '').trim() || null,
      cta: String(get('CTA') || '').trim() || null,
      compliance: String(get('Compliance') || '').trim() || null,
      hashtags: String(get('Hashtags') || '').trim() || null,
      horario_sugerido: horarioSugerido,
      status: 'planejado' as const,
    })
  }

  if (erros.length > 0) {
    return { success: false, erros }
  }

  if (entradas.length === 0) {
    return { success: false, erros: ['Nenhuma entrada válida encontrada.'] }
  }

  const { error: insertError } = await supabase.from('entradas').insert(entradas)

  if (insertError) {
    return { success: false, erros: ['Erro ao importar: ' + insertError.message] }
  }

  revalidatePath('/admin')
  revalidatePath('/cliente')

  return { success: true, importados: entradas.length }
}

export async function editarUsuarioECliente(
  userId: string,
  clienteId: string | null,
  dados: {
    nomeUsuario: string
    email: string
    nomeCliente?: string
    senha?: string
  }
) {
  await requireAdmin()
  const supabase = await createClient()
  const supabaseAdmin = await createAdminClient()

  // 1. Atualiza auth user (email, password se fornecida)
  const updateData: AdminUserAttributes = {
    email: dados.email.trim().toLowerCase(),
    user_metadata: {
      nome: dados.nomeUsuario.trim(),
    }
  }

  if (dados.senha && dados.senha.trim().length > 0) {
    updateData.password = dados.senha.trim()
  }

  const { error: authError } = await supabaseAdmin.auth.admin.updateUserById(userId, updateData)
  if (authError) {
    return { error: 'Erro ao atualizar dados de autenticação: ' + authError.message }
  }

  // 2. Atualiza public.usuarios
  const { error: userError } = await supabase
    .from('usuarios')
    .update({
      nome: dados.nomeUsuario.trim(),
      email: dados.email.trim().toLowerCase()
    })
    .eq('id', userId)

  if (userError) {
    return { error: 'Erro ao atualizar perfil do usuário: ' + userError.message }
  }

  // 3. Se for cliente, atualiza public.clientes e public.calendarios
  if (clienteId && dados.nomeCliente) {
    const nomeClienteTrim = dados.nomeCliente.trim()
    const { error: clienteError } = await supabase
      .from('clientes')
      .update({ nome: nomeClienteTrim })
      .eq('id', clienteId)

    if (clienteError) {
      return { error: 'Erro ao atualizar nome do cliente: ' + clienteError.message }
    }

    // Atualiza título do calendário
    await supabase
      .from('calendarios')
      .update({ titulo: `Calendário ${nomeClienteTrim}` })
      .eq('cliente_id', clienteId)
  }

  revalidatePath('/admin')
  revalidatePath('/admin/usuarios')
  return { success: true }
}

export async function excluirUsuarioECliente(userId: string, clienteId: string | null) {
  await requireAdmin()
  const supabase = await createClient()
  const supabaseAdmin = await createAdminClient()

  // 1. Exclui o usuário do auth.users (cascateia para public.usuarios)
  const { error: authError } = await supabaseAdmin.auth.admin.deleteUser(userId)
  if (authError) {
    return { error: 'Erro ao excluir usuário: ' + authError.message }
  }

  // 2. Se for cliente, exclui o cliente do public.clientes (cascateia para calendarios e entradas)
  if (clienteId) {
    const { error: clienteError } = await supabase.from('clientes').delete().eq('id', clienteId)
    if (clienteError) {
      return { error: 'Erro ao excluir cliente: ' + clienteError.message }
    }
  }

  revalidatePath('/admin')
  revalidatePath('/admin/usuarios')
  return { success: true }
}

export async function importarBancoCompleto(jsonString: string): Promise<ImportResult> {
  const { profile } = await requireAdmin()
  const supabaseAdmin = await createAdminClient()

  let parsed: ExportCompleto
  try {
    parsed = JSON.parse(jsonString)
  } catch (err) {
    return emptyResult(['JSON inválido: ' + (err instanceof Error ? err.message : String(err))])
  }

  if (!parsed || typeof parsed !== 'object' || !('tipo' in parsed)) {
    return emptyResult(['Arquivo não tem o formato esperado (faltando campo "tipo").'])
  }

  const result = await importarBanco(supabaseAdmin, parsed, { sobrescrever: true })

  await registrarEvento({
    tipo: 'importar_backup',
    descricao: `Importação de backup (${result.inserted.clientes} clientes, ${result.inserted.entradas} entradas)`,
    usuarioId: profile.id,
    metadata: {
      ...result.inserted,
      skipped: result.skipped,
      errors: result.errors,
      origem: parsed.geradoEm,
    },
  })

  revalidatePath('/admin')
  revalidatePath('/admin/backup')
  return result
}

export async function importarBancoCompletoZip(formData: FormData): Promise<ImportResult> {
  const { profile } = await requireAdmin()
  const supabaseAdmin = await createAdminClient()

  const jsonField = formData.get('json')
  if (typeof jsonField !== 'string') {
    return emptyResult(['Campo "json" não encontrado no FormData.'])
  }

  let parsed: ExportCompleto
  try {
    parsed = JSON.parse(jsonField)
  } catch (err) {
    return emptyResult(['JSON inválido: ' + (err instanceof Error ? err.message : String(err))])
  }

  if (!parsed || parsed.tipo !== 'calendZip-export-completo') {
    return emptyResult(['Arquivo não é um export completo do calendZip.'])
  }

  const files = formData.getAll('images').filter((f): f is File => f instanceof File)
  const todosZip: ImagemZip[] = await Promise.all(
    files.map(async (f) => ({
      zipPath: typeof f.name === 'string' ? f.name : '',
      data: Buffer.from(await f.arrayBuffer()),
      mimeType: f.type || 'application/octet-stream',
    }))
  )
  const imagensZip = todosZip.filter((f) => f.zipPath.startsWith('images/'))
  const documentosZip = todosZip.filter((f) => f.zipPath.startsWith('documents/'))

  const { entradas, reUpadas, mantidas } = await reUploadImagens(
    supabaseAdmin,
    parsed.entradas,
    imagensZip
  )
  const { entradas: entradasComDocs, reUpados: docsReUpados, mantidos: docsMantidos } =
    await reUploadDocumentos(supabaseAdmin, entradas, documentosZip)
  const dataAtualizado: ExportCompleto = { ...parsed, entradas: entradasComDocs }

  const result = await importarBanco(supabaseAdmin, dataAtualizado, { sobrescrever: true })
  result.imagensReUpadas = reUpadas
  result.imagensMantidas = mantidas
  result.documentosReUpados = docsReUpados
  result.documentosMantidos = docsMantidos

  await registrarEvento({
    tipo: 'importar_backup',
    descricao: `Importação de backup (${result.inserted.entradas} entradas, ${reUpadas} imagens re-upadas, ${docsReUpados} documentos re-upados)`,
    usuarioId: profile.id,
    metadata: {
      ...result.inserted,
      skipped: result.skipped,
      errors: result.errors,
      imagens_re_upadas: reUpadas,
      imagens_mantidas: mantidas,
      documentos_re_upados: docsReUpados,
      documentos_mantidos: docsMantidos,
      origem: parsed.geradoEm,
    },
  })

  revalidatePath('/admin')
  revalidatePath('/admin/backup')
  return result
}

function emptyResult(errors: string[]): ImportResult {
  return {
    ok: false,
    inserted: { clientes: 0, usuarios: 0, calendarios: 0, entradas: 0, alteracoes: 0, eventos: 0 },
    skipped: { clientes: 0, usuarios: 0, calendarios: 0, entradas: 0, alteracoes: 0, eventos: 0 },
    errors,
    imagensReUpadas: 0,
    imagensMantidas: 0,
    documentosReUpados: 0,
    documentosMantidos: 0,
  }
}

