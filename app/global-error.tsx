'use client'

import { useEffect } from 'react'
import { Button } from '@/components/ui/button'

/**
 * Error boundary do layout raiz — entra em cena quando o erro acontece no
 * próprio `app/layout.tsx` (nesse caso o `app/error.tsx` não cobre, porque
 * ele está DENTRO do layout). Precisa renderizar `<html>` e `<body>`.
 */
export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string }
  reset: () => void
}) {
  useEffect(() => {
    console.error('[app/global-error]', error)
  }, [error])

  return (
    <html lang="pt-BR">
      <body
        style={{
          fontFamily:
            'ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif',
          display: 'flex',
          minHeight: '100vh',
          flexDirection: 'column',
          alignItems: 'center',
          justifyContent: 'center',
          gap: '1rem',
          padding: '2rem',
          textAlign: 'center',
        }}
      >
        <h1 style={{ fontSize: '1.25rem', fontWeight: 600 }}>
          Algo quebrou nesta tela
        </h1>
        <p style={{ maxWidth: '28rem', fontSize: '0.875rem', opacity: 0.75 }}>
          Seus dados estão salvos no banco — nada foi perdido. Recarregue a
          página para continuar.
        </p>
        <Button onClick={() => window.location.reload()}>
          Recarregar a página
        </Button>
        {error.digest && (
          <p style={{ fontSize: '0.6875rem', opacity: 0.5 }}>
            Código do erro: {error.digest}
          </p>
        )}
      </body>
    </html>
  )
}
