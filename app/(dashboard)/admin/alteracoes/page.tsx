import {
  listarAlteracoesPaginadas,
  listarEventosPaginados,
  type AlteracaoComDetalhes,
  type EventoComDetalhes,
} from '@/app/actions/admin'
import { ProcessarNotificacoes } from '@/components/processar-notificacoes'
import { Pagination } from '@/components/pagination'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import { Badge } from '@/components/ui/badge'
import { FileDown, History, Database, Download, FileSpreadsheet, UserPlus, UserMinus, Calendar, Building2, Upload, Send, ThumbsUp, MessageSquare, CheckCircle2, Workflow } from 'lucide-react'

const PAGE_SIZE = 20

type PageProps = {
  searchParams: Promise<{ page?: string | string[] }>
}

function paginaValida(raw: string | string[] | undefined): number {
  const valor = Array.isArray(raw) ? raw[0] : raw
  const n = Number.parseInt(valor ?? '1', 10)
  return Number.isFinite(n) && n >= 1 ? n : 1
}

type ItemTimeline =
  | { tipo: 'alteracao'; criado_em: string; dado: AlteracaoComDetalhes }
  | { tipo: 'evento'; criado_em: string; dado: EventoComDetalhes }

const TIPO_EVENTO_LABELS: Record<string, { label: string; icon: typeof History; color: string }> = {
  backup_gerado: { label: 'Backup', icon: FileDown, color: 'bg-cyan-100 text-cyan-800 border-cyan-300' },
  export_completo: { label: 'Export completo', icon: Database, color: 'bg-indigo-100 text-indigo-800 border-indigo-300' },
  importar_backup: { label: 'Importação', icon: Upload, color: 'bg-purple-100 text-purple-800 border-purple-300' },
  cliente_criado: { label: 'Cliente criado', icon: Building2, color: 'bg-emerald-100 text-emerald-800 border-emerald-300' },
  cliente_excluido: { label: 'Cliente excluído', icon: Building2, color: 'bg-red-100 text-red-800 border-red-300' },
  usuario_criado: { label: 'Usuário criado', icon: UserPlus, color: 'bg-emerald-100 text-emerald-800 border-emerald-300' },
  usuario_excluido: { label: 'Usuário excluído', icon: UserMinus, color: 'bg-red-100 text-red-800 border-red-300' },
  importar_xlsx: { label: 'Importação XLSX', icon: FileSpreadsheet, color: 'bg-blue-100 text-blue-800 border-blue-300' },
  entrada_reagendada: { label: 'Reagendamento', icon: Calendar, color: 'bg-amber-100 text-amber-800 border-amber-300' },
  entrada_enviada_aprovacao: { label: 'Enviada p/ aprovação', icon: Send, color: 'bg-amber-100 text-amber-800 border-amber-300' },
  entrada_aprovada: { label: 'Aprovada pelo cliente', icon: ThumbsUp, color: 'bg-sky-100 text-sky-800 border-sky-300' },
  entrada_modificacoes_pedidas: { label: 'Alteração pedida', icon: MessageSquare, color: 'bg-orange-100 text-orange-800 border-orange-300' },
  entrada_publicada: { label: 'Publicada', icon: CheckCircle2, color: 'bg-emerald-100 text-emerald-800 border-emerald-300' },
  entrada_status_alterado: { label: 'Status alterado', icon: Workflow, color: 'bg-slate-100 text-slate-800 border-slate-300' },
  calendario_excluido: { label: 'Calendário excluído', icon: Calendar, color: 'bg-red-100 text-red-800 border-red-300' },
  entrada_excluida: { label: 'Postagem excluída', icon: FileSpreadsheet, color: 'bg-red-100 text-red-800 border-red-300' },
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

export default async function AlteracoesPage({ searchParams }: PageProps) {
  const { page: pageParam } = await searchParams
  const page = paginaValida(pageParam)

  const [altResp, evtResp] = await Promise.all([
    listarAlteracoesPaginadas(page, PAGE_SIZE),
    listarEventosPaginados(page, PAGE_SIZE),
  ])

  const totalCount = altResp.totalCount + evtResp.totalCount
  const totalPages = Math.max(altResp.totalPages, evtResp.totalPages)

  const itens: ItemTimeline[] = [
    ...altResp.data.map<ItemTimeline>((a) => ({ tipo: 'alteracao', criado_em: a.criado_em, dado: a })),
    ...evtResp.data.map<ItemTimeline>((e) => ({ tipo: 'evento', criado_em: e.criado_em, dado: e })),
  ].sort((a, b) => (a.criado_em < b.criado_em ? 1 : -1))

  const primeiroDaPagina = totalCount === 0 ? 0 : (page - 1) * PAGE_SIZE + 1
  const ultimoDaPagina = Math.min(page * PAGE_SIZE, totalCount)

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-3xl font-bold tracking-tight text-foreground">Histórico</h1>
          <p className="text-muted-foreground">
            Alterações de postagens e ações administrativas (backups, importações, etc.).
          </p>
        </div>
        <ProcessarNotificacoes />
      </div>

      <div className="rounded-xl border bg-card shadow-sm overflow-hidden">
        <div className="overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="w-[140px]">Data</TableHead>
                <TableHead className="w-[140px]">Tipo</TableHead>
                <TableHead>Cliente</TableHead>
                <TableHead>Usuário</TableHead>
                <TableHead>Detalhes</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {itens.length === 0 && (
                <TableRow>
                  <TableCell colSpan={5} className="text-center text-muted-foreground py-8">
                    Nenhum registro no histórico.
                  </TableCell>
                </TableRow>
              )}

              {itens.map((item) => {
                if (item.tipo === 'alteracao') {
                  const a = item.dado
                  return (
                    <TableRow key={`alt-${a.id}`}>
                      <TableCell className="text-xs text-muted-foreground whitespace-nowrap">
                        {new Date(a.criado_em).toLocaleString('pt-BR')}
                      </TableCell>
                      <TableCell>
                        <Badge variant="outline" className="bg-violet-50 text-violet-800 border-violet-200">
                          <History className="h-3 w-3 mr-1" />
                          Alteração
                        </Badge>
                      </TableCell>
                      <TableCell className="text-sm">
                        {a.usuarios?.clientes?.nome || <span className="text-muted-foreground">—</span>}
                      </TableCell>
                      <TableCell className="text-sm">
                        {a.usuarios?.nome || <span className="text-muted-foreground">—</span>}
                      </TableCell>
                      <TableCell className="text-sm">
                        <div className="font-medium">
                          #{a.entradas?.numero} — {a.entradas?.tema || <span className="text-muted-foreground italic">(sem tema)</span>}
                        </div>
                        <div className="flex flex-wrap gap-1 mt-1">
                          {Object.keys(a.diff).map((campo) => (
                            <Badge key={campo} variant="outline" className="text-[10px] py-0">
                              {campo}
                            </Badge>
                          ))}
                        </div>
                      </TableCell>
                    </TableRow>
                  )
                }

                const e = item.dado
                const cfg = TIPO_EVENTO_LABELS[e.tipo] || { label: e.tipo, icon: History, color: 'bg-gray-100 text-gray-800 border-gray-300' }
                const Icon = cfg.icon
                const md = (e.metadata || {}) as Record<string, unknown>
                const clienteNome = (md.cliente_nome as string) || (md.cliente as string) || null
                const zipSize = typeof md.total_anexos_pdf === 'number' ? null : (md.tamanho_zip as number) ?? null

                return (
                  <TableRow key={`evt-${e.id}`}>
                    <TableCell className="text-xs text-muted-foreground whitespace-nowrap">
                      {new Date(e.criado_em).toLocaleString('pt-BR')}
                    </TableCell>
                    <TableCell>
                      <Badge variant="outline" className={cfg.color}>
                        <Icon className="h-3 w-3 mr-1" />
                        {cfg.label}
                      </Badge>
                    </TableCell>
                    <TableCell className="text-sm">
                      {clienteNome || <span className="text-muted-foreground">—</span>}
                    </TableCell>
                    <TableCell className="text-sm">
                      {e.usuarios?.nome || <span className="text-muted-foreground">—</span>}
                    </TableCell>
                    <TableCell className="text-sm">
                      <div className="font-medium">{e.descricao}</div>
                      {e.tipo === 'backup_gerado' && (
                        <div className="flex flex-wrap gap-2 mt-1.5 text-xs text-muted-foreground">
                          <span className="inline-flex items-center gap-1">
                            <Database className="h-3 w-3" />
                            {String(md.entradas_removidas ?? 0)} {Number(md.entradas_removidas) === 1 ? 'entrada removida' : 'entradas removidas'}
                            {' · '}
                            {String(md.alteracoes_removidas ?? 0)} {Number(md.alteracoes_removidas) === 1 ? 'alteração removida' : 'alterações removidas'}
                          </span>
                          {zipSize != null && (
                            <span className="inline-flex items-center gap-1 text-emerald-700">
                              <Download className="h-3 w-3" />
                              ZIP {formatBytes(zipSize)} gerado
                            </span>
                          )}
                          {Number(md.total_imagens_originais) > 0 && (
                            <span className="inline-flex items-center gap-1">
                              {String(md.total_imagens_originais)} imagens anexadas
                            </span>
                          )}
                        </div>
                      )}
                    </TableCell>
                  </TableRow>
                )
              })}
            </TableBody>
          </Table>
        </div>

        {totalCount > 0 && (
          <div className="flex flex-col sm:flex-row items-center justify-between gap-3 px-4 py-4 border-t">
            <p className="text-sm text-muted-foreground">
              Exibindo <span className="font-medium text-foreground">{primeiroDaPagina}</span>–
              <span className="font-medium text-foreground">{ultimoDaPagina}</span> de{' '}
              <span className="font-medium text-foreground">{totalCount}</span>{' '}
              {totalCount === 1 ? 'registro' : 'registros'}
            </p>
            <Pagination page={page} totalPages={totalPages} basePath="/admin/alteracoes" />
          </div>
        )}
      </div>
    </div>
  )
}
