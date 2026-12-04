// scripts/test-fluxo-status.js
// Testa a lógica de decisão do fluxo de aprovação/publicação:
//   - matriz de transições (qual papel sai de qual status para qual)
//   - ações disponíveis por status/papel
//   - regra de edição do cliente (statusAposEdicaoDoCliente)
//   - rótulos e cores
//
// A fonte da verdade é `lib/status.ts`. O arquivo é transpilado em memória
// (sem gerar nada no repositório) e as regras são exercitadas.
//
// Uso: node scripts/test-fluxo-status.js

const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const ts = require('typescript')

const RAIZ = path.join(__dirname, '..')

/** Transpila um arquivo .ts do projeto e devolve o módulo CommonJS. */
function carregarModulo(nomeRelativo, nomeTemp) {
  const fonte = fs.readFileSync(path.join(RAIZ, nomeRelativo), 'utf8')
  const { outputText } = ts.transpileModule(fonte, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
    },
    fileName: nomeRelativo,
  })
  const destino = path.join(
    fs.mkdtempSync(path.join(os.tmpdir(), 'calendzip-')),
    nomeTemp
  )
  fs.writeFileSync(destino, outputText)
  return require(destino)
}

const carregarStatus = () => carregarModulo(path.join('lib', 'status.ts'), 'status.js')
const carregarValores = () => carregarModulo(path.join('lib', 'valores.ts'), 'valores.js')

let falhas = 0

function eq(descricao, obtido, esperado) {
  const ok = JSON.stringify(obtido) === JSON.stringify(esperado)
  if (ok) {
    console.log(`  ✓ ${descricao}`)
    return
  }
  falhas++
  console.log(`  ✗ ${descricao}`)
  console.log(`      esperado: ${JSON.stringify(esperado)}`)
  console.log(`      obtido:   ${JSON.stringify(obtido)}`)
}

function ok(descricao, condicao) {
  if (condicao) {
    console.log(`  ✓ ${descricao}`)
    return
  }
  falhas++
  console.log(`  ✗ ${descricao}`)
}

