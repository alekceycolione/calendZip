/**
 * Proporções de exibição das postagens por formato (Instagram).
 *
 * Usado pela prévia de documentos para mostrar a arte no mesmo formato em
 * que ela aparece na plataforma — o cliente revisa vendo o resultado real,
 * não uma miniatura distorcida.
 *
 * Referência (Instagram Help Center):
 * - Post / Carrossel : 1080x1350 -> 4:5
 * - Stories / Reel   : 1080x1920 -> 9:16
 *
 * `carrossel` segue a proporcao do post (o Instagram exige que todos os
 * slides do carrossel tenham a mesma ratio do primeiro).
 */

export type ProporcaoFormato = {
  /** Largura do formato (px de referencia do Instagram). */
  largura: number
  /** Altura do formato (px de referencia do Instagram). */
  altura: number
  /** Rotulo curto exibido na UI. */
  rotulo: string
  /** Ratio legivel ("4:5", "9:16") usado em botoes. */
  ratio: string
}

/**
 * Proporcao padrao (Instagram feed): 1080x1350, 4:5.
 */
export const PROPORCAO_POST: ProporcaoFormato = {
  largura: 1080,
  altura: 1350,
  rotulo: 'Post 4:5 (1080x1350)',
  ratio: '4:5',
}

/**
 * Proporcao vertical (Reels e Stories): 1080x1920, 9:16.
 */
export const PROPORCAO_VERTICAL: ProporcaoFormato = {
  largura: 1080,
  altura: 1920,
  rotulo: 'Vertical 9:16 (1080x1920)',
  ratio: '9:16',
}

/**
 * Descobre a proporcao a partir do texto do campo `formato` da entrada.
 *
 * Aceita os valores que existem em producao ("Post Estatico", "Reel",
 * "Carrossel", "Stories") e variations com texto adicional — por exemplo
 * "Reel [ BRINDE — video cortesia, fora do pacote contratado]".
 *
 * Retorna `null` quando o formato nao e reconhecido, para o chamador cair
 * no formato padrao.
 */
export function proporcaoDoFormato(formato: string | null | undefined): ProporcaoFormato | null {
  if (!formato) return null

  const texto = formato.toLowerCase()

  // Vertical: Reel e Stories.
  if (texto.includes('reel') || texto.includes('story') || texto.includes('stories')) {
    return PROPORCAO_VERTICAL
  }

  // Post e Carrossel seguem o formato do feed.
  if (texto.includes('carrossel') || texto.includes('post')) {
    return PROPORCAO_POST
  }

  return null
}
