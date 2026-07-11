import { NextRequest } from 'next/server'
import { renderToBuffer } from '@react-pdf/renderer'
import { PDFDocument } from 'pdf-lib'
import JSZip from 'jszip'
import { requireAdmin } from '@/lib/auth'
import { createClient } from '@/lib/supabase/server'
import { BackupDocument } from '@/components/pdf/backup-document'
import {
  nomeArquivoBackup,
  nomeArquivoJsonBackup,
  gerarJsonBackup,
  formatarDataPtBr,
} from '@/lib/utils-backup'
import { processarImagensEmLote, type ImagemProcessada } from '@/lib/image-processor'
import { registrarEvento } from '@/lib/events'

export const dynamic = 'force-dynamic'
export const maxDuration = 180

type EntradaCompleta = {
  id: string
  numero: number
  data_post: string
  hora_prevista: string
  horario_sugerido: string | null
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
  status: string
  imagens: string[] | null
  created_at: string
  updated_at: string
}

type AlteracaoCompleta = {
  id: string
  entrada_id: string
  usuario_id: string | null
  diff: Record<string, { de: unknown; para: unknown }>
  criado_em: string
  usuarios: { nome: string; email: string } | null
}

function isValidDate(s: unknown): s is string {
  if (typeof s !== 'string') return false
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false
  const d = new Date(`${s}T00:00:00`)
  return !Number.isNaN(d.getTime())
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

export async function POST(req: NextRequest) {
  const { profile } = await requireAdmin()
  const supabase = await createClient()

  let body: { clienteId?: string; inicio?: string; fim?: string }
  try {
    body = await req.json()
  } catch {
    return Response.json({ error: 'Body JSON inválido' }, { status: 400 })
  }

  const { clienteId, inicio, fim } = body
  if (!clienteId || typeof clienteId !== 'string') {
    return Response.json({ error: 'clienteId é obrigatório' }, { status: 400 })
  }
  if (!isValidDate(inicio) || !isValidDate(fim)) {
    return Response.json({ error: 'Datas inválidas. Use YYYY-MM-DD.' }, { status: 400 })
  }
  if (fim < inicio) {
    return Response.json({ error: 'Data fim deve ser maior ou igual a data início.' }, { status: 400 })
  }

  const { data: cliente, error: clienteErr } = await supabase
    .from('clientes')
    .select('id, nome, calendarios(id, titulo, cliente_id)')
    .eq('id', clienteId)
    .single()

  if (clienteErr || !cliente) {
    return Response.json({ error: 'Cliente não encontrado' }, { status: 404 })
  }

  const calendarios =
    (cliente.calendarios as unknown as { id: string; titulo: string; cliente_id: string }[] | null) ?? []
  const calendario = calendarios[0]
  if (!calendario) {
    return Response.json({ error: 'Cliente não tem calendário cadastrado' }, { status: 400 })
  }

  const { data: entradas, error: entradasErr } = await supabase
    .from('entradas')
    .select('id, numero, data_post, hora_prevista, horario_sugerido, plataforma, pilar, tema, objetivo, formato, gancho, legenda, briefing, cta, compliance, hashtags, status, imagens, created_at, updated_at')
    .eq('calendario_id', calendario.id)
    .gte('data_post', inicio)
    .lte('data_post', fim)
    .order('numero', { ascending: true })

  if (entradasErr) {
    return Response.json({ error: 'Erro ao buscar entradas: ' + entradasErr.message }, { status: 500 })
  }

  const entradasList = (entradas || []) as unknown as EntradaCompleta[]
  const entradaIds = entradasList.map((e) => e.id)

  let alteracoesList: AlteracaoCompleta[] = []
  if (entradaIds.length > 0) {
    const { data: alteracoes, error: altErr } = await supabase
      .from('alteracoes')
      .select('id, entrada_id, usuario_id, diff, criado_em, usuarios(nome, email)')
      .in('entrada_id', entradaIds)
      .order('criado_em', { ascending: true })

    if (altErr) {
      return Response.json({ error: 'Erro ao buscar alterações: ' + altErr.message }, { status: 500 })
    }
    alteracoesList = (alteracoes || []) as unknown as AlteracaoCompleta[]
  }

  const todasUrls = entradasList.flatMap((e) => e.imagens || [])
  const imagensProcessadas = await processarImagensEmLote(todasUrls, 5)

  let cursor = 0
  const anexos: Array<{ data: Buffer; nome: string; mime: string; descricao: string }> = []
  const entradasComImagens = entradasList.map((e) => {
    const urls = e.imagens || []
    const imgs: ImagemProcessada[] = []
    for (let i = 0; i < urls.length; i++) {
      const proc = imagensProcessadas[cursor++]
      if (proc) {
        imgs.push(proc)
        const baseSemExt = proc.nomeArquivo.replace(/\.[^.]+$/, '')
        const ext = proc.nomeArquivo.match(/\.[^.]+$/)?.[0] || ''
        const nomeAnexo = `post-${String(e.numero).padStart(3, '0')}_${i + 1}_${baseSemExt}${ext}`
        anexos.push({
          data: proc.original,
          nome: nomeAnexo,
          mime: proc.mimeType,
          descricao: `Post #${e.numero} · ${proc.width}x${proc.height}px · ${formatBytes(proc.bytesOriginais)}`,
        })
      }
    }
    return { ...e, imagensProcessadas: imgs }
  })

  let buffer: Buffer
  try {
    buffer = await renderToBuffer(
      BackupDocument({
        clienteNome: cliente.nome,
        calendarioTitulo: calendario.titulo,
        periodoInicio: inicio,
        periodoFim: fim,
        geradoEm: new Date().toISOString(),
        geradoPor: profile.email || profile.nome,
        totalAnexos: anexos.length,
        entradas: entradasComImagens,
        alteracoes: alteracoesList,
      })
    )
  } catch (err) {
    return Response.json(
      { error: 'Erro ao gerar PDF: ' + (err instanceof Error ? err.message : String(err)) },
      { status: 500 }
    )
  }

  if (anexos.length > 0) {
    try {
      const pdfDoc = await PDFDocument.load(buffer)
      for (const a of anexos) {
        await pdfDoc.attach(a.data, a.nome, {
          mimeType: a.mime,
          description: a.descricao,
        })
      }
      const finalBuffer = Buffer.from(await pdfDoc.save())
      buffer = finalBuffer
    } catch (err) {
      return Response.json(
        {
          error:
            'PDF gerado e dados removidos, mas falhou ao anexar imagens originais: ' +
            (err instanceof Error ? err.message : String(err)),
        },
        { status: 500 }
      )
    }
  }

  if (entradaIds.length > 0) {
    const { error: delAltErr } = await supabase
      .from('alteracoes')
      .delete()
      .in('entrada_id', entradaIds)

    if (delAltErr) {
      return Response.json(
        { error: 'PDF gerado, mas falhou ao remover alterações: ' + delAltErr.message },
        { status: 500 }
      )
    }

    const { error: delEntradasErr } = await supabase
      .from('entradas')
      .delete()
      .in('id', entradaIds)

    if (delEntradasErr) {
      return Response.json(
        { error: 'PDF gerado, mas falhou ao remover entradas: ' + delEntradasErr.message },
        { status: 500 }
      )
    }
  }

  const filename = nomeArquivoBackup(cliente.nome, inicio, fim)
  const filenameJson = nomeArquivoJsonBackup(cliente.nome, inicio, fim)
  const filenameEncoded = encodeURIComponent(filename)

  const jsonData = gerarJsonBackup({
    cliente: { id: cliente.id, nome: cliente.nome },
    calendario: {
      id: calendario.id,
      titulo: calendario.titulo,
      cliente_id: calendario.cliente_id,
    },
    periodo: { inicio, fim },
    geradoEm: new Date().toISOString(),
    geradoPor: profile.email || profile.nome,
    entradas: entradasList.map((e) => ({
      id: e.id,
      numero: e.numero,
      data_post: e.data_post,
      plataforma: e.plataforma,
      pilar: e.pilar,
      tema: e.tema,
      objetivo: e.objetivo,
      formato: e.formato,
      gancho: e.gancho,
      legenda: e.legenda,
      briefing: e.briefing,
      cta: e.cta,
      compliance: e.compliance,
      status: e.status,
      imagens: e.imagens,
      created_at: e.created_at,
      updated_at: e.updated_at,
    })),
    alteracoes: alteracoesList.map((a) => ({
      id: a.id,
      entrada_id: a.entrada_id,
      usuario_id: a.usuario_id,
      diff: a.diff,
      criado_em: a.criado_em,
    })),
  })

  try {
    const zip = new JSZip()
    zip.file(filenameJson, JSON.stringify(jsonData, null, 2), { binary: false })
    zip.file('README.txt', LEIA_ME)
    if (anexos.length > 0) {
      const imagesFolder = zip.folder('images')!
      for (const a of anexos) {
        imagesFolder.file(a.nome, a.data)
      }
    }
    zip.file('backup.pdf', buffer)
    const zipBuffer = await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' })

    const stats = JSON.stringify({
      entradasRemovidas: entradasList.length,
      alteracoesRemovidas: alteracoesList.length,
      tamanhoZip: zipBuffer.length,
    })

    // Audit log — após sucesso completo (delete + ZIP gerado)
    await registrarEvento({
      tipo: 'backup_gerado',
      descricao: `Backup de ${cliente.nome} (${formatarDataPtBr(inicio)} → ${formatarDataPtBr(fim)})`,
      usuarioId: profile.id,
      metadata: {
        cliente_id: cliente.id,
        cliente_nome: cliente.nome,
        calendario_id: calendario.id,
        calendario_titulo: calendario.titulo,
        periodo_inicio: inicio,
        periodo_fim: fim,
        delete_status: 'success',
        entradas_removidas: entradasList.length,
        alteracoes_removidas: alteracoesList.length,
        total_imagens_originais: imagensProcessadas.filter(Boolean).length,
        total_anexos_pdf: anexos.length,
        tamanho_zip: zipBuffer.length,
        download_disparado: true,
      },
    })

    return new Response(new Uint8Array(zipBuffer), {
      status: 200,
      headers: {
        'Content-Type': 'application/zip',
        'Content-Length': String(zipBuffer.length),
        'Content-Disposition': `attachment; filename="${filename}"; filename*=UTF-8''${filenameEncoded}`,
        'X-Backup-Stats': stats,
        'Cache-Control': 'no-store',
      },
    })
  } catch (err) {
    return Response.json(
      {
        error:
          'PDF gerado e dados removidos, mas falhou ao empacotar ZIP: ' +
          (err instanceof Error ? err.message : String(err)),
      },
      { status: 500 }
    )
  }
}

const LEIA_ME = `calendZip — Backup
=====================

Este ZIP contém o backup completo de um cliente no período selecionado.

Conteúdo
--------
- backup.pdf         : PDF pesquisável com todas as postagens, detalhes e imagens embutidas.
                       As imagens também estão como anexos internos do PDF (originais).
- backup-<cliente>-<periodo>.json : Dados estruturados completos (entradas, alterações, metadados).
                                     Use este arquivo para restaurar os dados via script.
- images/             : Pasta com as imagens originais (tamanho/qualidade preservados).
                       Nomenclatura: post-NNN_idx_nome-original.ext
- README.txt          : Este arquivo.

Restauração
-----------
Para restaurar os dados, escreva um script que leia o JSON e faça INSERT nas tabelas
'public.entradas' e 'public.alteracoes' usando os IDs originais.

Exemplo (pseudo-código):
  const data = JSON.parse(fs.readFileSync('backup-...json'))
  for (const e of data.entradas) {
    await supabase.from('entradas').insert(e)
  }
  for (const a of data.alteracoes) {
    await supabase.from('alteracoes').insert(a)
  }
  // Re-upload das imagens da pasta images/ para o Supabase Storage

Aviso
-----
Os dados originais foram REMOVIDOS do banco de dados após a geração deste backup.
A restauração é responsabilidade do administrador. Verifique o PDF antes de prosseguir.
`
