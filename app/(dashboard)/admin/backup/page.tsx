import { listarClientes, obterEstatisticasClientes } from '@/app/actions/admin'
import { BackupForm } from '@/components/backup-form'
import { BackupCompletoActions } from '@/components/backup-completo-actions'
import { FileDown, Users } from 'lucide-react'

export const dynamic = 'force-dynamic'

export default async function BackupPage() {
  const [clientes, estatisticas] = await Promise.all([
    listarClientes(),
    obterEstatisticasClientes(),
  ])

  const totalEntradas = estatisticas.reduce((s, c) => s + c.totalEntradas, 0)

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-3xl font-bold tracking-tight text-foreground flex items-center gap-2">
          <FileDown className="h-7 w-7" />
          Backup em PDF
        </h1>
        <p className="text-muted-foreground mt-1">
          Gera um PDF pesquisável de um cliente em um intervalo de datas e remove os dados do
          banco principal. Use para arquivar conteúdo antigo e manter a base de dados enxuta.
        </p>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 max-w-2xl">
        <div className="rounded-lg border bg-card p-4 flex items-center gap-3">
          <Users className="h-5 w-5 text-muted-foreground" />
          <div>
            <p className="text-2xl font-semibold leading-none">{clientes.length}</p>
            <p className="text-xs text-muted-foreground mt-1">
              {clientes.length === 1 ? 'cliente cadastrado' : 'clientes cadastrados'}
            </p>
          </div>
        </div>
        <div className="rounded-lg border bg-card p-4 flex items-center gap-3">
          <FileDown className="h-5 w-5 text-muted-foreground" />
          <div>
            <p className="text-2xl font-semibold leading-none">{totalEntradas}</p>
            <p className="text-xs text-muted-foreground mt-1">
              {totalEntradas === 1 ? 'entrada total no sistema' : 'entradas totais no sistema'}
            </p>
          </div>
        </div>
      </div>

      <div className="rounded-xl border bg-card p-6 max-w-2xl">
        <BackupForm clientes={clientes} estatisticas={estatisticas} />
      </div>

      <BackupCompletoActions />
    </div>
  )
}
