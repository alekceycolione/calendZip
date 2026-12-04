/**
 * Fluxo de estados de uma postagem — fonte única de verdade.
 *
 * O ciclo é definido entre o ALEKCEY (produz e publica) e o CLIENTE
 * (revisa, aprova ou pede alteração):
 *
 *   CRIATIVO
 *      │
 *      ▼  ALEKCEY gera o HTML e coloca no sistema
 *   [planejado]
 *      │
 *      ▼  ALEKCEY envia para aprovação
 *   [aguardando_aprovacao] ◄──────────────┐
 *      │                                    │
 *      ├── CLIENTE (ou ADMIN) aprova ─► [aprovado]   │  ALEKCEY corrige e reenvia
 *      │                        │          │  (ou reabre a revisão)
 *      │                        ▼          │
 *      │                   [publicado] ────┤
 *      │                                   │
 *      └── CLIENTE escreve o que alterar ─┘
 *                            │
 *                            ▼
 *                  [modificacoes_pedidas]
 *
 * Regras:
 * - O status NUNCA muda por edição de campo, exceto pela regra do cliente
 *   em `statusAposEdicaoDoCliente` (escrever o pedido de alteração).
 * - O status só muda por uma das ações em `TRANSICOES`.
 * - Cada transição define QUEM pode executá-la (admin ou cliente).
 */

/** Valores persistidos em `entradas.status`. */
export const STATUS = {
  /** Postagem no calendário; criativo ainda não entregue. */
  PLANEJADO: 'planejado',
  /** Criativo entregue; aguardando o cliente abrir, aprovar ou pedir alteração. */
  AGUARDANDO_APROVACAO: 'aguardando_aprovacao',
  /** O cliente escreveu o que quer mudar; aguardando o ALEKCEY corrigir. */
  MODIFICACOES_PEDIDAS: 'modificacoes_pedidas',
  /** O cliente aprovou; aguardando o ALEKCEY publicar. */
  APROVADO: 'aprovado',
  /** No ar. */
  PUBLICADO: 'publicado',
} as const

export type StatusEntrada = (typeof STATUS)[keyof typeof STATUS]

/** Ordem de exibição (board por status, filtros, métricas). */
export const ORDEM_STATUS: StatusEntrada[] = [
  STATUS.PLANEJADO,
  STATUS.AGUARDANDO_APROVACAO,
  STATUS.MODIFICACOES_PEDIDAS,
  STATUS.APROVADO,
  STATUS.PUBLICADO,
]

export const STATUS_LABEL: Record<StatusEntrada, string> = {
  planejado: 'Planejado',
  aguardando_aprovacao: 'Aguardando aprovação',
  modificacoes_pedidas: 'Modificações pedidas',
  aprovado: 'Aprovado',
  publicado: 'Publicado',
}

/** Rótuloplural — usado em contadores e títulos de coluna. */
export const STATUS_LABEL_PLURAL: Record<StatusEntrada, string> = {
  planejado: 'Planejados',
  aguardando_aprovacao: 'Aguardando aprovação',
  modificacoes_pedidas: 'Modificações pedidas',
  aprovado: 'Aprovados',
  publicado: 'Publicados',
}

/**
 * Classes do badge de status (Badge `variant="outline"`).
 * Pensado para funcionar em light e dark mode.
 */
export const STATUS_BADGE: Record<StatusEntrada, string> = {
  planejado: 'bg-muted text-muted-foreground border-border',
  aguardando_aprovacao: 'bg-amber-500/15 text-amber-700 border-amber-500/30 dark:text-amber-400',
  modificacoes_pedidas: 'bg-orange-500/15 text-orange-700 border-orange-500/30 dark:text-orange-400',
  aprovado: 'bg-sky-500/15 text-sky-700 border-sky-500/30 dark:text-sky-400',
  publicado: 'bg-emerald-500/15 text-emerald-700 border-emerald-500/30 dark:text-emerald-400',
}

/** Cor em hex — o gerador de PDF não usa classes do Tailwind. */
export const STATUS_COR_PDF: Record<StatusEntrada, string> = {
  planejado: '#0891B2',
  aguardando_aprovacao: '#D97706',
  modificacoes_pedidas: '#EA580C',
  aprovado: '#0284C7',
  publicado: '#059669',
}

