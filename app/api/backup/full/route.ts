import { requireAdmin } from '@/lib/auth'
import { createAdminClient } from '@/lib/supabase/server'
import { gerarExportCompleto } from '@/lib/backup-completo'
import JSZip from 'jszip'
import { formatarDataPtBr } from '@/lib/utils-backup'
import { registrarEvento } from '@/lib/events'

export const dynamic = 'force-dynamic'
export const maxDuration = 300

export async function GET() {
  const { profile } = await requireAdmin()
  const admin = await createAdminClient()

  try {
    const { json, imagens, documentos } = await gerarExportCompleto(
      admin,
      new Date().toISOString(),
      profile.email || profile.nome
    )

    const dataStamp = json.geradoEm.split('T')[0]
    const filenameJson = `calendzip-banco-completo_${dataStamp}.json`
    const filenameZip = `calendzip-banco-completo_${dataStamp}.zip`

    const zip = new JSZip()
    zip.file(filenameJson, JSON.stringify(json, null, 2))

    if (imagens.length > 0) {
      for (const img of imagens) {
        zip.file(img.nome, img.data)
      }
    }

    if (documentos.length > 0) {
      for (const doc of documentos) {
        zip.file(doc.nome, doc.data)
      }
    }

    zip.file(
      'README.txt',
      `calendZip — Export Completo do Banco
==================================

Data de geração: ${formatarDataPtBr(json.geradoEm.split('T')[0])}
Gerado por: ${json.geradoPor}

Conteúdo
--------
- ${filenameJson} : dados completos em JSON (clientes, usuários, calendários, entradas, alterações, eventos)
- images/         : pasta com as imagens originais (estrutura: <calendario_id>/<entrada_id>_<idx>_<nome>.<ext>)
- documents/      : pasta com os documentos das postagens (png, svg, mp4, html) — mesma estrutura de images/
- README.txt      : este arquivo

Stats
-----
- Clientes: ${json.stats.clientes}
- Usuários: ${json.stats.usuarios}
- Calendários: ${json.stats.calendarios}
- Entradas: ${json.stats.entradas}
- Alterações: ${json.stats.alteracoes}
- Eventos: ${json.stats.eventos}
- Imagens referenciadas: ${json.stats.imagens_referenciadas}
- Imagens incorporadas: ${json.stats.imagens_incorporadas}
- Documentos referenciados: ${json.stats.documentos_referenciados}
- Documentos incorporados: ${json.stats.documentos_incorporados}

Importação
----------
Use a página /admin/backup → botão "Importar JSON" no painel admin, ou chame a função
importarBanco() em lib/backup-completo.ts via script.

A importação faz UPSERT por ID (sobrescreve conflitos). Para importar sem sobrescrever
(insert-only, falha em conflito), use a opção sobrescrever: false.
`
    )

    const zipBuffer = await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' })

    await registrarEvento({
      tipo: 'export_completo',
      descricao: `Export completo do banco (${json.stats.entradas} entradas, ${json.stats.alteracoes} alterações)`,
      usuarioId: profile.id,
      metadata: {
        ...json.stats,
        tamanho_zip: zipBuffer.length,
      },
    })

    return new Response(new Uint8Array(zipBuffer), {
      status: 200,
      headers: {
        'Content-Type': 'application/zip',
        'Content-Length': String(zipBuffer.length),
        'Content-Disposition': `attachment; filename="${filenameZip}"`,
        'Cache-Control': 'no-store',
      },
    })
  } catch (err) {
    return Response.json(
      { error: 'Erro ao gerar export: ' + (err instanceof Error ? err.message : String(err)) },
      { status: 500 }
    )
  }
}
