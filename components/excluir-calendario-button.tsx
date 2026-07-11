'use client'

import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { Button } from '@/components/ui/button'
import { Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { excluirCalendario } from '@/app/actions/calendario'

export function ExcluirCalendarioButton({
  calendarioId,
  titulo,
  nomeCliente,
}: {
  calendarioId: string
  titulo: string
  nomeCliente: string
}) {
  const router = useRouter()
  const [showConfirm, setShowConfirm] = useState(false)
  const [isPending, startTransition] = useTransition()

  const handleExcluir = () => {
    startTransition(async () => {
      const res = await excluirCalendario(calendarioId)
      if ('error' in res) {
        toast.error(res.error)
      } else {
        toast.success(`Calendário "${titulo}" excluído com sucesso.`)
        router.push('/admin/calendarios')
      }
      setShowConfirm(false)
    })
  }

  if (showConfirm) {
    return (
      <div className="flex flex-col gap-3 rounded-xl border-2 border-destructive/40 bg-destructive/5 p-4">
        <p className="text-sm text-foreground">
          Tem certeza de que deseja excluir o calendário{' '}
          <strong>&quot;{titulo}&quot;</strong> do cliente{' '}
          <strong>{nomeCliente}</strong>?
        </p>
        <p className="text-xs text-destructive font-medium">
          ⚠️ Todas as postagens, alterações e imagens deste calendário serão
          removidas permanentemente.
        </p>
        <div className="flex gap-2">
          <Button
            variant="destructive"
            size="sm"
            onClick={handleExcluir}
            disabled={isPending}
          >
            {isPending ? 'Excluindo...' : 'Sim, excluir'}
          </Button>
          <Button
            variant="outline"
            size="sm"
            onClick={() => setShowConfirm(false)}
            disabled={isPending}
          >
            Cancelar
          </Button>
        </div>
      </div>
    )
  }

  return (
    <Button
      variant="outline"
      size="sm"
      className="text-destructive border-destructive/30 hover:bg-destructive/10 hover:text-destructive"
      onClick={() => setShowConfirm(true)}
    >
      <Trash2 className="h-4 w-4 mr-1.5" />
      Excluir calendário
    </Button>
  )
}
