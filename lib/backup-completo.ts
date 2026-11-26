import type { SupabaseClient } from '@supabase/supabase-js'
import { processarImagensEmLote } from './image-processor'
import { nomeArquivoBackup, formatarDataPtBr } from './utils-backup'
import { sanitizarNomeArquivo } from './utils-storage'
import { ehColunaAusente } from './supabase/erros'
import type { DocumentoPost } from './supabase/database.types'

const BUCKET = 'postagens'

const MIME_DOCUMENTO: Record<DocumentoPost['tipo'], string> = {
  png: 'image/png',
  svg: 'image/svg+xml',
  mp4: 'video/mp4',
  html: 'text/html',
}

export type ExportCompleto = {
  version: '2.0'
  tipo: 'calendZip-export-completo'
  geradoEm: string
  geradoPor: string
  stats: {
    clientes: number
    usuarios: number
    calendarios: number
    entradas: number
    alteracoes: number
    eventos: number
    imagens_referenciadas: number
    imagens_incorporadas: number
    documentos_referenciados: number
    documentos_incorporados: number
  }
  clientes: Array<{ id: string; nome: string; created_at: string }>
  usuarios: Array<{
    id: string
    nome: string
    email: string
    papel: 'admin' | 'cliente'
    cliente_id: string | null
    ativo: boolean
    created_at: string
  }>
  calendarios: Array<{
    id: string
    cliente_id: string
    titulo: string
    created_at: string
  }>
  entradas: Array<{
    id: string
    calendario_id: string
    numero: number
    data_post: string
    hora_prevista: string
    plataforma: string | null
    pilar: string | null
    tema: string | null
    objetivo: string | null
    formato: string | null
    gancho: string | null
    legenda: string | null
    briefing: string | null
    cta: string | null
    compliance: string | null
    hashtags: string | null
    horario_sugerido: string | null
    status: 'planejado' | 'alterado' | 'aprovado' | 'publicado'
    imagens: string[]
    documentos: DocumentoPost[]
    nota: number | null
    modificacoes: string | null
    created_at: string
    updated_at: string
  }>
  alteracoes: Array<{
    id: string
    entrada_id: string
    usuario_id: string | null
    diff: Record<string, { de: unknown; para: unknown }>
    criado_em: string
  }>
  eventos: Array<{
    id: string
    tipo: string
    descricao: string
    usuario_id: string | null
    metadata: Record<string, unknown>
    criado_em: string
  }>
  notas: string[]
}

export type ImportResult = {
  ok: boolean
  inserted: {
    clientes: number
    usuarios: number
    calendarios: number
    entradas: number
    alteracoes: number
    eventos: number
  }
  skipped: {
    clientes: number
    usuarios: number
    calendarios: number
    entradas: number
    alteracoes: number
    eventos: number
  }
  errors: string[]
  imagensReUpadas: number
  imagensMantidas: number
  documentosReUpados: number
  documentosMantidos: number
}

type AdminClient = SupabaseClient

