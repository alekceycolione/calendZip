'use client'

import { useMemo, useState, useTransition } from 'react'
import { createClient } from '@/lib/supabase/client'
import { format, parseISO } from 'date-fns'
import { ptBR } from 'date-fns/locale'
import { toast } from 'sonner'
import { salvarAlteracoes, excluirEntrada } from '@/app/actions/calendario'
import {
  enviarParaAprovacao,
  aprovarPostagem,
  solicitarAlteracoes,
  publicarPostagem,
} from '@/app/actions/calendario'
import type { Database, DocumentoPost } from '@/lib/supabase/database.types'
import { useRouter } from 'next/navigation'

import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { Badge } from '@/components/ui/badge'
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from '@/components/ui/dialog'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import { Edit2, Save, RotateCcw, Smartphone, Newspaper, ArrowUpDown, ArrowUp, ArrowDown, ImageOff, Trash2, Hash, Clock, Download, AlertTriangle, Star, FileStack, FileImage, FileCode, FileText, FileVideo, Eye, MessageSquare, ExternalLink, ZoomIn, ZoomOut, Workflow, ThumbsUp } from 'lucide-react'
import { CalendarioKanban } from '@/components/calendario-kanban'
import { BoardFluxo } from '@/components/board-fluxo'
import { MiniBrowser } from '@/components/mini-browser'
import { proporcaoDoFormato, type ProporcaoFormato } from '@/lib/proporcoes'
import { baixarEntradaComoJson } from '@/lib/export-entrada'
import { sanitizarNomeArquivo } from '@/lib/utils-storage'
import { mimeDoDocumento } from '@/lib/documentos'
import { valoresIguais } from '@/lib/valores'
import {
  acoesDisponiveis,
  badgeDe,
  labelDe,
  rotuloAcao,
  STATUS_DICA,
  type StatusEntrada,
} from '@/lib/status'
import { cn } from '@/lib/utils'

type Entrada = Database['public']['Tables']['entradas']['Row']

const plataformaIcone: Record<string, React.ReactNode> = {
  '🟣 Instagram Feed': <Smartphone className="h-4 w-4" />,
  '📱 Stories': <Smartphone className="h-4 w-4" />,
  '🔵 LinkedIn': <Newspaper className="h-4 w-4" />,
}

const TIPOS_DOCUMENTO = ['png', 'svg', 'mp4', 'html'] as const
type TipoDocumento = (typeof TIPOS_DOCUMENTO)[number]

const documentoIcone: Record<TipoDocumento, React.ReactNode> = {
  png: <FileImage className="h-4 w-4" />,
  svg: <FileCode className="h-4 w-4" />,
  mp4: <FileVideo className="h-4 w-4" />,
  html: <FileText className="h-4 w-4" />,
}

function detectarTipoDocumento(nome: string): TipoDocumento | null {
  const ext = nome.split('.').pop()?.toLowerCase() ?? ''
  return (TIPOS_DOCUMENTO as readonly string[]).includes(ext)
    ? (ext as TipoDocumento)
    : null
}