function main() {
  const {
    statusAposEdicaoDoCliente,
    transicaoValida,
    acoesDisponiveis,
    rotuloAcao,
    labelDe,
    badgeDe,
    corPdfDe,
    ORDEM_STATUS,
    STATUS_LABEL,
  } = carregarStatus()

  console.log('\n--- Matriz de transições ---')
  ok('admin: modificacoes_pedidas → aguardando_aprovacao',
    transicaoValida('enviar_para_aprovacao', 'modificacoes_pedidas', 'admin'))
  ok('admin: publicado → aguardando_aprovacao (válvula de escape)',
    transicaoValida('enviar_para_aprovacao', 'publicado', 'admin'))
  ok('admin NÃO envia a partir de planejado (entregar o criativo já faz isso)',
    !transicaoValida('enviar_para_aprovacao', 'planejado', 'admin'))
  ok('admin NÃO envia a partir de aguardando_aprovacao',
    !transicaoValida('enviar_para_aprovacao', 'aguardando_aprovacao', 'admin'))
  ok('admin NÃO envia a partir de aprovado',
    !transicaoValida('enviar_para_aprovacao', 'aprovado', 'admin'))
  ok('cliente NÃO envia para aprovação',
    !transicaoValida('enviar_para_aprovacao', 'planejado', 'cliente'))

  ok('cliente: aguardando_aprovacao → aprovado',
    transicaoValida('aprovar', 'aguardando_aprovacao', 'cliente'))
  ok('cliente NÃO aprova a partir de publicado',
    !transicaoValida('aprovar', 'publicado', 'cliente'))
  ok('cliente NÃO aprova a partir de planejado',
    !transicaoValida('aprovar', 'planejado', 'cliente'))
  ok('admin também aprova a partir de aguardando_aprovacao',
    transicaoValida('aprovar', 'aguardando_aprovacao', 'admin'))
  ok('admin NÃO aprova a partir de publicado',
    !transicaoValida('aprovar', 'publicado', 'admin'))
  ok('admin NÃO aprova a partir de planejado',
    !transicaoValida('aprovar', 'planejado', 'admin'))

  ok('cliente: aguardando_aprovacao → modificacoes_pedidas',
    transicaoValida('solicitar_alteracoes', 'aguardando_aprovacao', 'cliente'))
  ok('cliente: aprovado → modificacoes_pedidas (retira a aprovação)',
    transicaoValida('solicitar_alteracoes', 'aprovado', 'cliente'))
  ok('cliente NÃO pede alteração a partir de publicado',
    !transicaoValida('solicitar_alteracoes', 'publicado', 'cliente'))

  ok('admin: aprovado → publicado',
    transicaoValida('publicar', 'aprovado', 'admin'))
  ok('admin NÃO publica a partir de aguardando_aprovacao',
    !transicaoValida('publicar', 'aguardando_aprovacao', 'admin'))
  ok('admin NÃO publica a partir de planejado',
    !transicaoValida('publicar', 'planejado', 'admin'))
  ok('cliente NÃO publica',
    !transicaoValida('publicar', 'aprovado', 'cliente'))

  console.log('\n--- Ações disponíveis por status/papel ---')
  eq('admin em planejado (entrega o criativo e salva)', acoesDisponiveis('planejado', 'admin'), [])
  eq('admin em modificacoes_pedidas', acoesDisponiveis('modificacoes_pedidas', 'admin'), ['enviar_para_aprovacao'])
  eq('admin em aguardando_aprovacao (aprova por conta própria)', acoesDisponiveis('aguardando_aprovacao', 'admin'), ['aprovar'])
  eq('admin em aprovado', acoesDisponiveis('aprovado', 'admin'), ['publicar'])
  eq('admin em publicado', acoesDisponiveis('publicado', 'admin'), ['enviar_para_aprovacao'])
  eq('cliente em aguardando_aprovacao', acoesDisponiveis('aguardando_aprovacao', 'cliente'), ['aprovar', 'solicitar_alteracoes'])
  eq('cliente em aprovado (só pedir alteração)', acoesDisponiveis('aprovado', 'cliente'), ['solicitar_alteracoes'])
  eq('cliente em publicado', acoesDisponiveis('publicado', 'cliente'), [])
  eq('cliente em planejado', acoesDisponiveis('planejado', 'cliente'), [])

  console.log('\n--- Regra de edição do admin ---')
  const { statusAposEdicaoDoAdmin } = carregarStatus()
  eq('entrega o criativo em planejado → aguardando_aprovacao',
    statusAposEdicaoDoAdmin('planejado', { documentos: [] }), 'aguardando_aprovacao')
  eq('entrega imagens (capa/carrossel) em planejado → aguardando_aprovacao',
    statusAposEdicaoDoAdmin('planejado', { imagens: [] }), 'aguardando_aprovacao')
  eq('entrega imagens em modificacoes_pedidas → aguardando_aprovacao',
    statusAposEdicaoDoAdmin('modificacoes_pedidas', { imagens: [] }), 'aguardando_aprovacao')
  eq('entrega imagens em aprovado → aguardando_aprovacao (reaprova)',
    statusAposEdicaoDoAdmin('aprovado', { imagens: [] }), 'aguardando_aprovacao')
  eq('entrega o criativo corrigido em modificacoes_pedidas → aguardando_aprovacao',
    statusAposEdicaoDoAdmin('modificacoes_pedidas', { documentos: [] }), 'aguardando_aprovacao')
  eq('entrega novo criativo em aprovado → aguardando_aprovacao (reaprova)',
    statusAposEdicaoDoAdmin('aprovado', { documentos: [] }), 'aguardando_aprovacao')
  eq('edita só texto em planejado → permanece planejado',
    statusAposEdicaoDoAdmin('planejado', { legenda: 'x' }), 'planejado')
  eq('edita só texto em aguardando_aprovacao → permanece',
    statusAposEdicaoDoAdmin('aguardando_aprovacao', { legenda: 'x' }), 'aguardando_aprovacao')
  eq('entrega criativo em publicado → permanece publicado',
    statusAposEdicaoDoAdmin('publicado', { documentos: [] }), 'publicado')
  eq('sem alteração em planejado → permanece planejado',
    statusAposEdicaoDoAdmin('planejado', {}), 'planejado')

  console.log('\n--- Regra de edição do cliente ---')
  eq('escreve pedido em aguardando_aprovacao → modificacoes_pedidas',
    statusAposEdicaoDoCliente('aguardando_aprovacao', { modificacoes: 'mudar título' }),
    'modificacoes_pedidas')
  eq('limpa pedido em modificacoes_pedidas → aguardando_aprovacao',
    statusAposEdicaoDoCliente('modificacoes_pedidas', { modificacoes: '' }),
    'aguardando_aprovacao')
  eq('escreve pedido em aprovado → modificacoes_pedidas (retira a aprovação)',
    statusAposEdicaoDoCliente('aprovado', { modificacoes: 'mudar título' }),
    'modificacoes_pedidas')
  eq('edita conteúdo em aprovado → aguardando_aprovacao',
    statusAposEdicaoDoCliente('aprovado', { tema: 'novo tema' }),
    'aguardando_aprovacao')
  eq('só nota em aprovado → permanece aprovado',
    statusAposEdicaoDoCliente('aprovado', { nota: 3 }),
    'aprovado')
  eq('edita conteúdo em aguardando_aprovacao → permanece',
    statusAposEdicaoDoCliente('aguardando_aprovacao', { tema: 'x' }),
    'aguardando_aprovacao')
  eq('edita em publicado → permanece publicado',
    statusAposEdicaoDoCliente('publicado', { tema: 'x' }),
    'publicado')
  eq('pedido em publicado → permanece publicado',
    statusAposEdicaoDoCliente('publicado', { modificacoes: 'x' }),
    'publicado')
  eq('edita em planejado → permanece planejado',
    statusAposEdicaoDoCliente('planejado', { tema: 'x' }),
    'planejado')
  eq('sem alteração → permanece',
    statusAposEdicaoDoCliente('aprovado', {}),
    'aprovado')

  console.log('\n--- Rótulos e cores ---')
  eq('rotulo de enviar a partir de planejado',
    rotuloAcao('enviar_para_aprovacao', 'planejado'), 'Enviar para aprovação')
  eq('rotulo de enviar a partir de modificacoes_pedidas',
    rotuloAcao('enviar_para_aprovacao', 'modificacoes_pedidas'), 'Corrigir e reenviar')
  eq('rotulo de enviar a partir de publicado',
    rotuloAcao('enviar_para_aprovacao', 'publicado'), 'Reabrir revisão')
  eq('rotulo de publicar', rotuloAcao('publicar', 'aprovado'), 'Publicar postagem')
  eq('5 status no enum', ORDEM_STATUS.length, 5)
  ok('"alterado" saiu do enum', !ORDEM_STATUS.includes('alterado'))
  ok('todos os status têm label', ORDEM_STATUS.every((s) => !!STATUS_LABEL[s]))
  ok('status desconhecido cai no próprio valor (label)', labelDe('alterado') === 'alterado')
  ok('status desconhecido não quebra o badge', typeof badgeDe('xyz') === 'string' && badgeDe('xyz').length > 0)
  ok('status desconhecido não quebra a cor do PDF', typeof corPdfDe('xyz') === 'string' && corPdfDe('xyz').length > 0)

  console.log('\n--- Comparação de valores (diff real) ---')
  const { valoresIguais } = carregarValores()
  const docs = [
    {
      id: 'doc_1',
      nome: 'preview.html',
      tipo: 'html',
      url: 'https://x/y',
      tamanho: 1024,
      nota: null,
    },
  ]
  // O round-trip real: o array volta do banco e o navegador o manda de volta
  // como nova referência, e o Postgres reordena as chaves do JSONB.
  const roundTrip = JSON.parse(JSON.stringify(docs))
  const reordenado = roundTrip.map((d) => Object.fromEntries(Object.entries(d).reverse()))

  ok('array idêntico (nova referência) é igual', valoresIguais(docs, roundTrip))
  ok('reordenação de chaves do JSONB não muda o resultado', valoresIguais(docs, reordenado))
  ok('conteúdo diferente é detectado',
    !valoresIguais(docs, [{ ...docs[0], nome: 'preview.html-ALTERADO' }]))
  ok('array de strings idêntico é igual', valoresIguais(['a', 'b'], ['a', 'b']))
  ok('array de strings com item a mais é diferente', !valoresIguais(['a', 'b'], ['a', 'b', 'c']))
  eq('null vs null', valoresIguais(null, null), true)
  eq('null vs ""', valoresIguais(null, ''), false)
  eq('null vs undefined', valoresIguais(null, undefined), false)
  eq('3 vs 3', valoresIguais(3, 3), true)

  console.log(falhas === 0 ? '\n✅ Todos os testes passaram.' : `\n❌ ${falhas} falha(s).`)
  process.exit(falhas === 0 ? 0 : 1)
}

main()