export async function gerarExportCompleto(
  admin: AdminClient,
  geradoEm: string,
  geradoPor: string
): Promise<{
  json: ExportCompleto
  imagens: Array<{ nome: string; data: Buffer }>
  documentos: Array<{ nome: string; data: Buffer }>
}> {
  const [clientes, usuarios, calendarios, entradas, alteracoes, eventos] = await Promise.all([
    admin.from('clientes').select('id, nome, created_at'),
    admin.from('usuarios').select('id, nome, email, papel, cliente_id, ativo, created_at'),
    admin.from('calendarios').select('id, cliente_id, titulo, created_at'),
    admin.from('entradas').select('*'),
    admin.from('alteracoes').select('id, entrada_id, usuario_id, diff, criado_em'),
    admin.from('eventos').select('id, tipo, descricao, usuario_id, metadata, criado_em'),
  ])

  const cliList = (clientes.data || []) as ExportCompleto['clientes']
  const usrList = (usuarios.data || []) as ExportCompleto['usuarios']
  const calList = (calendarios.data || []) as ExportCompleto['calendarios']
  const entList = (entradas.data || []) as ExportCompleto['entradas']
  const altList = (alteracoes.data || []) as ExportCompleto['alteracoes']
  const evtList = (eventos.data || []) as ExportCompleto['eventos']

  const todasUrls = entList.flatMap((e) => e.imagens || [])
  const imagensProcessadas = await processarImagensEmLote(todasUrls, 5)

  const imagensInventario: Array<{ nome: string; data: Buffer }> = []
  let cursor = 0
  for (const e of entList) {
    const urls = e.imagens || []
    for (let i = 0; i < urls.length; i++) {
      const proc = imagensProcessadas[cursor++]
      if (proc) {
        const baseSemExt = proc.nomeArquivo.replace(/\.[^.]+$/, '')
        const ext = proc.nomeArquivo.match(/\.[^.]+$/)?.[0] || ''
        const nome = `images/${e.calendario_id}/${e.id}_${i + 1}_${baseSemExt}${ext}`
        imagensInventario.push({ nome, data: proc.original })
      }
    }
  }

  // Documentos: baixados direto da URL. Não passam pelo processador de
  // imagens (sharp) porque mp4 e html não são imagens.
  const todasDocsUrls = entList.flatMap((e) =>
    (e.documentos || []).map((d) => d.url)
  )
  const documentosBaixados = await baixarArquivosEmLote(todasDocsUrls, 5)

  const documentosInventario: Array<{ nome: string; data: Buffer }> = []
  let cursorDoc = 0
  for (const e of entList) {
    const docs = e.documentos || []
    for (let i = 0; i < docs.length; i++) {
      const doc = docs[i]
      const data = documentosBaixados[cursorDoc++]
      if (!data) continue
      const baseSemExt = doc.nome.replace(/\.[^.]+$/, '')
      const ext = doc.nome.match(/\.[^.]+$/)?.[0] || ''
      const nome = `documents/${e.calendario_id}/${e.id}_${i + 1}_${sanitizarNomeArquivo(baseSemExt)}${ext}`
      documentosInventario.push({ nome, data })
    }
  }

  const json: ExportCompleto = {
    version: '2.0',
    tipo: 'calendZip-export-completo',
    geradoEm,
    geradoPor,
    stats: {
      clientes: cliList.length,
      usuarios: usrList.length,
      calendarios: calList.length,
      entradas: entList.length,
      alteracoes: altList.length,
      eventos: evtList.length,
      imagens_referenciadas: todasUrls.length,
      imagens_incorporadas: imagensInventario.length,
      documentos_referenciados: todasDocsUrls.length,
      documentos_incorporados: documentosInventario.length,
    },
    clientes: cliList,
    usuarios: usrList,
    calendarios: calList,
    entradas: entList,
    alteracoes: altList,
    eventos: evtList,
    notas: [
      'Este arquivo é um snapshot COMPLETO do banco de dados.',
      'Para restaurar: use a função importarBanco() ou escreva um script que faça UPSERT em cada tabela com os IDs originais.',
      'As imagens estão em images/<calendario_id>/<entrada_id>_<idx>_<nome-original.ext> no ZIP. As URLs no campo "imagens" das entradas apontam para o Supabase Storage.',
      'Os documentos (png, svg, mp4, html) estão em documents/<calendario_id>/<entrada_id>_<idx>_<nome-original.ext>. As URLs no campo "documentos" das entradas apontam para o Supabase Storage.',
      'Ordem de restauração: clientes → usuarios → calendarios → entradas → alteracoes → eventos (respeitando FKs).',
    ],
  }

  return { json, imagens: imagensInventario, documentos: documentosInventario }
}

