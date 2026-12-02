'use client'

import { useRouter, useSearchParams, usePathname } from 'next/navigation'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { LayoutList, LayoutGrid, Workflow } from 'lucide-react'

export type ViewMode = 'table' | 'kanban' | 'board'

const MODOS: ViewMode[] = ['table', 'kanban', 'board']

function normalizarView(v: string | null | undefined): ViewMode {
  return (MODOS as string[]).includes(v ?? '') ? (v as ViewMode) : 'table'
}

export function CalendarioViewToggle({
  value,
  mostrarFluxo = false,
}: {
  value: ViewMode
  /** Exibe a aba "Fluxo" (board por status). Só o admin usa. */
  mostrarFluxo?: boolean
}) {
  const router = useRouter()
  const pathname = usePathname()
  const searchParams = useSearchParams()

  function handleChange(next: string) {
    const params = new URLSearchParams(searchParams.toString())
    const mode = normalizarView(next)
    if (mode === 'table') {
      params.delete('view')
    } else {
      params.set('view', mode)
    }
    const qs = params.toString()
    router.push(qs ? `${pathname}?${qs}` : pathname)
  }

  return (
    <Tabs value={value} onValueChange={handleChange}>
      <TabsList>
        <TabsTrigger value="table">
          <LayoutList className="h-4 w-4 mr-1.5" />
          Tabela
        </TabsTrigger>
        <TabsTrigger value="kanban">
          <LayoutGrid className="h-4 w-4 mr-1.5" />
          Kanban
        </TabsTrigger>
        {mostrarFluxo && (
          <TabsTrigger value="board">
            <Workflow className="h-4 w-4 mr-1.5" />
            Fluxo
          </TabsTrigger>
        )}
      </TabsList>
    </Tabs>
  )
}
