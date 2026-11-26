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