export async function importarBanco(
  admin: AdminClient,
  data: ExportCompleto,
  opcoes: { sobrescrever: boolean } = { sobrescrever: true }
): Promise<ImportResult> {
  const result: ImportResult = {
    ok: true,
    inserted: { clientes: 0, usuarios: 0, calendarios: 0, entradas: 0, alteracoes: 0, eventos: 0 },
    skipped: { clientes: 0, usuarios: 0, calendarios: 0, entradas: 0, alteracoes: 0, eventos: 0 },
    errors: [],
    imagensReUpadas: 0,
    imagensMantidas: 0,
    documentosReUpados: 0,
    documentosMantidos: 0,
  }

  if (data.tipo !== 'calendZip-export-completo') {
    result.ok = false
    result.errors.push(`Tipo de arquivo inválido: ${data.tipo}. Esperado: calendZip-export-completo`)
    return result
  }

  const tabelas: Array<{
    key: keyof ImportResult['inserted']
    dados: Record<string, unknown>[]
    label: string
  }> = [
    { key: 'clientes', dados: (data.clientes || []) as unknown as Record<string, unknown>[], label: 'clientes' },
    { key: 'usuarios', dados: (data.usuarios || []) as unknown as Record<string, unknown>[], label: 'usuarios' },
    { key: 'calendarios', dados: (data.calendarios || []) as unknown as Record<string, unknown>[], label: 'calendarios' },
    { key: 'entradas', dados: (data.entradas || []) as unknown as Record<string, unknown>[], label: 'entradas' },
    { key: 'alteracoes', dados: (data.alteracoes || []) as unknown as Record<string, unknown>[], label: 'alteracoes' },
    { key: 'eventos', dados: (data.eventos || []) as unknown as Record<string, unknown>[], label: 'eventos' },
  ]

  for (const t of tabelas) {
    if (t.dados.length === 0) continue
    try {
      let res = opcoes.sobrescrever
        ? await admin.from(t.label).upsert(t.dados, { onConflict: 'id', ignoreDuplicates: false })
        : await admin.from(t.label).insert(t.dados)

      // Backup gerado depois da migration 0015 restaurado em um banco que ainda
      // não tem essas colunas: tenta de novo sem os campos de revisão para não
      // perder o resto do restore.
      if (res.error && t.label === 'entradas' && ehColunaAusente(res.error)) {
        const semRevisao = t.dados.map(
          ({ documentos, nota, modificacoes, ...resto }) => resto
        )
        res = opcoes.sobrescrever
          ? await admin
              .from(t.label)
              .upsert(semRevisao, { onConflict: 'id', ignoreDuplicates: false })
          : await admin.from(t.label).insert(semRevisao)
      }

      if (res.error) {
        result.errors.push(`${t.label}: ${res.error.message}`)
        result.skipped[t.key] = t.dados.length
      } else {
        result.inserted[t.key] = t.dados.length
      }
    } catch (err) {
      result.errors.push(`${t.label}: ${err instanceof Error ? err.message : String(err)}`)
      result.skipped[t.key] = t.dados.length
    }
  }

  result.ok = result.errors.length === 0
  return result
}

