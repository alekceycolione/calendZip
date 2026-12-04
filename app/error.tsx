'use client'

import { useEffect } from 'react'
import { AlertTriangle, RotateCcw } from 'lucide-react'
import { Button } from '@/components/ui/button'

/**
 * Error boundary das rotas.
 *
 * Sem ele, qualquer exceção renderiza a tela em branco do Next.js e o app
 * "cai" — sem caminho para voltar. O caso mais comum é o deploy: a aba ficou
 * aberta com o bundle antigo, o clique manda para uma Server Action que já
 * não existe no servidor novo e a tela morre. Por isso o botão de recarregar
 * é o destaque (recarregar busca o bundle novo e resolve).
 */
export default function AppError({
  error,
  reset,
}: {
  error: Error & { digest?: string }
  reset: () => void
}) {
  useEffect(() => {
    console.error('[app/error]', error)
  }, [error])

  return (
    <div className="flex min-h-[70vh] flex-col items-center justify-center gap-4 p-8 text-center">
      <AlertTriangle className="h-10 w-10 text-destructive/70" />
      <div className="space-y-1">
        <h1 className="text-xl font-semibold">Algo quebrou nesta tela</h1>
        <p className="max-w-md text-sm text-muted-foreground">
          Seus dados estão salvos no banco — nada foi perdido. Recarregue a
          página para continuar de onde parou.
        </p>
      </div>
      <div className="flex flex-wrap justify-center gap-2">
        <Button onClick={() => window.location.reload()}>
          <RotateCcw className="mr-2 h-4 w-4" />
          Recarregar a página
        </Button>
        <Button variant="outline" onClick={() => reset()}>
          Tentar de novo
        </Button>
      </div>
      {error.digest && (
        <p className="text-[11px] text-muted-foreground/60">
          Código do erro: {error.digest}
        </p>
      )}
    </div>
  )
}
