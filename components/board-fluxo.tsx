'use client'

import { KanbanCard, type KanbanCardEntrada } from '@/components/kanban-card'
import { ORDEM_STATUS, STATUS_BADGE, STATUS_LABEL, STATUS_DICA } from '@/lib/status'
import { cn } from '@/lib/utils'

/**
 * Board do fluxo de aprovação/publicação.
 *
 * Uma coluna por status do fluxo (ver `lib/status.ts`). É a visão de
 * "o que está esperando por mim": as colunas `aguardando_aprovacao` e
 * `modificacoes_pedidas` dizem o que o cliente precisa revisar e o que o
 * administrador precisa corrigir; `aprovado` diz o que falta publicar.
 *
 * As colunas são fixas — arrastar entre elas não muda status. A mudança de
 * status é sempre uma ação explícita (ver `app/actions/calendario.ts`).
 */
export function BoardFluxo({
  entradas,
  onCardClick,
}: {
  entradas: KanbanCardEntrada[]
  onCardClick?: (entrada: KanbanCardEntrada) => void
}) {
  const colunas = ORDEM_STATUS.map((status) => ({
    status,
    cards: entradas
      .filter((e) => e.status === status)
      .sort((a, b) => a.data_post.localeCompare(b.data_post)),
  }))

  return (
    <div className="space-y-3">
      <p className="text-xs text-muted-foreground">
        Postagens agrupadas pela etapa do fluxo de aprovação. Clique num card para
        editar e agir.
      </p>

      <div className="flex gap-3 overflow-x-auto pb-4" style={{ scrollbarGutter: 'stable' }}>
        {colunas.map(({ status, cards }) => (
          <div
            key={status}
            className="flex w-64 shrink-0 flex-col rounded-xl border bg-card/50"
          >
            <div className="border-b p-3">
              <div className="flex items-center justify-between gap-2">
                <span
                  className={cn(
                    'rounded-md border px-1.5 py-0.5 text-[11px] font-semibold',
                    STATUS_BADGE[status]
                  )}
                >
                  {STATUS_LABEL[status]}
                </span>
                <span className="text-xs font-medium text-muted-foreground tabular-nums">
                  {cards.length}
                </span>
              </div>
              <p className="mt-1.5 text-[11px] text-muted-foreground">
                {STATUS_DICA[status]}
              </p>
            </div>

            <div className="flex-1 space-y-2 overflow-y-auto p-2 max-h-[calc(100vh-280px)]">
              {cards.length === 0 ? (
                <p className="select-none py-6 text-center text-xs text-muted-foreground">
                  Nenhuma postagem
                </p>
              ) : (
                cards.map((e) => (
                  <KanbanCard key={e.id} entrada={e} onClick={onCardClick} />
                ))
              )}
            </div>
          </div>
        ))}
      </div>
    </div>
  )
}