export function nomeArquivoExportCompleto(geradoEm: string): string {
  const data = formatarDataPtBr(geradoEm.split('T')[0]).replace(/\//g, '-')
  return nomeArquivoBackup('banco-completo', data, data)
}

export type ImagemZip = { zipPath: string; data: Buffer; mimeType: string }

/** Baixa um arquivo pela URL pública do bucket. Retorna null em caso de falha. */
async function baixarArquivo(url: string): Promise<Buffer | null> {
  try {
    const res = await fetch(url)
    if (!res.ok) return null
    return Buffer.from(await res.arrayBuffer())
  } catch {
    return null
  }
}

/** Versão em lote do download, com concorrência limitada. */
async function baixarArquivosEmLote(
  urls: string[],
  concurrency = 5
): Promise<Array<Buffer | null>> {
  const results: Array<Buffer | null> = new Array(urls.length).fill(null)
  let cursor = 0

  async function worker() {
    while (cursor < urls.length) {
      const i = cursor++
      results[i] = await baixarArquivo(urls[i])
    }
  }

  const workers = Array.from({ length: Math.min(concurrency, urls.length) }, () => worker())
  await Promise.all(workers)
  return results
}

/**
 * Re-upa imagens para o Supabase Storage e atualiza as URLs em `entradas`.
 * O ZIP path segue o padrão do export: `images/<calendario_id>/<entrada_id>_<idx>_<basename><ext>`.
 *
 * @returns { entradasAtualizadas, reUpadas, mantidas } — entradas com URLs novas e contadores
 */
export async function reUploadImagens(
  admin: SupabaseClient,
  entradas: ExportCompleto['entradas'],
  imagensZip: ImagemZip[]
): Promise<{
  entradas: ExportCompleto['entradas']
  reUpadas: number
  mantidas: number
}> {
  const mapa = new Map<string, ImagemZip>()
  for (const img of imagensZip) {
    mapa.set(img.zipPath, img)
  }

  const reUpadasSet = new Set<string>()
  const entradasAtualizadas: ExportCompleto['entradas'] = []

  for (const entrada of entradas) {
    const urlsAntigas = entrada.imagens || []
    if (urlsAntigas.length === 0) {
      entradasAtualizadas.push(entrada)
      continue
    }

    const urlsNovas: string[] = []
    for (let i = 0; i < urlsAntigas.length; i++) {
      const expectedPath = `images/${entrada.calendario_id}/${entrada.id}_${i + 1}_`
      const fileEntry = [...mapa.entries()].find(([p]) => p.startsWith(expectedPath))

      if (!fileEntry) {
        urlsNovas.push(urlsAntigas[i])
        continue
      }

      const [, img] = fileEntry
      const ext = img.zipPath.match(/\.[^.]+$/)?.[0]?.slice(1) || 'bin'
      const novoPath = `${entrada.calendario_id}/${entrada.id}_${Date.now()}_${i + 1}.${ext}`

      try {
        const { error } = await admin.storage
          .from(BUCKET)
          .upload(novoPath, img.data, {
            contentType: img.mimeType,
            cacheControl: '3600',
            upsert: true,
          })
        if (error) {
          urlsNovas.push(urlsAntigas[i])
          continue
        }
        const { data: pub } = admin.storage.from(BUCKET).getPublicUrl(novoPath)
        urlsNovas.push(pub.publicUrl)
        reUpadasSet.add(img.zipPath)
      } catch {
        urlsNovas.push(urlsAntigas[i])
      }
    }

    entradasAtualizadas.push({ ...entrada, imagens: urlsNovas })
  }

  const totalUrls = entradas.reduce((s, e) => s + (e.imagens?.length || 0), 0)
  return {
    entradas: entradasAtualizadas,
    reUpadas: reUpadasSet.size,
    mantidas: totalUrls - reUpadasSet.size,
  }
}

/**
 * Re-upa os documentos (png, svg, mp4, html) para o Supabase Storage e
 * atualiza as URLs em `entradas.documentos`.
 * O ZIP path segue o padrão do export: `documents/<calendario_id>/<entrada_id>_<idx>_<basename><ext>`.
 */
export async function reUploadDocumentos(
  admin: SupabaseClient,
  entradas: ExportCompleto['entradas'],
  documentosZip: ImagemZip[]
): Promise<{
  entradas: ExportCompleto['entradas']
  reUpados: number
  mantidos: number
}> {
  const mapa = new Map<string, ImagemZip>()
  for (const doc of documentosZip) {
    mapa.set(doc.zipPath, doc)
  }

  const reUpadosSet = new Set<string>()
  const entradasAtualizadas: ExportCompleto['entradas'] = []

  for (const entrada of entradas) {
    const docsAntigos = entrada.documentos || []
    if (docsAntigos.length === 0) {
      entradasAtualizadas.push(entrada)
      continue
    }

    const docsNovos: DocumentoPost[] = []
    for (let i = 0; i < docsAntigos.length; i++) {
      const doc = docsAntigos[i]
      const expectedPath = `documents/${entrada.calendario_id}/${entrada.id}_${i + 1}_`
      const fileEntry = [...mapa.entries()].find(([p]) => p.startsWith(expectedPath))

      if (!fileEntry) {
        docsNovos.push(doc)
        continue
      }

      const [, arquivo] = fileEntry
      const novoPath = `${entrada.calendario_id}/doc_${entrada.id}_${Date.now()}_${i + 1}.${doc.tipo}`

      try {
        const { error } = await admin.storage
          .from(BUCKET)
          .upload(novoPath, arquivo.data, {
            contentType: MIME_DOCUMENTO[doc.tipo] ?? 'application/octet-stream',
            cacheControl: '3600',
            upsert: true,
          })
        if (error) {
          docsNovos.push(doc)
          continue
        }
        const { data: pub } = admin.storage.from(BUCKET).getPublicUrl(novoPath)
        docsNovos.push({ ...doc, url: pub.publicUrl })
        reUpadosSet.add(arquivo.zipPath)
      } catch {
        docsNovos.push(doc)
      }
    }

    entradasAtualizadas.push({ ...entrada, documentos: docsNovos })
  }

  const totalDocs = entradas.reduce((s, e) => s + (e.documentos?.length || 0), 0)
  return {
    entradas: entradasAtualizadas,
    reUpados: reUpadosSet.size,
    mantidos: totalDocs - reUpadosSet.size,
  }
}
