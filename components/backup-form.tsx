'use client'

import { useEffect, useRef, useState, useTransition } from 'react'
import { toast } from 'sonner'
import {
  Download,
  AlertTriangle,
  Loader2,
  Calendar,
  Hash,
  TrendingUp,
  Wand2,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import {
  obterPreviewBackup,
  type ClienteEstatisticas,
  type PreviewBackup,
} from '@/app/actions/admin'
import { formatarDataPtBr } from '@/lib/utils-backup'

type Cliente = { id: string; nome: string }

const STATUS_LABELS: Record<string, string> = {
  planejado: 'Planejadas',
  aguardando_aprovacao: 'Aguardando aprovação',
  modificacoes_pedidas: 'Modificações pedidas',
  aprovado: 'Aprovadas',
  publicado: 'Publicadas',
}

// Aceita vários formatos e devolve YYYY-MM-DD. Retorna null se não conseguir.
function normalizarData(s: string): string | null {
  if (!s) return null
  const trimmed = s.trim()
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return trimmed
  const iso = trimmed.match(/^(\d{4}-\d{2}-\d{2})T/)
  if (iso) return iso[1]
  const br = trimmed.match(/^(\d{2})\/(\d{2})\/(\d{4})$/)
  if (br) return `${br[3]}-${br[2]}-${br[1]}`
  const d = new Date(trimmed)
  if (!Number.isNaN(d.getTime())) {
    return d.toISOString().slice(0, 10)
  }
  return null
}

// Auto-formata a digitação para DD/MM/AAAA enquanto o usuário digita.
function formatarEntradaData(s: string): string {
  if (/^\d{2}\/\d{2}\/\d{4}$/.test(s)) return s
  const digits = s.replace(/\D/g, '').slice(0, 8)
  if (digits.length === 0) return ''
  if (digits.length <= 2) return digits
  if (digits.length <= 4) return `${digits.slice(0, 2)}/${digits.slice(2)}`
  return `${digits.slice(0, 2)}/${digits.slice(2, 4)}/${digits.slice(4)}`
}

function isoParaBr(iso: string): string {
  const m = iso.match(/^(\d{4})-(\d{2})-(\d{2})$/)
  if (m) return `${m[3]}/${m[2]}/${m[1]}`
  return iso
}

export function BackupForm({
  clientes,
  estatisticas,
}: {
  clientes: Cliente[]
  estatisticas: ClienteEstatisticas[]
}) {
  const [clienteId, setClienteId] = useState<string>('')
  const [inicio, setInicio] = useState<string>('')
  const [fim, setFim] = useState<string>('')
  const [confirmOpen, setConfirmOpen] = useState(false)
  const [isPending, startTransition] = useTransition()
  const [preview, setPreview] = useState<{ key: string; data: PreviewBackup } | null>(null)
  const [isPreviewLoading, startPreviewTransition] = useTransition()
  const requestRef = useRef(0)

  const clienteSelecionado = clientes.find((c) => c.id === clienteId)
  const selectedLabel = clienteSelecionado?.nome || ''
  const statsCliente = estatisticas.find((e) => e.id === clienteId) || null

  const inicioNorm = normalizarData(inicio)
  const fimNorm = normalizarData(fim)

  const erros = {
    cliente: !clienteId ? 'Selecione um cliente' : null,
    inicio: !inicio
      ? 'Informe a data início'
      : !inicioNorm
        ? `Data inválida (recebido: "${inicio}")`
        : null,
    fim: !fim
      ? 'Informe a data fim'
      : !fimNorm
        ? `Data inválida (recebido: "${fim}")`
        : inicioNorm && fimNorm && fimNorm < inicioNorm
          ? 'Data fim deve ser ≥ data início'
          : null,
  }

  const formValido = !erros.cliente && !erros.inicio && !erros.fim
  const datasValidas = !erros.inicio && !erros.fim && !!inicioNorm && !!fimNorm

  useEffect(() => {
    if (!clienteId || !datasValidas) {
      return
    }
    const myReq = ++requestRef.current
    const key = `${clienteId}|${inicioNorm}|${fimNorm}`
    const timer = setTimeout(() => {
      startPreviewTransition(async () => {
        try {
          const result = await obterPreviewBackup(clienteId, inicioNorm!, fimNorm!)
          if (requestRef.current === myReq) {
            setPreview({ key, data: result })
          }
        } catch {
          /* silencioso: preview é só indicativo */
        }
      })
    }, 300)
    return () => clearTimeout(timer)
  }, [clienteId, inicioNorm, fimNorm, datasValidas])

  const previewKey = `${clienteId}|${inicioNorm}|${fimNorm}`
  const visiblePreview = preview?.key === previewKey ? preview.data : null

  function usarPeriodoCompleto() {
    if (!statsCliente?.dataMaisAntiga || !statsCliente?.dataMaisRecente) return
    setInicio(isoParaBr(statsCliente.dataMaisAntiga))
    setFim(isoParaBr(statsCliente.dataMaisRecente))
  }

  function abrirConfirmacao(e: React.FormEvent) {
    e.preventDefault()
    if (!formValido) {
      const faltando = [erros.cliente, erros.inicio, erros.fim].filter(Boolean)
      toast.error(faltando.join(' • '))
      return
    }
    setConfirmOpen(true)
  }

  function handleConfirm() {
    if (!formValido) return
    if (!inicioNorm || !fimNorm) return
    setConfirmOpen(false)

    startTransition(async () => {
      try {
        const res = await fetch('/api/backup/pdf', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ clienteId, inicio: inicioNorm, fim: fimNorm }),
        })

        if (!res.ok) {
          let msg = `Erro ${res.status}`
          try {
            const data = await res.json()
            if (data?.error) msg = data.error
          } catch {
            /* ignore */
          }
          toast.error(msg)
          return
        }

        const contentDisposition = res.headers.get('Content-Disposition') || ''
        const matchUtf8 = contentDisposition.match(/filename\*=UTF-8''([^;]+)/)
        const matchSimple = contentDisposition.match(/filename="?([^";]+)"?/)
        const filename = matchUtf8
          ? decodeURIComponent(matchUtf8[1])
          : matchSimple?.[1] || 'backup.pdf'

        const statsHeader = res.headers.get('X-Backup-Stats')
        let stats: { entradasRemovidas: number; alteracoesRemovidas: number; tamanhoZip?: number } | null = null
        if (statsHeader) {
          try {
            stats = JSON.parse(statsHeader)
          } catch {
            /* ignore */
          }
        }

        const blob = await res.blob()
        const url = URL.createObjectURL(blob)
        const a = document.createElement('a')
        a.href = url
        a.download = filename
        document.body.appendChild(a)
        a.click()
        document.body.removeChild(a)
        URL.revokeObjectURL(url)

        if (stats) {
          const tamanhoMb = stats.tamanhoZip
            ? ` · ${(stats.tamanhoZip / (1024 * 1024)).toFixed(1)} MB`
            : ''
          toast.success(
            `Backup gerado! ${stats.entradasRemovidas} entrada(s) e ${stats.alteracoesRemovidas} alteração(ões) removidas. ZIP com PDF + JSON + imagens${tamanhoMb}.`
          )
        } else {
          toast.success('Backup gerado! ZIP com PDF + JSON + imagens.')
        }

        setInicio('')
        setFim('')
        setPreview(null)
        requestRef.current++
      } catch (err) {
        toast.error('Erro inesperado: ' + (err instanceof Error ? err.message : String(err)))
      }
    })
  }

  return (
    <>
      <form onSubmit={abrirConfirmacao} className="space-y-4">
        <div className="space-y-2">
          <Label htmlFor="cliente">Cliente</Label>
          <Select value={clienteId} onValueChange={(v) => v && setClienteId(v)}>
            <SelectTrigger id="cliente" className="w-full">
              <SelectValue placeholder="Selecione um cliente">
                {selectedLabel}
              </SelectValue>
            </SelectTrigger>
            <SelectContent>
              {clientes.length === 0 ? (
                <SelectItem value="__none__" disabled>
                  Nenhum cliente cadastrado
                </SelectItem>
              ) : (
                clientes.map((c) => (
                  <SelectItem key={c.id} value={c.id}>
                    {c.nome}
                    {(() => {
                      const s = estatisticas.find((e) => e.id === c.id)
                      if (!s) return null
                      return (
                        <span className="text-muted-foreground">
                          {' '}· {s.totalEntradas} entr.
                        </span>
                      )
                    })()}
                  </SelectItem>
                ))
              )}
            </SelectContent>
          </Select>
          {erros.cliente && (
            <p className="text-xs text-destructive">{erros.cliente}</p>
          )}
        </div>

        {statsCliente && (
          <div className="rounded-lg border bg-muted/30 p-3 text-sm space-y-1.5">
            <div className="flex items-center gap-2 text-muted-foreground">
              <Hash className="h-3.5 w-3.5" />
              <span>
                <strong className="text-foreground">{statsCliente.totalEntradas}</strong>{' '}
                {statsCliente.totalEntradas === 1 ? 'entrada cadastrada' : 'entradas cadastradas'}{' '}
                no total
              </span>
            </div>
            {statsCliente.dataMaisAntiga && statsCliente.dataMaisRecente && (
              <div className="flex items-center gap-2 text-muted-foreground">
                <Calendar className="h-3.5 w-3.5" />
                <span>
                  Período de dados:{' '}
                  <strong className="text-foreground">
                    {formatarDataPtBr(statsCliente.dataMaisAntiga)}
                  </strong>{' '}
                  até{' '}
                  <strong className="text-foreground">
                    {formatarDataPtBr(statsCliente.dataMaisRecente)}
                  </strong>
                </span>
              </div>
            )}
            {statsCliente.dataMaisAntiga && statsCliente.dataMaisRecente && (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={usarPeriodoCompleto}
                className="h-7 px-2 text-xs -ml-1"
              >
                <Wand2 className="h-3 w-3 mr-1.5" />
                Usar todo o período
              </Button>
            )}
          </div>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div className="space-y-2">
            <Label htmlFor="inicio">Data início</Label>
            <Input
              id="inicio"
              type="text"
              inputMode="numeric"
              placeholder="DD/MM/AAAA"
              maxLength={10}
              value={inicio}
              onValueChange={(v) => setInicio(formatarEntradaData(v))}
              aria-invalid={!!erros.inicio}
              required
            />
            {erros.inicio && (
              <p className="text-xs text-destructive">{erros.inicio}</p>
            )}
          </div>
          <div className="space-y-2">
            <Label htmlFor="fim">Data fim</Label>
            <Input
              id="fim"
              type="text"
              inputMode="numeric"
              placeholder="DD/MM/AAAA"
              maxLength={10}
              value={fim}
              onValueChange={(v) => setFim(formatarEntradaData(v))}
              aria-invalid={!!erros.fim}
              required
            />
            {erros.fim && (
              <p className="text-xs text-destructive">{erros.fim}</p>
            )}
          </div>
        </div>

        {clienteId && datasValidas && (
          <div className="rounded-lg border bg-muted/30 p-3 text-sm space-y-2">
            <div className="flex items-center gap-2 text-muted-foreground">
              <TrendingUp className="h-3.5 w-3.5" />
              <span className="font-medium text-foreground">Preview do intervalo</span>
              {isPreviewLoading && <Loader2 className="h-3 w-3 animate-spin ml-auto" />}
            </div>
            {visiblePreview ? (
              <>
                <div className="grid grid-cols-2 gap-2 text-xs">
                  <div className="rounded border bg-background p-2">
                    <p className="text-muted-foreground">Entradas</p>
                    <p className="text-lg font-semibold">{visiblePreview.totalEntradas}</p>
                  </div>
                  <div className="rounded border bg-background p-2">
                    <p className="text-muted-foreground">Alterações</p>
                    <p className="text-lg font-semibold">{visiblePreview.totalAlteracoes}</p>
                  </div>
                </div>
                {Object.keys(visiblePreview.porStatus).length > 0 && (
                  <div className="flex flex-wrap gap-2 text-xs">
                    {Object.entries(visiblePreview.porStatus).map(([status, qty]) => (
                      <span
                        key={status}
                        className="rounded-full border bg-background px-2 py-0.5"
                      >
                        {STATUS_LABELS[status] || status}: {qty}
                      </span>
                    ))}
                  </div>
                )}
                {visiblePreview.totalEntradas === 0 && (
                  <p className="text-xs text-muted-foreground italic">
                    Nenhuma entrada no intervalo selecionado.
                  </p>
                )}
              </>
            ) : (
              !isPreviewLoading && (
                <p className="text-xs text-muted-foreground italic">Sem dados no intervalo.</p>
              )
            )}
          </div>
        )}

        <div className="rounded-lg border border-amber-500/30 bg-amber-500/5 p-3 text-sm text-amber-700 dark:text-amber-400 flex gap-2">
          <AlertTriangle className="h-4 w-4 mt-0.5 shrink-0" />
          <p>
            O backup gera um PDF pesquisável e <strong>remove permanentemente</strong> as postagens
            e edições do intervalo do banco de dados. Após o download, a operação não pode ser
            desfeita.
          </p>
        </div>

        <Button type="submit" disabled={isPending} className="w-full sm:w-auto">
          {isPending ? (
            <>
              <Loader2 className="h-4 w-4 mr-2 animate-spin" />
              Gerando backup…
            </>
          ) : (
            <>
              <Download className="h-4 w-4 mr-2" />
              Gerar e baixar backup
            </>
          )}
        </Button>
      </form>

      <Dialog open={confirmOpen} onOpenChange={setConfirmOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <AlertTriangle className="h-5 w-5 text-destructive" />
              Confirmar backup
            </DialogTitle>
            <DialogDescription>
              Esta ação vai gerar o PDF e <strong>apagar permanentemente</strong> os dados do
              intervalo selecionado.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-2 text-sm">
            <p>
              <strong>Cliente:</strong> {clienteSelecionado?.nome || '-'}
            </p>
            <p>
              <strong>Período:</strong> {formatarDataPtBr(inicioNorm!) || '-'} até{' '}
              {formatarDataPtBr(fimNorm!) || '-'}
            </p>
            {visiblePreview && visiblePreview.totalEntradas > 0 && (
              <p className="rounded border bg-muted/50 p-2 text-foreground">
                <strong>{visiblePreview.totalEntradas}</strong> entrada(s) e{' '}
                <strong>{visiblePreview.totalAlteracoes}</strong> alteração(ões) serão removidas.
              </p>
            )}
            <p className="text-muted-foreground pt-2 border-t">
              O PDF será baixado automaticamente. Certifique-se de guardá-lo em local seguro
              antes de continuar, pois os dados serão removidos do banco.
            </p>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setConfirmOpen(false)} disabled={isPending}>
              Cancelar
            </Button>
            <Button variant="destructive" onClick={handleConfirm} disabled={isPending}>
              {isPending ? (
                <>
                  <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                  Gerando…
                </>
              ) : (
                'Confirmar e baixar'
              )}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  )
}
