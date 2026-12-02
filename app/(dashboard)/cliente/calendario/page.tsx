import { getCalendarioDoCliente } from '@/app/actions/calendario'
import { CalendarioCliente } from '@/components/calendario-cliente'
import { CalendarioViewToggle, type ViewMode } from '@/components/calendario-view-toggle'
import { ExportButton } from '@/components/export-button'
import { ExportImagesButton } from '@/components/export-images-button'
import { CalendarOff } from 'lucide-react'

export default async function ClienteCalendarioPage({
  searchParams,
}: {
  searchParams: Promise<{ view?: string; entrada?: string }>
}) {
  const params = await searchParams
  const view: ViewMode = params.view === 'kanban' ? 'kanban' : 'table'
  const calendario = await getCalendarioDoCliente()

  if (!calendario) {
    return (
      <div className="flex flex-col items-center justify-center gap-3 rounded-xl border border-dashed bg-card p-12 text-center">
        <CalendarOff className="h-10 w-10 text-muted-foreground/50" />
        <h2 className="text-xl font-semibold">Seu calendário ainda não foi criado</h2>
        <p className="max-w-md text-sm text-muted-foreground">
          O administrador precisa importar a planilha (.xlsx) com as postagens para gerar o seu calendário.
          Entre em contato com a equipe responsável ou aguarde — assim que o import for feito, suas postagens
          aparecerão aqui.
        </p>
      </div>
    )
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-3xl font-bold tracking-tight text-foreground">{calendario.titulo}</h1>
          <p className="text-muted-foreground">
            Clique em uma postagem para editar. Lembre-se de salvar suas alterações.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <ExportButton />
          <ExportImagesButton />
        </div>
      </div>

      <div className="flex justify-end">
        <CalendarioViewToggle value={view} />
      </div>

      <CalendarioCliente
        entradas={calendario.entradas}
        calendarioId={calendario.id}
        viewMode={view}
        entradaInicial={params.entrada}
      />
    </div>
  )
}