function formatarBytes(bytes: number | null | undefined): string {
  if (!bytes || bytes <= 0) return '—'
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

function novoIdDocumento(): string {
  return `doc_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`
}

function normalizarImagens(imagens: unknown): string[] {
  if (imagens == null) return []
  if (Array.isArray(imagens)) {
    return imagens.filter((u): u is string => typeof u === 'string' && u.trim().length > 0)
  }
  if (typeof imagens === 'string') {
    const trimmed = imagens.trim()
    if (trimmed.length === 0) return []
    // PostgreSQL array literal: '{url1,url2}'
    if (trimmed.startsWith('{') && trimmed.endsWith('}')) {
      const inner = trimmed.slice(1, -1)
      if (inner.length === 0) return []
      return inner
        .split(',')
        .map((u) => u.trim().replace(/^"|"$/g, ''))
        .filter((u) => u.length > 0)
    }
    // JSON string: '["url1","url2"]'
    if (trimmed.startsWith('[') && trimmed.endsWith(']')) {
      try {
        const parsed = JSON.parse(trimmed)
        if (Array.isArray(parsed)) {
          return parsed.filter((u): u is string => typeof u === 'string' && u.trim().length > 0)
        }
      } catch {
        // ignora e tenta tratar como URL única
      }
    }
    return [trimmed]
  }
  return []
}

export function CalendarioCliente({
  entradas,
  calendarioId,
  isAdmin = false,
  viewMode = 'table',
  entradaInicial,
}: {
  entradas: Entrada[]
  calendarioId: string
  isAdmin?: boolean
  viewMode?: 'table' | 'kanban' | 'board'
  /** Id da postagem a abrir direto no dialog (vem da URL `?entrada=`). */
  entradaInicial?: string | null
}) {
  const [edicoes, setEdicoes] = useState<Record<string, Partial<Entrada>>>({})
  const [entradaAtiva, setEntradaAtiva] = useState<Entrada | null>(null)
  const [isPending, startTransition] = useTransition()
  const [confirmandoExclusao, setConfirmandoExclusao] = useState<string | null>(null)
  const [isUploading, setIsUploading] = useState(false)
  const [isUploadingDocs, setIsUploadingDocs] = useState(false)
  const [documentoPreview, setDocumentoPreview] = useState<DocumentoPost | null>(null)
  const router = useRouter()

  const supabase = useMemo(() => createClient(), [])

  // Abre a postagem indicada na URL (link vindo do dashboard de fluxo).
  //
  // O id já aberto fica guardado para o dialog não reabrir a cada
  // `router.refresh()`. O ajuste acontece durante o render (e não num
  // efeito) porque o efeito dispararia um render em cascata; o React
  // re-renderiza na hora ao ver o estado divergente.
  const [abertaPorUrl, setAbertaPorUrl] = useState<string | null>(null)
  if (entradaInicial && entradaInicial !== abertaPorUrl) {
    const alvo = entradas.find((e) => e.id === entradaInicial)
    if (alvo) {
      setAbertaPorUrl(entradaInicial)
      setDocumentoPreview(null)
      setEntradaAtiva(alvo)
    }
  }

  const valorAtivoImagens = (entrada: Entrada | null): string[] => {
    if (!entrada) return []
    return normalizarImagens(edicoes[entrada.id]?.imagens ?? entrada.imagens)
  }

  const removerImagem = (urlToRemove: string) => {
    if (!entradaAtiva) return
    const atuais = valorAtivoImagens(entradaAtiva)
    const novas = atuais.filter((url) => url !== urlToRemove)
    setEdicoes((prev) => ({
      ...prev,
      [entradaAtiva.id]: { ...prev[entradaAtiva.id], imagens: novas },
    }))
  }

  const handleUploadImagens = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files
    if (!files || files.length === 0 || !entradaAtiva) return

    setIsUploading(true)
    try {
      const novasUrls: string[] = []
      
      for (let i = 0; i < files.length; i++) {
        const file = files[i]
        const fileExt = file.name.split('.').pop()
        const fileName = `${calendarioId}/${entradaAtiva.id}_${Date.now()}_${i}.${fileExt}`

        const { error } = await supabase.storage
          .from('postagens')
          .upload(fileName, file, {
            // `contentType` explicito: sem isso o Supabase serve o arquivo
            // como `text/plain` e o navegador mostra o codigo-fonte em vez de
            // renderizar (afeta principalmente SVG).
            contentType: file.type || 'application/octet-stream',
            cacheControl: '3600',
            upsert: true
          })

        if (error) {
          toast.error(`Erro ao enviar a imagem ${file.name}: ${error.message}`)
        } else {
          const { data: { publicUrl } } = supabase.storage
            .from('postagens')
            .getPublicUrl(fileName)
          novasUrls.push(publicUrl)
        }
      }

      if (novasUrls.length > 0) {
        const atuais = valorAtivoImagens(entradaAtiva)
        setEdicoes((prev) => ({
          ...prev,
          [entradaAtiva.id]: { 
            ...prev[entradaAtiva.id], 
            imagens: [...atuais, ...novasUrls] 
          },
        }))
        toast.success(`${novasUrls.length} imagem(ns) enviada(s) com sucesso!`)
      }
    } catch (err) {
      toast.error('Erro inesperado: ' + (err instanceof Error ? err.message : String(err)))
    } finally {
      setIsUploading(false)
      e.target.value = ''
    }
  }

  // ---------------------------------------------------------------
  // Documentos da postagem (png, svg, mp4, html)
  // ---------------------------------------------------------------

  const valorAtivoDocumentos = (entrada: Entrada | null): DocumentoPost[] => {
    if (!entrada) return []
    const emEdicao = edicoes[entrada.id]?.documentos
    if (emEdicao !== undefined) return emEdicao
    return Array.isArray(entrada.documentos) ? entrada.documentos : []
  }

  const valorAtivoNota = (entrada: Entrada | null): number | null => {
    if (!entrada) return null
    const emEdicao = edicoes[entrada.id]?.nota
    if (emEdicao !== undefined) return emEdicao ?? null
    return entrada.nota ?? null
  }

  const alterarDocumentos = (docs: DocumentoPost[]) => {
    if (!entradaAtiva) return
    setEdicoes((prev) => ({
      ...prev,
      [entradaAtiva.id]: { ...prev[entradaAtiva.id], documentos: docs },
    }))
  }

  const alterarNota = (nota: number | null) => {
    if (!entradaAtiva) return
    setEdicoes((prev) => ({
      ...prev,
      [entradaAtiva.id]: { ...prev[entradaAtiva.id], nota },
    }))
  }

  const handleUploadDocumentos = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files
    if (!files || files.length === 0 || !entradaAtiva) return

    setIsUploadingDocs(true)
    try {
      const novos: DocumentoPost[] = []

      for (let i = 0; i < files.length; i++) {
        const file = files[i]
        const tipo = detectarTipoDocumento(file.name)

        if (!tipo) {
          toast.error(`"${file.name}" não tem formato aceito (png, svg, mp4, html).`)
          continue
        }

        const nomeBase = file.name.replace(/\.[^.]+$/, '')
        const fileName = `${calendarioId}/doc_${entradaAtiva.id}_${Date.now()}_${i}_${sanitizarNomeArquivo(nomeBase)}.${tipo}`

        // `contentType` explicito: sem isso o Supabase serve o arquivo como
        // `text/plain` e o navegador mostra o codigo-fonte em vez de renderizar
        // o HTML (ver lib/documentos.ts).
        const { error } = await supabase.storage
          .from('postagens')
          .upload(fileName, file, {
            contentType: mimeDoDocumento(tipo) ?? 'application/octet-stream',
            cacheControl: '3600',
            upsert: true,
          })

        if (error) {
          toast.error(`Erro ao enviar ${file.name}: ${error.message}`)
          continue
        }

        const { data: { publicUrl } } = supabase.storage
          .from('postagens')
          .getPublicUrl(fileName)

        novos.push({
          id: novoIdDocumento(),
          nome: file.name,
          tipo,
          url: publicUrl,
          tamanho: file.size,
          nota: null,
        })
      }

      if (novos.length > 0) {
        const atuais = valorAtivoDocumentos(entradaAtiva)
        alterarDocumentos([...atuais, ...novos])
        toast.success(`${novos.length} documento(s) adicionado(s). Salve para gravar.`)
      }
    } catch (err) {
      toast.error('Erro inesperado: ' + (err instanceof Error ? err.message : String(err)))
    } finally {
      setIsUploadingDocs(false)
      e.target.value = ''
    }
  }

  const removerDocumento = (docId: string) => {
    if (!entradaAtiva) return
    const atuais = valorAtivoDocumentos(entradaAtiva)
    alterarDocumentos(atuais.filter((d) => d.id !== docId))
    if (documentoPreview?.id === docId) setDocumentoPreview(null)
  }

  const alterarNotaDocumento = (docId: string, nota: number | null) => {
    if (!entradaAtiva) return
    alterarDocumentos(
      valorAtivoDocumentos(entradaAtiva).map((d) =>
        d.id === docId ? { ...d, nota } : d
      )
    )
  }

  const [sortField, setSortField] = useState<keyof Entrada>('data_post')
  const [sortDirection, setSortDirection] = useState<'asc' | 'desc'>('asc')

  const handleSort = (field: keyof Entrada) => {
    if (sortField === field) {
      setSortDirection((prev) => (prev === 'asc' ? 'desc' : 'asc'))
    } else {
      setSortField(field)
      setSortDirection('asc')
    }
  }

  const entradasOrdenadas = useMemo(() => {
    return [...entradas].sort((a, b) => {
      const valA = a[sortField]
      const valB = b[sortField]

      if (valA == null) return sortDirection === 'asc' ? 1 : -1
      if (valB == null) return sortDirection === 'asc' ? -1 : 1

      if (sortField === 'data_post') {
        const timeA = new Date(valA as string).getTime()
        const timeB = new Date(valB as string).getTime()
        return sortDirection === 'asc' ? timeA - timeB : timeB - timeA
      }

      if (sortField === 'numero') {
        return sortDirection === 'asc'
          ? (valA as number) - (valB as number)
          : (valB as number) - (valA as number)
      }

      if (sortField === 'imagens') {
        const lenA = (valA as string[] | undefined)?.length || 0
        const lenB = (valB as string[] | undefined)?.length || 0
        return sortDirection === 'asc' ? lenA - lenB : lenB - lenA
      }

      const strA = String(valA).toLowerCase()
      const strB = String(valB).toLowerCase()

      if (strA < strB) return sortDirection === 'asc' ? -1 : 1
      if (strA > strB) return sortDirection === 'asc' ? 1 : -1
      return 0
    })
  }, [entradas, sortField, sortDirection])

  const alteracoesPendentes = useMemo(() => {
    return Object.entries(edicoes).filter(([id, campos]) => {
      const original = entradas.find((e) => e.id === id)
      if (!original) return false
      return Object.entries(campos).some(([chave, valor]) =>
        !valoresIguais(original[chave as keyof Entrada], valor)
      )
    })
  }, [edicoes, entradas])

  const handleSalvar = () => {
    const payload = alteracoesPendentes.map(([id, campos]) => ({ id, campos }))

    startTransition(async () => {
      const result = await salvarAlteracoes(payload)
      if (result.error) {
        toast.error(result.error)
      } else {
        setEdicoes({})
        setEntradaAtiva(null)
        router.refresh()
        toast.success(`${result.salvas} alteração(ões) salva(s)`)
        // O salvamento pode ter movido a postagem no fluxo (ex.: o admin
        // entregou o criativo → a postagem passa a esperar o cliente).
        if (result.fluxo?.length) {
          toast.success(result.fluxo.join(' '))
        }
        if (result.avisos?.length) {
          toast.warning(result.avisos.join(' '))
        }
      }
    })
  }

  const handleReset = () => {
    if (confirm('Descartar todas as alterações não salvas?')) {
      setEdicoes({})
    }
  }

  // ---------------------------------------------------------------
  // Ações do fluxo de aprovação/publicação
  // ---------------------------------------------------------------

  /** Campos editados da postagem aberta (ainda não salvos). */
  const camposPendentesAtivos = useMemo(() => {
    if (!entradaAtiva) return {} as Partial<Entrada>
    const achado = alteracoesPendentes.find(([id]) => id === entradaAtiva.id)
    return (achado?.[1] as Partial<Entrada>) ?? {}
  }, [alteracoesPendentes, entradaAtiva])

  const temEdicaoPendenteForaDoPedido = Object.keys(camposPendentesAtivos).some(
    (campo) => campo !== 'modificacoes'
  )
  /** Há texto em "Modificações solicitadas" ainda não salvo (é descartado ao aprovar). */
  const temPedidoPendente = Object.keys(camposPendentesAtivos).includes('modificacoes')

  const statusAtivo = (entradaAtiva?.status ?? 'planejado') as StatusEntrada
  const acoesAtivas = acoesDisponiveis(statusAtivo, isAdmin ? 'admin' : 'cliente')

  /**
   * Salva as alterações pendentes da postagem aberta (só ela).
   * Usado antes das ações de fluxo: o admin costuma anexar o criativo e
   * mandar para aprovação em um passo só.
   *
   * `omitir` tira campos do payload. O "Aprovar postagem" usa para não
   * salvar o texto de "Modificações solicitadas": salvar esse texto levaria
   * a postagem para "Modificações pedidas" e ela sairia de "Aguardando
   * aprovação" — o pedido é descartado, não enviado.
   */
  const salvarPendenteDaAtiva = async (
    omitir?: (campo: string) => boolean
  ): Promise<boolean> => {
    if (!entradaAtiva) return false
    const entradaId = entradaAtiva.id
    const pendente = alteracoesPendentes.find(([id]) => id === entradaId)
    if (!pendente) return true

    const campos = omitir
      ? (Object.fromEntries(
          Object.entries(pendente[1]).filter(([campo]) => !omitir(campo))
        ) as Partial<Entrada>)
      : pendente[1]

    // Só havia o que foi omitido — não há nada para salvar.
    if (Object.keys(campos).length === 0) return true

    const result = await salvarAlteracoes([{ id: pendente[0], campos }])
    if (result.error) {
      toast.error(result.error)
      return false
    }
    // O rascunho já está no servidor — limpa para não continuar aparecendo
    // como "alteração não salva" se a action seguinte falhar.
    setEdicoes((prev) => {
      const { [entradaId]: _descartado, ...resto } = prev
      return resto
    })
    // Recarrega para a tela mostrar o que foi salvo (a tabela estava com os
    // valores antigos e o trabalho parecia perdido).
    router.refresh()
    return true
  }

  const rodarAcaoFluxo = (
    executar: () => Promise<{ ok: true } | { error: string }>,
    mensagemSucesso: string,
    opcoes: {
      salvarAntes?: boolean
      /** Campos que não devem ser salvos antes da ação. */
      omitirAoSalvar?: (campo: string) => boolean
    } = {}
  ) => {
    if (!entradaAtiva) return
    const entradaId = entradaAtiva.id
    startTransition(async () => {
      if (opcoes.salvarAntes) {
        const salvou = await salvarPendenteDaAtiva(opcoes.omitirAoSalvar)
        if (!salvou) return
      }
      const resultado = await executar()
      if ('error' in resultado) {
        toast.error(resultado.error)
        // A action pode ter falhado DEPOIS do save (ou o save pode ter sido
        // gravado) — recarrega para a tela não mostrar estado velho.
        router.refresh()
        return
      }
      // A ação persistiu o estado da postagem — descarta o rascunho local
      // dela para não reaparecer como "alteração pendente".
      setEdicoes((prev) => {
        const { [entradaId]: _descartado, ...resto } = prev
        return resto
      })
      setEntradaAtiva(null)
      router.refresh()
      toast.success(mensagemSucesso)
    })
  }

  const handleEnviarParaAprovacao = () => {
    if (!entradaAtiva) return
    rodarAcaoFluxo(
      () => enviarParaAprovacao(entradaAtiva.id),
      'Postagem enviada para aprovação.',
      { salvarAntes: true }
    )
  }

  const handlePublicar = () => {
    if (!entradaAtiva) return
    rodarAcaoFluxo(
      () => publicarPostagem(entradaAtiva.id),
      'Postagem publicada.',
      { salvarAntes: true }
    )
  }

  const handleAprovar = () => {
    if (!entradaAtiva) return
    // Aprovar nunca é bloqueado por alteração não salva: as mudanças pendentes
    // são salvas antes (nota, texto etc.). O texto de "Modificações
    // solicitadas" é a ÚNICA exceção — ele é descartado, porque salvo ele
    // levaria a postagem para "Modificações pedidas" e ela sairia de
    // "Aguardando aprovação". Aprovar significa aprovar: não há pedido em
    // aberto.
    rodarAcaoFluxo(
      () => aprovarPostagem(entradaAtiva.id),
      isAdmin
        ? 'Postagem aprovada. Agora você pode publicar.'
        : 'Postagem aprovada. Falta o administrador publicar.',
      {
        salvarAntes: true,
        omitirAoSalvar: (campo) => campo === 'modificacoes',
      }
    )
  }

  const handleSolicitarAlteracoes = () => {
    if (!entradaAtiva) return
    if (temEdicaoPendenteForaDoPedido) {
      toast.error('Salve as alterações dos campos antes de enviar o pedido.')
      return
    }
    const pedido = valorAtivo(entradaAtiva, 'modificacoes')?.trim() ?? ''
    if (!pedido) {
      toast.error('Descreva o que você quer alterar antes de enviar.')
      return
    }
    rodarAcaoFluxo(
      () => solicitarAlteracoes(entradaAtiva.id, pedido),
      'Pedido de alteração enviado.'
    )
  }

  const abrirEdicao = (entrada: Entrada | { id: string; numero: number; tema: string | null; data_post: string; plataforma: string | null; status: string; imagens: string[] | null }) => {
    const full = entrada as Entrada
    // A prévia é da postagem aberta: trocar de postagem precisa limpá-la,
    // senão o documento da postagem anterior fica na tela de uma postagem
    // que nem tem documento.
    setDocumentoPreview(null)
    setEntradaAtiva(full)
  }

  const alterarAtiva = (campo: keyof Entrada, valor: string) => {
    if (!entradaAtiva) return
    setEdicoes((prev) => ({
      ...prev,
      [entradaAtiva.id]: { ...prev[entradaAtiva.id], [campo]: valor },
    }))
  }

  const valorAtivo = (entrada: Entrada | null, campo: keyof Entrada) => {
    if (!entrada) return ''
    return (edicoes[entrada.id]?.[campo] as string) ?? (entrada[campo] as string) ?? ''
  }

  return (
    <div className="space-y-4">
      {alteracoesPendentes.length > 0 && (
        <div className="sticky top-0 z-20 flex items-center justify-between rounded-lg border border-amber-200 bg-amber-50 p-4">
          <p className="text-sm text-amber-900">
            Você tem {alteracoesPendentes.length} alteração(ões) não salva(s).
          </p>
          <div className="flex gap-2">
            <Button variant="ghost" size="sm" onClick={handleReset}>
              <RotateCcw className="mr-2 h-4 w-4" />
              Descartar
            </Button>
            <Button size="sm" onClick={handleSalvar} disabled={isPending}>
              <Save className="mr-2 h-4 w-4" />
              {isPending ? 'Salvando...' : 'Salvar alterações'}
            </Button>
          </div>
        </div>
      )}

      {viewMode === 'board' ? (
        <div className="rounded-xl border bg-card shadow-sm p-4">
          <BoardFluxo entradas={entradas} onCardClick={abrirEdicao} />
        </div>
      ) : viewMode === 'kanban' ? (
        <div className="rounded-xl border bg-card shadow-sm p-4">
          <CalendarioKanban entradas={entradas} onCardClick={abrirEdicao} isAdmin={isAdmin} />
        </div>
      ) : (
      <div className="rounded-xl border bg-card shadow-sm overflow-hidden">
        <div className="overflow-x-auto">
          <Table>
             <TableHeader>
              <TableRow>
                <TableHead 
                  className="w-16 cursor-pointer hover:bg-accent/50 select-none transition-colors"
                  onClick={() => handleSort('numero')}
                >
                  <span className="flex items-center gap-1">
                    Nº
                    {sortField === 'numero' ? (
                      sortDirection === 'asc' ? <ArrowUp className="h-3 w-3" /> : <ArrowDown className="h-3 w-3" />
                    ) : (
                      <ArrowUpDown className="h-3 w-3 text-muted-foreground/35" />
                    )}
                  </span>
                </TableHead>
                <TableHead
                  className="cursor-pointer hover:bg-accent/50 select-none transition-colors"
                  onClick={() => handleSort('data_post')}
                >
                  <span className="flex items-center gap-1">
                    Data
                    {sortField === 'data_post' ? (
                      sortDirection === 'asc' ? <ArrowUp className="h-3 w-3" /> : <ArrowDown className="h-3 w-3" />
                    ) : (
                      <ArrowUpDown className="h-3 w-3 text-muted-foreground/35" />
                    )}
                  </span>
                </TableHead>
                <TableHead
                  className="cursor-pointer hover:bg-accent/50 select-none transition-colors w-28"
                  onClick={() => handleSort('horario_sugerido')}
                  title="Horário sugerido (vem do xlsx de import)"
                >
                  <span className="flex items-center gap-1">
                    Sugerido
                    {sortField === 'horario_sugerido' ? (
                      sortDirection === 'asc' ? <ArrowUp className="h-3 w-3" /> : <ArrowDown className="h-3 w-3" />
                    ) : (
                      <ArrowUpDown className="h-3 w-3 text-muted-foreground/35" />
                    )}
                  </span>
                </TableHead>
                <TableHead
                  className="cursor-pointer hover:bg-accent/50 select-none transition-colors"
                  onClick={() => handleSort('plataforma')}
                >
                  <span className="flex items-center gap-1">
                    Plataforma
                    {sortField === 'plataforma' ? (
                      sortDirection === 'asc' ? <ArrowUp className="h-3 w-3" /> : <ArrowDown className="h-3 w-3" />
                    ) : (
                      <ArrowUpDown className="h-3 w-3 text-muted-foreground/35" />
                    )}
                  </span>
                </TableHead>
                <TableHead 
                  className="cursor-pointer hover:bg-accent/50 select-none transition-colors"
                  onClick={() => handleSort('tema')}
                >
                  <span className="flex items-center gap-1">
                    Tema
                    {sortField === 'tema' ? (
                      sortDirection === 'asc' ? <ArrowUp className="h-3 w-3" /> : <ArrowDown className="h-3 w-3" />
                    ) : (
                      <ArrowUpDown className="h-3 w-3 text-muted-foreground/35" />
                    )}
                  </span>
                </TableHead>
                <TableHead 
                  className="cursor-pointer hover:bg-accent/50 select-none transition-colors"
                  onClick={() => handleSort('formato')}
                >
                  <span className="flex items-center gap-1">
                    Formato
                    {sortField === 'formato' ? (
                      sortDirection === 'asc' ? <ArrowUp className="h-3 w-3" /> : <ArrowDown className="h-3 w-3" />
                    ) : (
                      <ArrowUpDown className="h-3 w-3 text-muted-foreground/35" />
                    )}
                  </span>
                </TableHead>
                <TableHead 
                  className="cursor-pointer hover:bg-accent/50 select-none transition-colors"
                  onClick={() => handleSort('imagens')}
                >
                  <span className="flex items-center gap-1">
                    Imagens
                    {sortField === 'imagens' ? (
                      sortDirection === 'asc' ? <ArrowUp className="h-3 w-3" /> : <ArrowDown className="h-3 w-3" />
                    ) : (
                      <ArrowUpDown className="h-3 w-3 text-muted-foreground/35" />
                    )}
                  </span>
                </TableHead>
                <TableHead className="w-28">
                  <span className="flex items-center gap-1">
                    <FileStack className="h-3 w-3" />
                    Documentos
                  </span>
                </TableHead>
                <TableHead className="w-24">
                  <span className="flex items-center gap-1">Modificações</span>
                </TableHead>
                <TableHead 
                  className="cursor-pointer hover:bg-accent/50 select-none transition-colors"
                  onClick={() => handleSort('status')}
                >
                  <span className="flex items-center gap-1">
                    Status
                    {sortField === 'status' ? (
                      sortDirection === 'asc' ? <ArrowUp className="h-3 w-3" /> : <ArrowDown className="h-3 w-3" />
                    ) : (
                      <ArrowUpDown className="h-3 w-3 text-muted-foreground/35" />
                    )}
                  </span>
                </TableHead>
                <TableHead className="w-16"></TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {entradasOrdenadas.map((entrada) => {
                const editada = Object.keys(edicoes[entrada.id] || {}).length > 0
                return (
                  <TableRow key={entrada.id} className={editada ? 'bg-amber-50/50' : undefined}>
                    <TableCell className="font-medium">{entrada.numero}</TableCell>
                    <TableCell>
                      {format(parseISO(entrada.data_post), 'dd/MM/yyyy', { locale: ptBR })}
                    </TableCell>
                    <TableCell>
                      {entrada.horario_sugerido ? (
                        <span className="inline-flex items-center gap-1 text-xs font-medium tabular-nums text-sky-700 dark:text-sky-400">
                          <Clock className="h-3 w-3" />
                          {entrada.horario_sugerido.slice(0, 5)}
                        </span>
                      ) : (
                        <span className="text-xs text-muted-foreground/60 italic">—</span>
                      )}
                    </TableCell>
                    <TableCell>
                      <span className="flex items-center gap-2">
                        {plataformaIcone[entrada.plataforma || ''] || null}
                        {entrada.plataforma?.replace(/^[^\s]+\s/, '')}
                      </span>
                    </TableCell>
                    <TableCell className="max-w-xs truncate">{entrada.tema}</TableCell>
                    <TableCell>{entrada.formato}</TableCell>
                    <TableCell>
                      <ImagensCell
                        imagens={edicoes[entrada.id]?.imagens ?? entrada.imagens}
                        comAlteracao={editada}
                      />
                    </TableCell>
                    <TableCell>
                      {(() => {
                        const docs =
                          edicoes[entrada.id]?.documentos ?? entrada.documentos ?? []
                        const nota =
                          edicoes[entrada.id]?.nota ?? entrada.nota ?? null
                        const total = Array.isArray(docs) ? docs.length : 0
                        if (total === 0 && !nota) {
                          return (
                            <span className="text-xs text-muted-foreground/60 italic">
                              —
                            </span>
                          )
                        }
                        return (
                          <div className="flex items-center gap-2">
                            <span className="inline-flex items-center gap-1 text-xs font-medium tabular-nums">
                              <FileStack className="h-3 w-3" />
                              {total}
                            </span>
                            {nota ? (
                              <span
                                className="inline-flex items-center gap-0.5 text-xs font-medium text-amber-600 dark:text-amber-400"
                                title={`Nota ${nota} de 5`}
                              >
                                <Star className="h-3 w-3 fill-amber-400 text-amber-400" />
                                {nota}
                              </span>
                            ) : null}
                          </div>
                        )
                      })()}
                    </TableCell>
                    <TableCell>
                      {(() => {
                        const mods =
                          edicoes[entrada.id]?.modificacoes ??
                          entrada.modificacoes ??
                          ''
                        if (!mods || !mods.trim()) {
                          return (
                            <span className="text-xs text-muted-foreground/60 italic">
                              —
                            </span>
                          )
                        }
                        return (
                          <span
                            className="inline-flex items-center gap-1 rounded-md border border-amber-500/30 bg-amber-500/10 px-2 py-0.5 text-xs font-medium text-amber-700 dark:text-amber-400"
                            title={mods}
                          >
                            <MessageSquare className="h-3 w-3" />
                            Pedido
                          </span>
                        )
                      })()}
                    </TableCell>
                    <TableCell>
                      <Badge className={badgeDe(entrada.status)} variant="outline">
                        {labelDe(entrada.status)}
                      </Badge>
                    </TableCell>
                    <TableCell>
                      <div className="flex items-center gap-1">
                        <Button
                          variant="ghost"
                          size="icon"
                          onClick={() => baixarEntradaComoJson(entrada)}
                          title={`Exportar post #${entrada.numero} para JSON`}
                        >
                          <Download className="h-4 w-4" />
                          <span className="sr-only">Exportar post {entrada.numero} para JSON</span>
                        </Button>
                        <Button variant="ghost" size="icon" onClick={() => abrirEdicao(entrada)}>
                          <Edit2 className="h-4 w-4" />
                          <span className="sr-only">Editar entrada {entrada.numero}</span>
                        </Button>
                        {isAdmin && (
                          <Button
                            variant="ghost"
                            size="icon"
                            className="text-destructive/60 hover:text-destructive hover:bg-destructive/10"
                            onClick={() => setConfirmandoExclusao(entrada.id)}
                            title={`Excluir postagem #${entrada.numero}`}
                          >
                            <Trash2 className="h-4 w-4" />
                          </Button>
                        )}
                      </div>
                    </TableCell>
                  </TableRow>
                )
              })}
            </TableBody>
          </Table>
        </div>
      </div>
      )}

      <Dialog open={!!entradaAtiva} onOpenChange={(open) => !open && setEntradaAtiva(null)}>
        <DialogContent className="max-w-4xl md:max-w-5xl w-full max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Editar postagem #{entradaAtiva?.numero}</DialogTitle>
          </DialogHeader>

          {entradaAtiva && (
            <div className="space-y-4 py-2">
                {/* ------------------------------------------------------
                    Fluxo de aprovação/publicação
                    Fica no topo e grudado (sticky): a decisão da etapa é o
                    que importa quando se abre a postagem, e o dialog é longo.
                    ------------------------------------------------------ */}
                <div className="sticky top-0 z-20 space-y-3 rounded-lg border bg-background p-3 shadow-sm">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <Label className="flex items-center gap-2">
                      <Workflow className="h-4 w-4" />
                      Fluxo de aprovação
                    </Label>
                    <Badge variant="outline" className={badgeDe(statusAtivo)}>
                      {labelDe(statusAtivo)}
                    </Badge>
                  </div>

                  <p className="text-[11px] text-muted-foreground">
                    {STATUS_DICA[statusAtivo]}
                  </p>

                  {isAdmin ? (
                    <div className="flex flex-wrap gap-2">
                      {acoesAtivas.map((acao) => (
                        <Button
                          key={acao}
                          variant={acao === 'publicar' || acao === 'aprovar' ? 'default' : 'outline'}
                          size="sm"
                          onClick={
                            acao === 'enviar_para_aprovacao'
                              ? handleEnviarParaAprovacao
                              : acao === 'aprovar'
                                ? handleAprovar
                                : handlePublicar
                          }
                          disabled={isPending}
                        >
                          {rotuloAcao(acao, statusAtivo)}
                        </Button>
                      ))}
                      {acoesAtivas.length === 0 && (
                        <p className="text-[11px] text-muted-foreground">
                          {statusAtivo === 'planejado'
                            ? 'Anexe o criativo (png, svg, mp4 ou html) em Documentos e salve — a postagem passa a esperar a aprovação do cliente.'
                            : 'Nenhuma ação disponível para o administrador neste momento.'}
                        </p>
                      )}
                    </div>
                  ) : acoesAtivas.length > 0 ? (
                    <div className="space-y-2">
                      <div className="flex flex-wrap gap-2">
                        {acoesAtivas.includes('aprovar') && (
                          <Button
                            size="sm"
                            onClick={handleAprovar}
                            disabled={isPending}
                          >
                            <ThumbsUp className="mr-2 h-4 w-4" />
                            Aprovar postagem
                          </Button>
                        )}
                        {acoesAtivas.includes('solicitar_alteracoes') && (
                          <Button
                            variant="outline"
                            size="sm"
                            onClick={handleSolicitarAlteracoes}
                            disabled={isPending || temEdicaoPendenteForaDoPedido}
                          >
                            <MessageSquare className="mr-2 h-4 w-4" />
                            Solicitar alterações
                          </Button>
                        )}
                      </div>
                      <p className="text-[11px] text-muted-foreground">
                        Para <span className="font-medium">aprovar</span>, não precisa
                        escrever nada: clique em{' '}
                        <span className="font-medium">Aprovar postagem</span>. Se quiser
                        mudanças, escreva em{' '}
                        <span className="font-medium">Modificações solicitadas</span> e
                        use <span className="font-medium">Solicitar alterações</span>.
                      </p>
                      {temEdicaoPendenteForaDoPedido && (
                        <p className="text-[11px] text-amber-700 dark:text-amber-400">
                          Há alterações não salvas nos campos da postagem. Salve-as (ou
                          descarte) para poder solicitar alterações.
                        </p>
                      )}
                      {temPedidoPendente && (
                        <p className="text-[11px] text-amber-700 dark:text-amber-400">
                          O texto em <span className="font-medium">Modificações
                          solicitadas</span> será descartado ao aprovar — aprovar
                          significa não ter pedido de alteração em aberto.
                        </p>
                      )}
                    </div>
                  ) : (
                    <p className="text-[11px] text-muted-foreground">
                      {statusAtivo === 'modificacoes_pedidas'
                        ? 'Você pediu alteração e o administrador está corrigindo.'
                        : statusAtivo === 'aprovado'
                          ? 'Você já aprovou esta postagem. Falta o administrador publicar.'
                          : statusAtivo === 'publicado'
                            ? 'Esta postagem já foi publicada.'
                            : 'O administrador ainda não entregou o criativo desta postagem.'}
                    </p>
                  )}
                </div>

                {isAdmin ? (
                  /* O pedido do cliente é o que o admin precisa ler — não um
                     campo que ele escreve. */
                  <div className="space-y-2">
                    <Label htmlFor="modificacoes" className="flex items-center gap-2">
                      <MessageSquare className="h-4 w-4" />
                      Modificações solicitadas pelo cliente
                    </Label>
                    <Textarea
                      id="modificacoes"
                      rows={4}
                      readOnly
                      value={valorAtivo(entradaAtiva, 'modificacoes')}
                      placeholder="O cliente ainda não pediu alterações nesta postagem."
                      className="bg-orange-500/5"
                    />
                  </div>
                ) : (
                  <div className="space-y-2">
                    <Label htmlFor="modificacoes" className="flex items-center gap-2">
                      <MessageSquare className="h-4 w-4" />
                      Modificações solicitadas
                    </Label>
                    <Textarea
                      id="modificacoes"
                      rows={4}
                      value={valorAtivo(entradaAtiva, 'modificacoes')}
                      onChange={(e) => alterarAtiva('modificacoes', e.target.value)}
                      placeholder="O que você não gostou e o que quer trocar..."
                      className="bg-orange-500/5"
                    />
                    <p className="text-[11px] text-muted-foreground">
                      Escreva aqui o que não aprovaria e use o botão{' '}
                      <span className="font-medium">Solicitar alterações</span> no topo.
                    </p>
                  </div>
                )}

                <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                  <div className="space-y-2">
                    <Label htmlFor="data_post">Data</Label>
                    <Input
                      id="data_post"
                      type="date"
                      value={valorAtivo(entradaAtiva, 'data_post')}
                      onValueChange={(v) => alterarAtiva('data_post', v)}
                      className="bg-sky-500/5"
                    />
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="hora_prevista">Hora prevista</Label>
                    <Input
                      id="hora_prevista"
                      type="time"
                      value={(valorAtivo(entradaAtiva, 'hora_prevista') || '').slice(0, 5)}
                      onValueChange={(v) => {
                        if (!v) {
                          alterarAtiva('hora_prevista', '')
                          return
                        }
                        const formatted = v.length === 5 ? `${v}:00` : v
                        alterarAtiva('hora_prevista', formatted)
                      }}
                      className="bg-sky-500/5"
                    />
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="horario_sugerido" className="flex items-center gap-2">
                      <Clock className="h-3.5 w-3.5" />
                      Horário sugerido
                    </Label>
                    <Input
                      id="horario_sugerido"
                      type="time"
                      value={(valorAtivo(entradaAtiva, 'horario_sugerido') || '').slice(0, 5)}
                      onValueChange={(v) => {
                        if (!v) {
                          alterarAtiva('horario_sugerido', '')
                          return
                        }
                        const formatted = v.length === 5 ? `${v}:00` : v
                        alterarAtiva('horario_sugerido', formatted)
                      }}
                      className="bg-sky-500/5"
                    />
                    <p className="text-[11px] text-muted-foreground">
                      Vem do xlsx de import. Diferente de Hora prevista (horário efetivo).
                    </p>
                  </div>
                </div>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div className="space-y-2">
                    <Label htmlFor="plataforma">Plataforma</Label>
                    <Input
                      id="plataforma"
                      value={valorAtivo(entradaAtiva, 'plataforma')}
                      onValueChange={(v) => alterarAtiva('plataforma', v)}
                      className="bg-violet-500/5"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div className="space-y-2">
                    <Label htmlFor="pilar">Pilar</Label>
                    <Input
                      id="pilar"
                      value={valorAtivo(entradaAtiva, 'pilar')}
                      onValueChange={(v) => alterarAtiva('pilar', v)}
                      className="bg-violet-500/5"
                    />
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="formato">Formato</Label>
                    <Input
                      id="formato"
                      value={valorAtivo(entradaAtiva, 'formato')}
                      onValueChange={(v) => alterarAtiva('formato', v)}
                      className="bg-violet-500/5"
                    />
                  </div>
                </div>

                <div className="space-y-2">
                  <Label htmlFor="tema">Tema</Label>
                  <Textarea
                    id="tema"
                    rows={2}
                    value={valorAtivo(entradaAtiva, 'tema')}
                    onChange={(e) => alterarAtiva('tema', e.target.value)}
                    className="bg-amber-500/5"
                  />
                </div>

                <div className="space-y-2">
                  <Label htmlFor="objetivo">Objetivo</Label>
                  <Input
                    id="objetivo"
                    value={valorAtivo(entradaAtiva, 'objetivo')}
                    onValueChange={(v) => alterarAtiva('objetivo', v)}
                    className="bg-emerald-500/5"
                  />
                </div>

                <div className="space-y-2">
                  <Label htmlFor="gancho">Gancho</Label>
                  <Textarea
                    id="gancho"
                    rows={3}
                    value={valorAtivo(entradaAtiva, 'gancho')}
                    onChange={(e) => alterarAtiva('gancho', e.target.value)}
                    className="bg-rose-500/5"
                  />
                </div>

                <div className="space-y-2">
                  <Label htmlFor="legenda">Legenda completa</Label>
                  <Textarea
                    id="legenda"
                    rows={6}
                    value={valorAtivo(entradaAtiva, 'legenda')}
                    onChange={(e) => alterarAtiva('legenda', e.target.value)}
                    className="bg-cyan-500/5"
                  />
                </div>

                <div className="space-y-2">
                  <Label htmlFor="briefing">Briefing</Label>
                  <Textarea
                    id="briefing"
                    rows={6}
                    value={valorAtivo(entradaAtiva, 'briefing')}
                    onChange={(e) => alterarAtiva('briefing', e.target.value)}
                    placeholder="Público-alvo, pontos a destacar, referências, restrições... (use este campo também para descrever o conteúdo de cada slide do carrossel)"
                    className="bg-teal-500/5"
                  />
                  <p className="text-[11px] text-muted-foreground">
                    Instruções de produção do conteúdo (público-alvo, pontos a destacar,
                    referências, restrições) e descrição de cada slide do carrossel.
                  </p>
                </div>

                <div className="space-y-2">
                  <Label htmlFor="hashtags" className="flex items-center gap-2">
                    <Hash className="h-4 w-4" />
                    Hashtags
                  </Label>
                  <Textarea
                    id="hashtags"
                    rows={2}
                    value={valorAtivo(entradaAtiva, 'hashtags')}
                    onChange={(e) => alterarAtiva('hashtags', e.target.value)}
                    placeholder="#medicina #marketingmedico #conteudo"
                    className="bg-fuchsia-500/5"
                  />
                  <p className="text-[11px] text-muted-foreground">
                    Separe por espaço ou vírgula. Não precisa do <code>#</code> em cada uma.
                  </p>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div className="space-y-2">
                    <Label htmlFor="cta">CTA</Label>
                    <Textarea
                      id="cta"
                      rows={2}
                      value={valorAtivo(entradaAtiva, 'cta')}
                      onChange={(e) => alterarAtiva('cta', e.target.value)}
                      className="bg-orange-500/5"
                    />
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="compliance">Compliance</Label>
                    <Textarea
                      id="compliance"
                      rows={2}
                      value={valorAtivo(entradaAtiva, 'compliance')}
                      onChange={(e) => alterarAtiva('compliance', e.target.value)}
                      className="bg-slate-500/5"
                    />
                  </div>
                </div>

                <div className="space-y-2">
                  <Label>Imagens da Postagem (Carrossel / Galeria)</Label>

                  {/* Lista de Imagens Carregadas */}
                  {valorAtivoImagens(entradaAtiva).length > 0 && (
                    <div className="flex flex-wrap gap-3 rounded-lg border bg-muted/40 p-3 overflow-x-auto">
                      {valorAtivoImagens(entradaAtiva).map((url, index) => (
                        <DialogImage
                          key={url}
                          url={url}
                          index={index}
                          onRemove={() => removerImagem(url)}
                        />
                      ))}
                    </div>
                  )}

                  {/* Seletor de Arquivos */}
                  <div className="flex flex-col gap-2">
                    <input
                      type="file"
                      accept="image/png, image/jpeg"
                      multiple
                      onChange={handleUploadImagens}
                      disabled={isUploading}
                      className="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm ring-offset-background file:border-0 file:bg-transparent file:text-sm file:font-medium placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50"
                    />
                    {isUploading && (
                      <p className="text-xs text-muted-foreground animate-pulse">
                        Enviando imagem(ns)...
                      </p>
                    )}
                    <p className="text-[11px] text-muted-foreground">
                      Você pode selecionar várias imagens de uma vez para criar um carrossel (PNG ou JPG).
                    </p>
                  </div>
                </div>

                <div className="space-y-2">
                  <Label className="flex items-center gap-2">
                    <FileStack className="h-4 w-4" />
                    Documentos da postagem
                  </Label>
                  <p className="text-[11px] text-muted-foreground">
                    Arquivos finais para o cliente revisar (png, svg, mp4, html). O cliente
                    abre, nota e decide se aprova ou pede alteração.
                  </p>

                  <div className="space-y-2">
                    {/* Lista de documentos + upload */}
                    <div>
                      {valorAtivoDocumentos(entradaAtiva).length > 0 ? (
                        <div className="max-h-[420px] space-y-2 overflow-y-auto rounded-lg border bg-muted/40 p-2">
                          {valorAtivoDocumentos(entradaAtiva).map((doc) => (
                            <div
                              key={doc.id}
                              className={cn(
                                'flex flex-wrap items-center gap-2 rounded-md border bg-background px-3 py-2 transition-colors',
                                documentoPreview?.id === doc.id &&
                                  'border-primary/60 ring-1 ring-primary/30'
                              )}
                            >
                              <span className="flex min-w-0 items-center gap-2 text-sm font-medium">
                                {documentoIcone[doc.tipo]}
                                <span className="truncate">{doc.nome}</span>
                                <span className="text-xs font-normal text-muted-foreground">
                                  {formatarBytes(doc.tamanho)}
                                </span>
                              </span>
                              <div className="ml-auto flex items-center gap-1">
                                <NotaEstrelas
                                  valor={doc.nota}
                                  onChange={(n) => alterarNotaDocumento(doc.id, n)}
                                />
                                <Button
                                  variant="ghost"
                                  size="sm"
                                  onClick={() =>
                                    setDocumentoPreview(
                                      documentoPreview?.id === doc.id ? null : doc
                                    )
                                  }
                                >
                                  <Eye className="mr-2 h-4 w-4" />
                                  {documentoPreview?.id === doc.id ? 'Ocultar' : 'Ver'}
                                </Button>
                                <Button
                                  variant="ghost"
                                  size="icon"
                                  className="text-destructive/60 hover:bg-destructive/10 hover:text-destructive"
                                  onClick={() => removerDocumento(doc.id)}
                                  title={`Remover ${doc.nome}`}
                                >
                                  <Trash2 className="h-4 w-4" />
                                  <span className="sr-only">Remover documento {doc.nome}</span>
                                </Button>
                              </div>
                            </div>
                          ))}
                        </div>
                      ) : (
                        <div className="flex h-[120px] items-center justify-center rounded-lg border border-dashed text-xs text-muted-foreground">
                          Nenhum documento enviado.
                        </div>
                      )}

                      <div className="flex flex-col gap-2">
                        <input
                          type="file"
                          accept=".png,.svg,.mp4,.html"
                          multiple
                          onChange={handleUploadDocumentos}
                          disabled={isUploadingDocs}
                          className="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm ring-offset-background file:border-0 file:bg-transparent file:text-sm file:font-medium placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50"
                        />
                        {isUploadingDocs && (
                          <p className="text-xs text-muted-foreground animate-pulse">
                            Enviando documento(s)...
                          </p>
                        )}
                      </div>
                    </div>

                  </div>
                </div>

                {/* Prévia do documento — abaixo dos documentos da postagem e antes da nota */}
                <div className="space-y-2">
                  {documentoPreview ? (
                    <DocumentoPreview
                      doc={documentoPreview}
                      proporcao={proporcaoDoFormato(valorAtivo(entradaAtiva, 'formato'))}
                    />
                  ) : (
                    <div className="flex h-[200px] items-center justify-center rounded-lg border border-dashed text-xs text-muted-foreground">
                      Selecione um documento para visualizar.
                    </div>
                  )}
                </div>

                <div className="space-y-2">
                  <Label className="flex items-center gap-2">
                    <Star className="h-4 w-4" />
                    Nota da postagem
                  </Label>
                  <NotaEstrelas
                    valor={valorAtivoNota(entradaAtiva)}
                    onChange={alterarNota}
                  />
                  <p className="text-[11px] text-muted-foreground">
                    Avaliação geral do post, de 1 a 5.
                  </p>
                </div>
              </div>
          )}

          <DialogFooter className="gap-2">
            <Button variant="outline" onClick={() => setEntradaAtiva(null)}>
              Fechar
            </Button>
            <Button
              onClick={handleSalvar}
              disabled={isPending || alteracoesPendentes.length === 0}
            >
              <Save className="mr-2 h-4 w-4" />
              {isPending ? 'Salvando...' : 'Salvar alterações'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog
        open={!!confirmandoExclusao}
        onOpenChange={(open) => !open && setConfirmandoExclusao(null)}
      >
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-destructive">
              <AlertTriangle className="h-5 w-5" />
              Excluir postagem?
            </DialogTitle>
          </DialogHeader>
          {(() => {
            const alvo = entradas.find((e) => e.id === confirmandoExclusao)
            if (!alvo) return null
            return (
              <div className="space-y-3 py-2 text-sm">
                <p>
                  Você está prestes a excluir a postagem{' '}
                  <span className="font-semibold">#{alvo.numero}</span>
                  {alvo.tema ? (
                    <span>
                      {' '}
                      “<span className="font-semibold">{alvo.tema}</span>”
                    </span>
                  ) : (
                    ' (sem tema)'
                  )}
                  .
                </p>
                <div className="rounded-md border border-destructive/30 bg-destructive/5 p-3 text-xs text-destructive space-y-1">
                  <p className="font-semibold">Esta ação não pode ser desfeita.</p>
                  <p>
                    Serão removidos: a postagem, todas as imagens dela no Storage,
                    o histórico de alterações e as notificações associadas.
                  </p>
                </div>
              </div>
            )
          })()}
          <DialogFooter className="gap-2">
            <Button
              variant="outline"
              onClick={() => setConfirmandoExclusao(null)}
              disabled={isPending}
            >
              Cancelar
            </Button>
            <Button
              variant="destructive"
              disabled={isPending}
              onClick={() => {
                if (!confirmandoExclusao) return
                const idAlvo = confirmandoExclusao
                startTransition(async () => {
                  const res = await excluirEntrada(idAlvo)
                  if ('error' in res) {
                    toast.error(res.error)
                  } else {
                    const num = entradas.find((e) => e.id === idAlvo)?.numero
                    toast.success(`Postagem #${num} excluída.`)
                    router.refresh()
                  }
                  setConfirmandoExclusao(null)
                })
              }}
            >
              <Trash2 className="mr-2 h-4 w-4" />
              {isPending ? 'Excluindo...' : 'Excluir definitivamente'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}

function ImagensCell({
  imagens,
  comAlteracao = false,
}: {
  imagens: string[] | null | undefined
  comAlteracao?: boolean
}) {
  const [imgError, setImgError] = useState(false)

  const lista = useMemo(
    () =>
      Array.isArray(imagens)
        ? imagens.filter((u): u is string => typeof u === 'string' && u.length > 0)
        : [],
    [imagens]
  )

  const total = lista.length
  const capa = lista[0]
  const [capaAnterior, setCapaAnterior] = useState(capa)
  if (capaAnterior !== capa) {
    setCapaAnterior(capa)
    setImgError(false)
  }

  const mostrarImagem = total > 0 && !!capa && !imgError

  return (
    <div className="flex items-center gap-2">
      <div className="relative h-8 w-8 shrink-0">
        {mostrarImagem ? (
          <img
            src={capa}
            alt={`Capa da postagem (${total} ${total === 1 ? 'imagem' : 'imagens'})`}
            className="h-8 w-8 rounded object-cover border bg-muted"
            loading="lazy"
            onError={() => setImgError(true)}
          />
        ) : (
          <div
            className="flex h-8 w-8 items-center justify-center rounded border border-dashed bg-muted/40 text-muted-foreground/50"
            title={total > 0 ? 'Imagem indisponível' : 'Sem imagens'}
          >
            <ImageOff className="h-4 w-4" aria-hidden="true" />
          </div>
        )}
      </div>
      <span
        className={`text-xs font-medium tabular-nums ${
          total === 0 ? 'text-muted-foreground/50' : 'text-foreground'
        }`}
        aria-label={`${total} ${total === 1 ? 'imagem' : 'imagens'}`}
      >
        {total}
      </span>
      {comAlteracao && (
        <span
          className="inline-block h-1.5 w-1.5 shrink-0 rounded-full bg-amber-500"
          title="Alteração não salva"
          aria-label="Alteração não salva"
        />
      )}
    </div>
  )
}

function DialogImage({
  url,
  index,
  onRemove,
}: {
  url: string
  index: number
  onRemove: () => void
}) {
  const [error, setError] = useState(false)

  return (
    <div className="group relative aspect-square w-[540px] max-w-full shrink-0 overflow-hidden rounded-md border bg-background">
      {error ? (
        <div className="flex h-full w-full flex-col items-center justify-center gap-1 bg-muted/40 p-2 text-muted-foreground/60">
          <ImageOff className="h-5 w-5" aria-hidden="true" />
          <span className="text-[10px] text-center leading-tight">Indisponível</span>
        </div>
      ) : (
        <img
          src={url}
          alt={`Imagem ${index + 1}`}
          className="h-full w-full object-cover"
          onError={() => setError(true)}
        />
      )}
      <button
        type="button"
        onClick={onRemove}
        className="absolute inset-0 flex items-center justify-center bg-black/55 text-xs font-medium text-white opacity-0 transition-opacity group-hover:opacity-100 group-focus-within:opacity-100 focus-visible:opacity-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/60"
      >
        Remover
      </button>
      <span className="absolute top-1 left-1 rounded-full bg-black/60 px-1.5 py-0.5 text-[10px] font-bold text-white">
        {index + 1}
      </span>
    </div>
  )
}

/**
 * Nota de 1 a 5. Clicar na mesma estrela de novo limpa a nota.
 */
function NotaEstrelas({
  valor,
  onChange,
}: {
  valor: number | null
  onChange: (nota: number | null) => void
}) {
  return (
    <div className="flex items-center gap-0.5" role="group" aria-label="Nota de 1 a 5">
      {[1, 2, 3, 4, 5].map((n) => (
        <button
          key={n}
          type="button"
          onClick={() => onChange(valor === n ? null : n)}
          title={`${n} de 5`}
          aria-label={`Dar nota ${n} de 5`}
          className="rounded p-0.5 transition-colors hover:bg-muted"
        >
          <Star
            className={cn(
              'h-4 w-4',
              valor && n <= valor
                ? 'fill-amber-400 text-amber-400'
                : 'text-muted-foreground/40'
            )}
          />
        </button>
      ))}
      <span className="ml-1.5 text-xs tabular-nums text-muted-foreground">
        {valor ? `${valor}/5` : 'sem nota'}
      </span>
    </div>
  )
}

/**
 * Prévia do documento enviado pelo admin.
 *
 * - png/svg: renderizado como imagem (SVG em <img> não executa script)
 * - mp4: player nativo
 * - html: mini navegador (componente `MiniBrowser`) — barra de URL, reload,
 *   zoom e toggle desktop/mobile. Scripts são executados para que o HTML
 *   apareça como no navegador real.
 *
 * A arte é exibida na proporção real da plataforma (4:5 para post/carrossel,
 * 9:16 para reel/stories) e em escala 1:1 — sem distorcer e sem reduzir.
 * A altura é limitada para caber na tela, com rolagem no excedente.
 */
function DocumentoPreview({ doc, proporcao }: { doc: DocumentoPost; proporcao: ProporcaoFormato | null }) {
  // Altura maxima da arte visivel sem rolagem (o zoom multiplica por cima).
  const ALTURA_MAXIMA = 560
  const NIVEIS_ZOOM = [50, 75, 100, 125] as const

  const [zoom, setZoom] = useState(100)

  const larguraReal = proporcao?.largura ?? 1080
  const alturaReal = proporcao?.altura ?? 1350

  // Escala base: a arte inteira cabe na altura maxima, nunca ampliada acima
  // de 1:1. O zoom do usuario multiplica por cima (50%-125%).
  const escalaBase = Math.min(1, ALTURA_MAXIMA / alturaReal)
  const escalaTotal = escalaBase * (zoom / 100)

  const larguraExibida = Math.round(larguraReal * escalaTotal)
  const alturaExibida = Math.round(alturaReal * escalaTotal)

  const indiceZoom = NIVEIS_ZOOM.indexOf(zoom as (typeof NIVEIS_ZOOM)[number])
  const mudarZoom = (direcao: -1 | 1) => {
    const novo = indiceZoom + direcao
    if (novo >= 0 && novo < NIVEIS_ZOOM.length) setZoom(NIVEIS_ZOOM[novo])
  }

  return (
    <div className="rounded-lg border bg-background p-3">
      <div className="mb-2 flex flex-wrap items-center gap-2">
        <p className="flex items-center gap-2 text-xs font-medium text-muted-foreground">
          {documentoIcone[doc.tipo]}
          Prévia de {doc.nome}
        </p>

        {/* Zoom: a arte cresce/diminui; a area rola quando maior que o maximo */}
        <div className="ml-auto flex items-center gap-0.5">
          <button
            type="button"
            onClick={() => mudarZoom(-1)}
            disabled={indiceZoom <= 0}
            title="Diminuir zoom"
            aria-label="Diminuir zoom da prévia"
            className="inline-flex size-7 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-foreground/10 hover:text-foreground disabled:pointer-events-none disabled:opacity-40"
          >
            <ZoomOut className="size-3.5" />
          </button>
          <span className="w-10 text-center font-mono text-[11px] tabular-nums text-muted-foreground">
            {zoom}%
          </span>
          <button
            type="button"
            onClick={() => mudarZoom(1)}
            disabled={indiceZoom >= NIVEIS_ZOOM.length - 1}
            title="Aumentar zoom"
            aria-label="Aumentar zoom da prévia"
            className="inline-flex size-7 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-foreground/10 hover:text-foreground disabled:pointer-events-none disabled:opacity-40"
          >
            <ZoomIn className="size-3.5" />
          </button>
        </div>
      </div>

      {doc.tipo === 'html' ? (
        <MiniBrowser src={doc.url} nome={doc.nome} proporcao={proporcao} />
      ) : (
        <>
          {/* Area da arte: fundo neutro; rola quando o zoom excede o maximo. */}
          <div className="flex max-h-[560px] justify-center overflow-auto rounded border bg-muted/40 p-2">
            {doc.tipo === 'mp4' ? (
              <video
                src={doc.url}
                controls
                className="rounded bg-black"
                style={{ width: larguraExibida, height: alturaExibida }}
              />
            ) : (
              <img
                src={doc.url}
                alt={`Prévia de ${doc.nome}`}
                className="rounded bg-white object-contain"
                style={{ width: larguraExibida, height: alturaExibida }}
              />
            )}
          </div>

          {/* Rotulo do formato: deixa claro em que proporcao a arte sera publicada. */}
          {proporcao && (
            <p className="mt-2 text-[11px] text-muted-foreground">
              {proporcao.rotulo} · exibido em {larguraExibida}x{alturaExibida}px (
              {Math.round(escalaTotal * 100)}% do tamanho real)
            </p>
          )}
        </>
      )}

      <a
        href={doc.url}
        target="_blank"
        rel="noreferrer"
        className="mt-2 inline-flex items-center gap-1 text-xs font-medium text-primary underline-offset-4 hover:underline"
      >
        <ExternalLink className="h-3 w-3" />
        Abrir arquivo original
      </a>
    </div>
  )
}