/** Texto de apoio exibido junto do status no board e nos dashboards. */
export const STATUS_DICA: Record<StatusEntrada, string> = {
  planejado: 'Criativo ainda não entregue.',
  aguardando_aprovacao: 'Esperando o cliente abrir e aprovar.',
  modificacoes_pedidas: 'O cliente pediu alteração. Corrija e reenvie.',
  aprovado: 'Aprovado pelo cliente. Falta publicar.',
  publicado: 'Postagem publicada.',
}

export function statusValido(status: string): status is StatusEntrada {
  return (ORDEM_STATUS as string[]).includes(status)
}

export function labelDe(status: string): string {
  return statusValido(status) ? STATUS_LABEL[status] : status
}

export function badgeDe(status: string): string {
  return statusValido(status) ? STATUS_BADGE[status] : STATUS_BADGE.planejado
}

export function corPdfDe(status: string): string {
  return statusValido(status) ? STATUS_COR_PDF[status] : STATUS_COR_PDF.planejado
}

/** Quem executa a ação: o admin (ALEKCEY) ou o cliente. */
export type PapelFluxo = 'admin' | 'cliente'

export type AcaoFluxo =
  | 'enviar_para_aprovacao'
  | 'aprovar'
  | 'solicitar_alteracoes'
  | 'publicar'

export const ROTULO_ACAO: Record<AcaoFluxo, string> = {
  enviar_para_aprovacao: 'Enviar para aprovação',
  aprovar: 'Aprovar postagem',
  solicitar_alteracoes: 'Solicitar alterações',
  publicar: 'Publicar postagem',
}

/**
 * Matriz de transições: de qual status sai, para qual vai, e quem pode.
 *
 * `enviar_para_aprovacao` aceita `publicado` como origem para dar uma
 * válvula de escape ao admin (reabrir a revisão de algo publicado por
 * engano) — é a mesma ação do ciclo, só que a partir do estado final.
 *
 * `planejado` NÃO é origem de `enviar_para_aprovacao`: colocar o criativo
 * (documentos) na postagem já leva ela para `aguardando_aprovacao` — ver
 * `statusAposEdicaoDoAdmin`. A action existe para os casos em que o
 * criativo já está no lugar e só falta pedir a revisão.
 *
 * `aprovar` é do CLIENTE — mas o ADMIN também pode executar: uma postagem
 * em "aguardando aprovação" não tinha NENHUMA ação para o admin, e o
 * dono do produto precisava aprovar sem trocar de conta. O cliente segue
 * podendo retirar a aprovação depois ("Solicitar alterações").
 */
export const TRANSICOES: Record<
  AcaoFluxo,
  { de: StatusEntrada[]; para: StatusEntrada; papeis: PapelFluxo[] }
> = {
  enviar_para_aprovacao: {
    de: ['modificacoes_pedidas', 'publicado'],
    para: 'aguardando_aprovacao',
    papeis: ['admin'],
  },
  aprovar: {
    de: ['aguardando_aprovacao'],
    para: 'aprovado',
    papeis: ['cliente', 'admin'],
  },
  solicitar_alteracoes: {
    // A aprovação pode ser retirada: o cliente escreve o que quer mudar numa
    // postagem já aprovada e ela volta para a fila de correção.
    de: ['aguardando_aprovacao', 'aprovado'],
    para: 'modificacoes_pedidas',
    papeis: ['cliente'],
  },
  publicar: {
    de: ['aprovado'],
    para: 'publicado',
    papeis: ['admin'],
  },
}

export function transicaoValida(
  acao: AcaoFluxo,
  de: StatusEntrada,
  papel: PapelFluxo
): boolean {
  const t = TRANSICOES[acao]
  return t.papeis.includes(papel) && t.de.includes(de)
}

/** Ações que o papel informado pode executar a partir do status informado. */
export function acoesDisponiveis(de: StatusEntrada, papel: PapelFluxo): AcaoFluxo[] {
  return (Object.keys(TRANSICOES) as AcaoFluxo[]).filter((acao) =>
    transicaoValida(acao, de, papel)
  )
}

/**
 * Rótulo contextual da ação de envio. O mesmo botão muda de texto conforme
 * de onde o post vem, porque a intenção do admin é diferente em cada caso.
 */
