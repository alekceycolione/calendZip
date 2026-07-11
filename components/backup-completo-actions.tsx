'use client'

import { useRef, useState, useTransition } from 'react'
import { toast } from 'sonner'
import { Download, Upload, Database, Loader2, AlertTriangle, CheckCircle2, XCircle } from 'lucide-react'
import JSZip from 'jszip'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { importarBancoCompleto, importarBancoCompletoZip } from '@/app/actions/admin'

type PreviewState = {
  filename: string
  jsonText: string
  imagens: Array<{ path: string; blob: Blob }>
  stats: {
    clientes: number
    usuarios: number
    calendarios: number
    entradas: number
    alteracoes: number
    eventos: number
    geradoEm: string
  }
}

export function BackupCompletoActions() {
  const [exportPending, startExportTransition] = useTransition()
  const [importPending, startImportTransition] = useTransition()
  const [preview, setPreview] = useState<PreviewState | null>(null)
  const [importResult, setImportResult] = useState<{
    inserted: Record<string, number>
    skipped: Record<string, number>
    errors: string[]
    imagensReUpadas: number
    imagensMantidas: number
  } | null>(null)
  const fileInputRef = useRef<HTMLInputElement>(null)

  function handleExport() {
    startExportTransition(async () => {
      try {
        const res = await fetch('/api/backup/full', { method: 'GET' })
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
        const cd = res.headers.get('Content-Disposition') || ''
        const match = cd.match(/filename="?([^";]+)"?/)
        const filename = match?.[1] || 'calendzip-banco-completo.zip'

        const blob = await res.blob()
        const url = URL.createObjectURL(blob)
        const a = document.createElement('a')
        a.href = url
        a.download = filename
        document.body.appendChild(a)
        a.click()
        document.body.removeChild(a)
        URL.revokeObjectURL(url)

        const sizeMb = (blob.size / (1024 * 1024)).toFixed(1)
        toast.success(`Export completo baixado! ${sizeMb} MB.`)
      } catch (err) {
        toast.error('Erro: ' + (err instanceof Error ? err.message : String(err)))
      }
    })
  }

  function handleFileSelect(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]
    if (!file) return
    e.target.value = ''

    const lower = file.name.toLowerCase()
    const isJson = lower.endsWith('.json')
    const isZip = lower.endsWith('.zip')

    if (!isJson && !isZip) {
      toast.error('Selecione um arquivo .json ou .zip gerado pelo export completo.')
      return
    }

    if (isJson) {
      const reader = new FileReader()
      reader.onload = () => {
        const text = reader.result as string
        let parsed: Record<string, unknown> | null = null
        try {
          parsed = JSON.parse(text)
        } catch (err) {
          toast.error('JSON inválido: ' + (err instanceof Error ? err.message : String(err)))
          return
        }
        if (!parsed || parsed.tipo !== 'calendZip-export-completo') {
          toast.error('Arquivo não é um export completo do calendZip.')
          return
        }
        buildPreview(file.name, text, [])
      }
      reader.onerror = () => toast.error('Erro ao ler o arquivo.')
      reader.readAsText(file)
    } else {
      const reader = new FileReader()
      reader.onload = async () => {
        try {
          const zip = await JSZip.loadAsync(reader.result as ArrayBuffer)
          const jsonEntry = Object.values(zip.files).find(
            (f) => !f.dir && f.name.endsWith('.json') && !f.name.includes('images/')
          )
          if (!jsonEntry) {
            toast.error('ZIP não contém o arquivo JSON do backup.')
            return
          }
          const jsonText = await jsonEntry.async('string')
          const parsed = JSON.parse(jsonText)
          if (!parsed || parsed.tipo !== 'calendZip-export-completo') {
            toast.error('JSON dentro do ZIP não é um export completo do calendZip.')
            return
          }
          const images: Array<{ path: string; blob: Blob }> = []
          for (const f of Object.values(zip.files)) {
            if (f.dir || !f.name.startsWith('images/')) continue
            const blob = await f.async('blob')
            const realPath = f.name.split('/').slice(1).join('/')
            images.push({ path: realPath, blob })
          }
          buildPreview(file.name, jsonText, images)
        } catch (err) {
          toast.error('Erro ao ler ZIP: ' + (err instanceof Error ? err.message : String(err)))
        }
      }
      reader.onerror = () => toast.error('Erro ao ler o arquivo.')
      reader.readAsArrayBuffer(file)
    }
  }

  function buildPreview(filename: string, jsonText: string, imagens: Array<{ path: string; blob: Blob }>) {
    const parsed = JSON.parse(jsonText)
    const arr = (k: string): number =>
      Array.isArray(parsed[k]) ? (parsed[k] as unknown[]).length : 0
    setPreview({
      filename,
      jsonText,
      imagens,
      stats: {
        clientes: arr('clientes'),
        usuarios: arr('usuarios'),
        calendarios: arr('calendarios'),
        entradas: arr('entradas'),
        alteracoes: arr('alteracoes'),
        eventos: arr('eventos'),
        geradoEm: typeof parsed.geradoEm === 'string' ? parsed.geradoEm : '',
      },
    })
  }

  function handleConfirmImport() {
    if (!preview) return
    startImportTransition(async () => {
      try {
        let result
        if (preview.imagens.length > 0) {
          const formData = new FormData()
          formData.append('json', preview.jsonText)
          for (const img of preview.imagens) {
            formData.append('images', img.blob, img.path)
          }
          result = await importarBancoCompletoZip(formData)
        } else {
          result = await importarBancoCompleto(preview.jsonText)
        }
        setImportResult({
          inserted: result.inserted,
          skipped: result.skipped,
          errors: result.errors,
          imagensReUpadas: result.imagensReUpadas,
          imagensMantidas: result.imagensMantidas,
        })
        if (result.ok) {
          const imgsMsg =
            result.imagensReUpadas > 0 ? ` · ${result.imagensReUpadas} imagens re-upadas` : ''
          toast.success(
            `Importação concluída! ${result.inserted.entradas} entradas, ${result.inserted.alteracoes} alterações${imgsMsg}.`
          )
        } else {
          toast.error(`Importação parcial: ${result.errors.length} erro(s).`)
        }
      } catch (err) {
        toast.error('Erro: ' + (err instanceof Error ? err.message : String(err)))
      }
    })
  }

  function closeAll() {
    setPreview(null)
    setImportResult(null)
  }

  return (
    <div className="rounded-xl border bg-card p-6 max-w-2xl">
      <div className="flex items-start gap-3 mb-4">
        <Database className="h-6 w-6 text-primary mt-0.5" />
        <div>
          <h2 className="text-lg font-semibold text-foreground">Backup completo do banco</h2>
          <p className="text-sm text-muted-foreground mt-1">
            Exporta ou importa <strong>todos</strong> os dados: clientes, usuários, calendários,
            entradas, alterações e eventos. Útil para migração de ambiente ou disaster recovery.
            <br />
            <span className="text-xs">
              Export não apaga nada. Import aceita <code>.json</code> ou <code>.zip</code>: no
              caso do ZIP, as imagens são <strong>re-upadas para o Storage</strong> e as URLs
              atualizadas antes do upsert no banco.
            </span>
          </p>
        </div>
      </div>

      <div className="flex flex-col sm:flex-row gap-3">
        <Button
          onClick={handleExport}
          disabled={exportPending}
          variant="default"
          className="flex-1"
        >
          {exportPending ? (
            <>
              <Loader2 className="h-4 w-4 mr-2 animate-spin" />
              Gerando ZIP...
            </>
          ) : (
            <>
              <Download className="h-4 w-4 mr-2" />
              Exportar tudo (JSON + imagens)
            </>
          )}
        </Button>

        <Button
          onClick={() => fileInputRef.current?.click()}
          disabled={importPending}
          variant="outline"
          className="flex-1"
        >
          <Upload className="h-4 w-4 mr-2" />
          Importar JSON
        </Button>

        <input
          ref={fileInputRef}
          type="file"
          accept=".json,.zip,application/json,application/zip"
          onChange={handleFileSelect}
          className="hidden"
        />
      </div>

      {/* Dialog de preview antes de importar */}
      <Dialog
        open={!!preview && !importResult}
        onOpenChange={(open) => {
          if (!open) closeAll()
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <AlertTriangle className="h-5 w-5 text-amber-500" />
              Confirmar importação
            </DialogTitle>
            <DialogDescription>
              Esta operação faz upsert em todas as tabelas. Registros com IDs existentes serão
              sobrescritos.
            </DialogDescription>
          </DialogHeader>

          {preview && (
            <div className="space-y-3 text-sm">
              <div>
                <p className="text-muted-foreground text-xs">Arquivo</p>
                <p className="font-mono text-xs">{preview.filename}</p>
              </div>
              <div>
                <p className="text-muted-foreground text-xs">Origem</p>
                <p>
                  {preview.stats.geradoEm
                    ? new Date(preview.stats.geradoEm).toLocaleString('pt-BR')
                    : '(desconhecida)'}
                </p>
              </div>
              <div className="rounded-lg border bg-muted/30 p-3 grid grid-cols-2 gap-2 text-xs">
                <div>
                  <span className="text-muted-foreground">Clientes:</span>{' '}
                  <strong>{preview.stats.clientes}</strong>
                </div>
                <div>
                  <span className="text-muted-foreground">Usuários:</span>{' '}
                  <strong>{preview.stats.usuarios}</strong>
                </div>
                <div>
                  <span className="text-muted-foreground">Calendários:</span>{' '}
                  <strong>{preview.stats.calendarios}</strong>
                </div>
                <div>
                  <span className="text-muted-foreground">Eventos:</span>{' '}
                  <strong>{preview.stats.eventos}</strong>
                </div>
                <div>
                  <span className="text-muted-foreground">Entradas:</span>{' '}
                  <strong>{preview.stats.entradas}</strong>
                </div>
                <div>
                  <span className="text-muted-foreground">Alterações:</span>{' '}
                  <strong>{preview.stats.alteracoes}</strong>
                </div>
              </div>
              <p className="text-xs text-muted-foreground">
                {preview.imagens.length > 0 ? (
                  <>
                    <strong className="text-foreground">{preview.imagens.length}</strong> imagens
                    no arquivo — serão re-upadas para o Storage antes do import.
                  </>
                ) : (
                  <>
                    Nenhuma imagem no arquivo. As URLs em <code>entradas.imagens</code> serão
                    mantidas como estão (assume que os arquivos ainda existem no Storage).
                  </>
                )}
              </p>
            </div>
          )}

          <DialogFooter>
            <Button variant="outline" onClick={closeAll} disabled={importPending}>
              Cancelar
            </Button>
            <Button onClick={handleConfirmImport} disabled={importPending}>
              {importPending ? (
                <>
                  <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                  Importando...
                </>
              ) : (
                'Confirmar importação'
              )}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Dialog de resultado */}
      <Dialog open={!!importResult} onOpenChange={(open) => !open && closeAll()}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              {importResult && importResult.errors.length === 0 ? (
                <CheckCircle2 className="h-5 w-5 text-emerald-500" />
              ) : (
                <XCircle className="h-5 w-5 text-amber-500" />
              )}
              Resultado da importação
            </DialogTitle>
          </DialogHeader>

          {importResult && (
            <div className="space-y-3 text-sm">
              <div className="rounded-lg border bg-emerald-50 dark:bg-emerald-950/30 p-3">
                <p className="font-medium text-emerald-700 dark:text-emerald-300 mb-2">
                  ✓ Inseridos/atualizados
                </p>
                <div className="grid grid-cols-2 gap-1 text-xs">
                  {Object.entries(importResult.inserted).map(([k, v]) => (
                    <div key={k}>
                      <span className="text-muted-foreground">{k}:</span> <strong>{v}</strong>
                    </div>
                  ))}
                </div>
                {(importResult.imagensReUpadas > 0 || importResult.imagensMantidas > 0) && (
                  <p className="text-xs text-emerald-700 dark:text-emerald-300 mt-2 pt-2 border-t border-emerald-200 dark:border-emerald-800">
                    {importResult.imagensReUpadas > 0 && (
                      <>
                        <strong>{importResult.imagensReUpadas}</strong> imagem(ns) re-upada(s) no
                        Storage
                      </>
                    )}
                    {importResult.imagensReUpadas > 0 && importResult.imagensMantidas > 0 && ' · '}
                    {importResult.imagensMantidas > 0 && (
                      <>{importResult.imagensMantidas} mantida(s) (URL original)</>
                    )}
                  </p>
                )}
              </div>

              {Object.values(importResult.skipped).some((v) => v > 0) && (
                <div className="rounded-lg border bg-amber-50 dark:bg-amber-950/30 p-3">
                  <p className="font-medium text-amber-700 dark:text-amber-300 mb-2">
                    ⊘ Ignorados (com erro)
                  </p>
                  <div className="grid grid-cols-2 gap-1 text-xs">
                    {Object.entries(importResult.skipped).map(([k, v]) => (
                      <div key={k}>
                        <span className="text-muted-foreground">{k}:</span> <strong>{v}</strong>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {importResult.errors.length > 0 && (
                <div className="rounded-lg border bg-red-50 dark:bg-red-950/30 p-3">
                  <p className="font-medium text-red-700 dark:text-red-300 mb-2">Erros:</p>
                  <ul className="text-xs space-y-0.5 list-disc list-inside">
                    {importResult.errors.map((e, i) => (
                      <li key={i}>{e}</li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          )}

          <DialogFooter>
            <Button onClick={closeAll}>Fechar</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
