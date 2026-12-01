/**
 * Exporta uma entrada (postagem) para JSON e dispara o download no browser.
 *
 * O JSON contém TODOS os 22 campos da tabela `entradas`, com `exportadoEm`
 * e `schema` para rastreabilidade.
 *
 * Mudanças por versão:
 * - 1.0 — versão original (incluia `legenda_final` e `slides_json`).
 * - 1.1 — colunas `legenda_final` e `slides_json` removidas (migration 0014);
 *         `briefing` adicionado (migration 0013); `horario_sugerido` já presente.
 *         Total de campos no `payload.entrada`: 22.
 * - 1.2 — `documentos`, `nota` e `modificacoes` adicionados (migration 0015).
 *         Total de campos no `payload.entrada`: 25.
 * - 1.3 — app v1.1.0: min navegador para preview de documentos HTML.
 *         Nenhum campo novo; bump para marcar o formato vigente.
 *         Total de campos no `payload.entrada`: 25.
 *
 * Uso: client-side only (precisa de `document` para o download).
 *
 * Aceita tanto uma `Entrada` completa (Database['public']['Tables']['entradas']['Row'])
 * quanto o subset usado pelo kanban (`KanbanCardEntrada`) — campos faltantes
 * viram `null` no JSON.
 */
export type EntradaExportavel = {
  id: string
  numero: number
  tema: string | null
  data_post: string
  hora_prevista: string
  plataforma: string | null
  status: string
  imagens: string[] | null
  [key: string]: unknown
}

const SCHEMA_VERSION = '1.3'

function slugDoTema(tema: unknown): string {
  if (typeof tema !== 'string' || tema.trim().length === 0) return 'sem-tema'
  return tema
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '') // remove diacríticos
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40) || 'sem-tema'
}

function campoOuNull(entrada: EntradaExportavel, key: string): unknown {
  const valor = entrada[key]
  return valor === undefined ? null : valor
}

export function nomeArquivoEntradaJson(entrada: EntradaExportavel): string {
  const slug = slugDoTema(entrada.tema)
  return `post-${String(entrada.numero).padStart(2, '0')}-${slug}.json`
}

export function serializarEntradaParaJson(entrada: EntradaExportavel): string {
  const payload = {
    schema: SCHEMA_VERSION,
    tipo: 'calendZip-entrada',
    exportadoEm: new Date().toISOString(),
    entrada: {
      id: entrada.id,
      calendario_id: campoOuNull(entrada, 'calendario_id'),
      numero: entrada.numero,
      data_post: entrada.data_post,
      hora_prevista: entrada.hora_prevista,
      horario_sugerido: campoOuNull(entrada, 'horario_sugerido'),
      plataforma: entrada.plataforma,
      pilar: campoOuNull(entrada, 'pilar'),
      tema: entrada.tema,
      objetivo: campoOuNull(entrada, 'objetivo'),
      formato: campoOuNull(entrada, 'formato'),
      gancho: campoOuNull(entrada, 'gancho'),
      legenda: campoOuNull(entrada, 'legenda'),
      briefing: campoOuNull(entrada, 'briefing'),
      cta: campoOuNull(entrada, 'cta'),
      compliance: campoOuNull(entrada, 'compliance'),
      hashtags: campoOuNull(entrada, 'hashtags'),
      video_path: campoOuNull(entrada, 'video_path'),
      status: entrada.status,
      imagens: entrada.imagens ?? [],
      documentos: campoOuNull(entrada, 'documentos') ?? [],
      nota: campoOuNull(entrada, 'nota'),
      modificacoes: campoOuNull(entrada, 'modificacoes'),
      created_at: campoOuNull(entrada, 'created_at'),
      updated_at: campoOuNull(entrada, 'updated_at'),
    },
  }
  return JSON.stringify(payload, null, 2)
}

/**
 * Dispara o download do JSON no browser. Client-side only.
 */
export function baixarEntradaComoJson(entrada: EntradaExportavel): void {
  const json = serializarEntradaParaJson(entrada)
  const blob = new Blob([json], { type: 'application/json;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = nomeArquivoEntradaJson(entrada)
  document.body.appendChild(a)
  a.click()
  document.body.removeChild(a)
  URL.revokeObjectURL(url)
}