export function rotuloAcao(acao: AcaoFluxo, de: StatusEntrada): string {
  if (acao !== 'enviar_para_aprovacao') return ROTULO_ACAO[acao]
  if (de === 'modificacoes_pedidas') return 'Corrigir e reenviar'
  if (de === 'publicado') return 'Reabrir revisão'
  return 'Enviar para aprovação'
}

/**
 * Status resultante de uma edição de campos feita pelo ADMIN.
 *
 * **Colocar o criativo na postagem é o que a leva para "aguardando
 * aprovação"** — é o "gera HTML e coloca no sistema, deixando o item no
 * status (aguardando aprovação)" do fluxo.
 *
 * Criativo = `documentos` (png, svg, mp4, html) **e/ou** `imagens` (a capa e
 * o carrossel). Salvar qualquer um dos dois move a postagem de `planejado`,
 * `modificacoes_pedidas` ou `aprovado` para `aguardando_aprovacao`.
 *
 * Editar os outros campos (legenda, gancho, CTA...) NÃO mexe no status —
 * quem produz o criativo ajusta o texto final sem reabrir a aprovação.
 *
 * `publicado` fica como está: a postagem está no ar; se o admin quiser que
 * o cliente revise de novo, usa a ação "Reabrir revisão".
 *
 * @param campos apenas os campos que **realmente mudaram** (o diff real),
 *   não o payload cru — senão um campo tocado e revertido contaria como
 *   alteração.
 */
export function statusAposEdicaoDoAdmin(
  statusAtual: StatusEntrada,
  campos: Partial<Record<string, unknown>>
): StatusEntrada {
  if (!statusValido(statusAtual)) return statusAtual

  const entregouCriativo =
    campos.documentos !== undefined || campos.imagens !== undefined
  if (!entregouCriativo) return statusAtual

  if (
    statusAtual === 'planejado' ||
    statusAtual === 'modificacoes_pedidas' ||
    statusAtual === 'aprovado'
  ) {
    return 'aguardando_aprovacao'
  }

  return statusAtual
}

/**
 * Status resultante de uma edição de campos feita pelo CLIENTE.
 *
 * O cliente continua podendo editar os campos do post. Duas regras mantêm o
 * fluxo coerente sem tirar essa liberdade:
 *
 * 1. Escrever (ou limpar) o pedido de alteração move a postagem:
 *    - com pedido  → `modificacoes_pedidas` (também a partir de `aprovado`:
 *      escrever o que quer mudar RETIRA a aprovação anterior);
 *    - sem pedido  → volta para `aguardando_aprovacao` (de `modificacoes_pedidas`).
 *    É o "ESCREVE O QUE ALTERAR" do fluxo, e funciona tanto pelo botão
 *    "Solicitar alterações" quanto pelo salvamento normal.
 * 2. Editar qualquer outro campo de uma postagem já `aprovado` devolve ela
 *    para `aguardando_aprovacao`: o artefato aprovado mudou, então precisa
 *    ser aprovado de novo. A `nota` é excluída — avaliar não muda o conteúdo.
 *
 * Qualquer outra edição preserva o status atual.
 *
 * Assimetria proposital: o ADMIN não tem essa regra. Quem produz o criativo
 * ajusta o texto final sem reabrir a aprovação — se ele quiser que o cliente
 * veja de novo, usa a ação "Reabrir revisão".
 *
 * @param campos apenas os campos que **realmente mudaram** (o diff real),
 *   não o payload cru — senão um campo tocado e revertido contaria como
 *   alteração.
 */
export function statusAposEdicaoDoCliente(
  statusAtual: StatusEntrada,
  campos: Partial<Record<string, unknown>>
): StatusEntrada {
  if (!statusValido(statusAtual)) return statusAtual

  const tocouPedido = campos.modificacoes !== undefined
  const temPedido =
    typeof campos.modificacoes === 'string' && campos.modificacoes.trim().length > 0

  if (tocouPedido) {
    if (temPedido) {
      if (statusAtual === 'aguardando_aprovacao' || statusAtual === 'aprovado') {
        return 'modificacoes_pedidas'
      }
    } else if (statusAtual === 'modificacoes_pedidas') {
      return 'aguardando_aprovacao'
    }
  }

  if (statusAtual === 'aprovado') {
    const mexeuNoConteudo = Object.keys(campos).some(
      (campo) => campo !== 'nota' && campo !== 'modificacoes'
    )
    if (mexeuNoConteudo) return 'aguardando_aprovacao'
  }

  return statusAtual
}
