/**
 * Detecta o erro do PostgREST quando a coluna existe no SQL mas não (ainda)
 * no schema cache — tipicamente porque a migration não foi aplicada.
 *
 *   PGRST204: Could not find the 'x' column of 'y' in the schema cache
 *   42703:    column "x" of relation "y" does not exist
 */
export function ehColunaAusente(erro: { code?: string; message: string }): boolean {
  return (
    erro.code === 'PGRST204' ||
    erro.code === '42703' ||
    erro.message.includes('Could not find the') ||
    erro.message.includes('schema cache') ||
    erro.message.includes('does not exist')
  )
}

/**
 * Detecta violação do CHECK constraint de `entradas.status` — acontece
 * quando a migration 0016 (fluxo de aprovação) ainda não foi aplicada no
 * banco e o app tenta gravar um dos status novos.
 *
 *   23514: new row for relation "entradas" violates check constraint
 */
export function ehConstraintDeStatusViolada(erro: {
  code?: string
  message: string
}): boolean {
  if (erro.code !== '23514' && !erro.message.includes('entradas_status_check')) {
    return false
  }
  return (
    erro.message.includes('entradas_status_check') ||
    erro.message.includes('aguardando_aprovacao') ||
    erro.message.includes('modificacoes_pedidas')
  )
}
