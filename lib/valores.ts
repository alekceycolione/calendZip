/**
 * Comparação de valores vindos do banco com valores em edição.
 *
 * Por que existe: `imagens` e `documentos` são JSONB (arrays de objetos). O
 * `===` do JavaScript compara REFERÊNCIA — o array que volta do banco e o
 * array que o navegador manda de volta são sempre referências diferentes, mesmo
 * com conteúdo idêntico. Usando `===` todo save registraria uma alteração
 * fantasma em `documentos`/`imagens`.
 *
 * A stringify é estável (chaves ordenadas) para não depender da ordem das
 * chaves — o Postgres normaliza a ordem das chaves de um JSONB, então o
 * objeto do banco e o do cliente chegam com chaves em ordens diferentes.
 *
 * Usa-se no cliente (para saber o que está pendente) e no servidor (para
 * montar o diff e derivar o status) — os dois precisam do mesmo critério,
 * senão o cliente diz "não mudou" e o servidor registra a alteração.
 */
export function valoresIguais(a: unknown, b: unknown): boolean {
  if (a === b) return true
  if (a === null || a === undefined || b === null || b === undefined) return false
  if (typeof a === 'object' && typeof b === 'object') {
    return stringifyEstavel(a) === stringifyEstavel(b)
  }
  return false
}

export function stringifyEstavel(valor: unknown): string {
  if (valor === null || typeof valor !== 'object') return JSON.stringify(valor) ?? 'null'
  if (Array.isArray(valor)) {
    return `[${valor.map(stringifyEstavel).join(',')}]`
  }
  const chaves = Object.keys(valor as Record<string, unknown>).sort()
  return `{${chaves
    .map((k) => `${JSON.stringify(k)}:${stringifyEstavel((valor as Record<string, unknown>)[k])}`)
    .join(',')}}`
}
