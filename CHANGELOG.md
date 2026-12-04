# Changelog — calendZip

Documentação das mudanças feitas em sessão com Claude Code em **2026-07-07**.
Stack: Next.js 16 (App Router) · React 19 · TypeScript · Tailwind 4 + shadcn/ui (base-ui) · Supabase (Auth + Postgres + Storage) · SheetJS · @react-pdf/renderer · @dnd-kit.

## 🐛 Correção: o admin também pode aprovar (2026-12-04)

### O que
De **"Aguardando aprovação"**, o administrador não tinha **nenhuma** ação disponível
— o post ficava travado esperando o cliente, e o dono do produto precisava trocar de
conta para aprovar. Agora `aprovar` vale para os dois papéis.

### Por que
- `TRANSICOES` guardava um único `papel` por ação → `aprovar` era do cliente só
- O admin ficava sem botão nenhum na etapa que mais precisa de um dono
- A ação do admin salva as alterações pendentes antes de aprovar (igual a
  "Enviar para aprovação" e "Publicar"), então dá para corrigir o texto e aprovar
  em um passo só

### Mudanças
- **`lib/status.ts`**: `TRANSICOES[acao].papel` → `papeis: PapelFluxo[]`; `aprovar`
  passa a aceitar `['cliente', 'admin']`
- **`app/actions/calendario.ts`**: `aprovarPostagem` aceita admin e valida a
  transição com o papel de quem chamou
- **`components/calendario-cliente.tsx`**: o bloco do admin renderiza o botão
  "Aprovar postagem"; para o admin as alterações pendentes são salvas antes de
  aprovar (para o cliente continua bloqueado — salvar um pedido de alteração
  levaria o post para "Modificações pedidas" e ele sairia de "Aguardando aprovação")
- **Texto do fluxo no dialog do cliente**: a dica mandava o cliente
  "registrar em Modificações solicitadas o que quiser mudar" *antes de aprovar* —
  escrever nesse campo trava o botão de aprovar e, se for salvo, tira o post de
  "Aguardando aprovação". Agora separa os dois caminhos ("para aprovar, não
  precisa escrever nada; para pedir mudança, escreva e use Solicitar
  alterações"). A descrição de "Documentos da postagem" foi ajustada junto
- **"Aprovar postagem" nunca mais é bloqueado**: as alterações pendentes são
  salvas antes de aprovar (nota, texto etc.) e o texto de "Modificações
  solicitadas" é **descartado** — aprovar significa não ter pedido em aberto.
  O servidor limpa `entradas.modificacoes` na transição, para nenhum pedido
  sobreviver à aprovação. O aviso na UI diz o que vai acontecer
- **Lint**: `app/actions/admin.ts` — `calError` agora é `const` (o `let` era
  desnecessário; `calendario` continua mutável porque é reatribuído quando o
  calendário é criado no import). `npm run lint` fecha em 0 erros
- **Error boundary**: novos `app/error.tsx` e `app/global-error.tsx`. O projeto
  **não tinha nenhum** — qualquer exceção renderizava a tela em branco do Next.js
  ("o app caiu") sem caminho para voltar. Agora a tela mostra "Algo quebrou nesta
  tela", o código do erro e o botão "Recarregar a página". O caso mais comum é o
  deploy: a aba fica aberta com o bundle antigo, o clique manda para uma Server
  Action que não existe mais no servidor novo e a tela morre — recarregar resolve
- **Teste:** `scripts/test-fluxo-status.js` atualizado (68 asserções)

## 🔁 Fluxo de aprovação e publicação

### O que
O status da postagem deixa de ser um `<select>` livre e passa a ser um **fluxo de estados fechado**: `planejado → aguardando_aprovacao → (aprovado → publicado | modificacoes_pedidas → aguardando_aprovacao)`. Cada passo é uma **ação explícita** com guarda no servidor, e os dois lados passam a ver **o que está esperando por eles**.

### Por que
- O `<select>` permitia publicar uma postagem que o cliente nunca aprovou
- O cliente escrevia o pedido de alteração num campo e salvava — o status **não mudava**, então o admin não tinha como saber que havia um pedido
- O status `alterado` existia desde a primeira migration e **nunca era setado**; a métrica "Ajustes Solicitados" do cliente ficava sempre em zero
- Ninguém via "o que espera por mim": o kanban do admin é por **semana**, e os dashboards só contavam números

### Mudanças
- **Status:** entram `aguardando_aprovacao` e `modificacoes_pedidas`; sai `alterado` (migrado para `modificacoes_pedidas`)
- **`lib/status.ts`** (novo): fonte única de status, labels, cores, matriz de transições e regra de edição
- **Actions** (`app/actions/calendario.ts`): `enviarParaAprovacao`, `aprovarPostagem`, `solicitarAlteracoes`, `publicarPostagem` — cada uma valida papel e transição; `salvarAlteracoes` não aceita mais status no payload
- **Regra de edição:** colocar o criativo na postagem é o que a leva para `aguardando_aprovacao` — criativo = `documentos` (png, svg, mp4, html) **e/ou** `imagens` (capa e carrossel); é o "gera HTML e coloca no sistema, deixando o item no status (aguardando aprovação)" do fluxo. Escrever/limpar o pedido de alteração move a postagem para `modificacoes_pedidas` (também a partir de `aprovado` — a aprovação é retirada); editar uma postagem `aprovado` devolve ela para `aguardando_aprovacao`. A regra é calculada sobre o **diff real** (campo tocado e revertido não conta)
- **Campo `video_path` removido** (migration `0018`) — nunca foi usado (0 linhas preenchidas): sai do dialog, da tabela, do card do board, do export JSON e do tipo do banco. O vídeo agora entra como documento mp4 em `documentos`, que o cliente consegue abrir. `lib/copy-path.ts` (usado só para copiar o caminho do vídeo) foi deletado
- **UI admin:** bloco "Fluxo de aprovação" no dialog (ações contextuais por status, grudado no topo enquanto o dialog é rolado), board por status (`?view=board`), cards e listas por etapa no dashboard — com o **nome do cliente** em cada postagem (o dashboard agrega todos os calendários)
- **Deep link:** as postagens listadas no dashboard de fluxo abrem a postagem direto (`?entrada=<id>`, com `?id=<calendario>` para o admin_multi-cliente), em vez de só a listagem
- **UI cliente:** botões "Aprovar postagem" e "Solicitar alterações" (saem o `<select>` de aprovação), seção "Aguardando você" e métricas por etapa no dashboard
- **Auditoria:** eventos `entrada_enviada_aprovacao`, `entrada_modificacoes_pedidas`, `entrada_publicada`, `entrada_status_alterado`; `TIPO_EVENTO_LABELS` do histórico completa
- **Guardas:** `salvarAlteracoes` passa a rejeitar usuário inativo e detecta violação do CHECK de status (migration 0016 não aplicada) com mensagem acionável
- **Diff real:** `lib/valores.ts` (novo) — comparação por conteúdo usada pelo cliente e pelo servidor; sem isso, `documentos`/`imagens` (JSONB) eram comparados por referência e contavam como alteração sempre, o que derrubava o status de `aprovado` sem motivo
- **Resiliência:** as actions de fluxo e o salvamento caem para o modo degradado se a migration 0015 não estiver aplicada, sem deixar o status apontar para um dado que não foi gravado
- **Teste:** `scripts/test-fluxo-status.js` — 63 asserções sobre a matriz de transições, as ações por papel, as regras de edição do admin e do cliente, os rótulos e a comparação de valores (`node scripts/test-fluxo-status.js`)
- **Export/backup/PDF:** status exportado pelo label, e os 7 mapas duplicados de status passam a usar `lib/status.ts`

### Arquivos
- `lib/status.ts` — novo
- `supabase/migrations/0016_fluxo_aprovacao.sql` — novo
- `components/board-fluxo.tsx` — novo
- `components/calendario-cliente.tsx`, `components/calendario-view-toggle.tsx`, `components/kanban-card.tsx`, `components/backup-form.tsx`, `components/exportar-xlsx-client.tsx`, `components/pdf/backup-document.tsx`
- `app/actions/calendario.ts`, `app/actions/admin.ts`, `lib/events.ts`, `lib/supabase/database.types.ts`, `lib/backup-completo.ts`
- `app/(dashboard)/admin/page.tsx`, `app/(dashboard)/admin/alteracoes/page.tsx`, `app/(dashboard)/admin/calendarios/page.tsx`, `app/(dashboard)/cliente/page.tsx`
- `app/api/calendario/export/route.ts`
- `doc/FLUXO_APROVACAO.md` — novo · `doc/SPEC.md` §6 + ADR-05 · `doc/ARQUITETURA.md` §4/§5

## ✨ Kanban por semana (sessão de 2026-07-07, continuação)

### O que
View alternativa em **formato kanban** agrupando postagens por **semana** (Seg–Dom). Cards podem ser **arrastados entre colunas** para re-agendar (`data_post`). Disponível em `/admin/calendarios` e `/cliente/calendario` via **toggle (Tabela | Kanban)** que preserva a view de tabela como padrão.

### Por que
Tabela fica densa quando o calendário cresce. Kanban dá visão de fluxo temporal mais intuitiva e drag-and-drop torna reagendamento trivial.

### Fluxo
1. Admin/cliente acessa a página de calendário
2. Vê a tabela (default) ou clica na tab "Kanban"
3. URL muda para `?view=kanban` (compartilhável)
4. Vê colunas por semana, da mais antiga à mais futura, com scroll horizontal
5. Arrasta um card pra outra coluna → `data_post` atualiza otimista (rollback em erro)
6. Clica num card → abre o dialog de edição (mesmo da tabela)

### Estrutura do card
- Thumbnail 32×32 com fallback `ImageOff`
- Header: `#N · tema` (2 linhas max, ellipsis)
- Meta: `data · plataforma`
- Badge de status colorido: planejado (cinza), alterado (âmbar), publicado (verde)
- Cursor `grab` quando draggable

### Comportamento do drag
- **Otimista:** card muda de coluna na hora; erro → card volta com shake + toast
- **Preserva dia da semana:** era quarta → vai pra quarta da semana destino
- **Past weeks:** cursor `not-allowed`, drop rejeitado, cards desabilitados
- **Touch:** `activationConstraint: { distance: 6 }` no PointerSensor pra não conflitar com scroll

### Arquivos
- `lib/utils-semana.ts` — `inicioSemana`, `gerarSemanasDoIntervalo`, `agruparPorSemana`, `preservarDiaDaSemana`, `semanaPassada`
- `app/actions/calendario.ts` — + `reagendarEntrada(id, novaData)` com validação de passado e RLS
- `components/calendario-view-toggle.tsx` — Tabs Tabela/Kanban, atualiza URL `?view=`
- `components/calendario-kanban.tsx` — DndContext, colunas, filtro plataforma
- `components/kanban-card.tsx` — `useSortable`, card draggable
- `components/kanban-column.tsx` — `useDroppable`, coluna da semana
- `components/calendario-cliente.tsx` — + `viewMode?: 'table' | 'kanban'`
- `app/(dashboard)/admin/calendarios/page.tsx` — + `?view=` + toggle no header
- `app/(dashboard)/cliente/calendario/page.tsx` — mesmo
- `doc/KANBAN.md` — design completo

### Decisões importantes
- **Por semana** (Mon–Sun), não status/pilar/plataforma
- **Drag-and-drop** com @dnd-kit (funciona em Vercel serverless, sem deps nativas)
- **Toggle** (Tabela | Kanban) — view padrão continua tabela
- **Todas as semanas** com scroll horizontal (não janela fixa)
- **Admin E cliente podem arrastar** (decisão do usuário)
- **Bloquear drag pra passado** (não faz sentido re-agendar publicadas)
- **Sem reordenação** dentro da coluna (drag só muda de semana)
- **Filtro plataforma** dentro do kanban (não na tabela, feature do kanban)
- **Optimistic update** com rollback em erro
- **Registra alteração** na tabela `alteracoes` (diff `data_post`) para auditoria

### Dependência
- `@dnd-kit/core@^6.3.1` + `@dnd-kit/sortable@^10.0.0` + `@dnd-kit/utilities@^3.2.2` — ~30kb gzip, suporta touch, acessível (keyboard sensor)

### Limites
- **Sem undo/redo** (não-objetivo)
- **Sem drag multi-select** (não-objetivo)
- **Sem indicador de presença** (outra pessoa editando)
- **Filtro simples** só por plataforma; sem combinação com pilar

---

### O que
Admin gera um **PDF pesquisável** de um calendário em um intervalo de datas, faz **hard delete** dos mesmos dados do banco principal, e o PDF vai direto pro download. Sem persistência no servidor.

### Por que
Manter o banco de dados principal sempre enxuto. PDF fica na máquina do admin (organiza como quiser), e o texto nativo do PDF permite `Cmd+F` para pesquisar quando precisar revisitar conteúdo antigo.

### Fluxo
1. `/admin/backup` → seleciona cliente + data início + data fim
2. Confirma no dialog (aviso amarelo de delete permanente)
3. Server: lê entradas + alterações no intervalo → renderiza PDF → DELETE alteracoes → DELETE entradas → responde com o PDF
4. Browser baixa `backup-<slug>-<inicio>_<fim>.pdf`
5. Toast mostra quantas entradas e alterações foram removidas

### Estrutura do PDF
- **Capa** — cliente, calendário, período, gerado em/por, totais (postagens / alterações / imagens referenciadas)
- **Sumário** — tabela com #, data, plataforma, pilar, tema, status
- **Detalhe** — 1 página por postagem: campos completos + URLs das imagens + histórico de alterações

### Arquivos
- `app/api/backup/pdf/route.ts` — POST: query + render + delete + response
- `app/(dashboard)/admin/backup/page.tsx` — server component com lista de clientes
- `components/backup-form.tsx` — form com validação + dialog de confirmação + download via blob
- `components/pdf/backup-document.tsx` — layout do PDF (capa, sumário, detalhe)
- `lib/utils-backup.ts` — `slugifyCliente`, `formatarDataPtBr`, `nomeArquivoBackup`
- `app/(dashboard)/layout.tsx` — + "Backup PDF" no nav admin (ícone `FileDown`)
- `doc/BACKUP.md` — design completo (decisions, riscos, não-objetivos)

### Decisões importantes
- **Hard delete** (não soft): atende o objetivo de "banco pequeno". Soft delete foi rejeitado porque não encolhe
- **Sem persistência:** nada no Supabase Storage, Vercel Blob ou Postgres. PDF vai direto pro admin
- **Ordem do delete:** `alteracoes` primeiro (FK), depois `entradas`. PDF é gerado **antes** do delete
- **Texto nativo:** PDF renderiza `<Text>` real do @react-pdf/renderer → pesquisável
- **Validação:** `inicio <= fim`, ambos no formato `YYYY-MM-DD`
- **Stats no header:** `X-Backup-Stats` (JSON) com contagem de removidos, exibido no toast
- **Content-Disposition:** suporta UTF-8 (`filename*`) pra nomes com acento

### Dependência
- `@react-pdf/renderer@^4.5.1` — declarativo (componentes React → PDF), funciona em Vercel serverless, texto nativo

### Limites
- **Sem restauração a partir do PDF** (não-objetivo)
- **Sem logs de auditoria** centralizados (admin guarda o arquivo)
- **Sem limite explícito de tamanho** — para calendários muito grandes (>500 posts), considerar paginar o PDF
- **Imagens não embutidas no PDF** — só as URLs (admin baixa separadamente se quiser)

---

---

## 📐 Regra de tamanho de preview (referência rápida)

| Local | Tamanho do preview | Por quê |
|---|---|---|
| `Visualizar Calendários` (tabela) | **32×32** (h-8 w-8) | Visão geral rápida, lista densa |
| `Editar postagem` (dialog) | **540×540** (50% de 1080×1080) | Detalhe da imagem ao editar |
| `Exportar imagens` (seleção) | **540×540** (50% de 1080×1080) | Conferir antes de baixar |

> A imagem **real no Storage permanece intacta** — só o `<img>` é dimensionado, com `object-cover`. O zoom é 50% do tamanho de post esperado (1080×1080 padrão Instagram), não 50% do tamanho real do arquivo.

---

## 🐛 Bugfixes

### 1. Imagens não persistiam ao salvar entradas

**Sintoma:** Cliente fazia upload de imagens, clicava em "Salvar alterações", os arquivos iam pro Storage, mas o array `entradas.imagens` no banco continuava vazio. Após refresh, a contagem voltava a 0 e o ícone da imagem aparecia quebrado.

**Causa raiz:** `app/actions/calendario.ts:salvarAlteracoes` reconstruía o payload do `upsert` listando campo a campo e **esquecia `imagens`**. Os bytes ficavam orfãos no bucket.

**Fix:** Adicionado `imagens: alt.campos.imagens ?? atual.imagens` no objeto do `upsert`.

### 2. Célula "Imagens" na tabela (admin/calendarios)

**Sintomas:**
- Ícone da imagem aparecia quebrado quando a URL era inválida
- Contagem parecia errada (mostrava 0 mesmo após upload recente)
- Badge `+N` (`+1`, `+3`) ao lado da thumbnail confundia mais do que ajudava

**Causa raiz:** Imagens órfãs no Storage (de uploads feitos antes do fix #1) + UX do badge.

**Fix:**
- Extraído sub-componente `ImagensCell` com fallback `ImageOff` (`onError` → placeholder)
- Filtragem de URLs inválidas (`normalizarImagens` em `components/calendario-cliente.tsx`)
- Removido badge `+N` (só número agora)
- Reflete estado pendente: `edicoes[entrada.id]?.imagens ?? entrada.imagens`
- Bolinha âmbar (`bg-amber-500`) indica alteração não salva
- `useEffect` reseta `imgError` quando a URL da capa muda

### 3. Tamanho de visualização das imagens no dialog

**Solicitação:** Imagens no carrossel do dialog devem aparecer do mesmo tamanho, 50% do post (1080×1080 → 540×540), independente do tamanho real do arquivo.

**Fix:** `DialogImage` usa `aspect-square w-[540px] max-w-full`. Container ganhou `overflow-x-auto` para mobile. Imagem real no Storage não é alterada.

**Decisão final (resumo da sessão):** A regra 50% aplica-se a **dois lugares** (dialog e export), mas **NÃO** à tabela do Visualizar Calendários (mantida em 32×32 para visão geral densa). Ver tabela no topo deste changelog.

### 4. Dropdowns mostravam ID ao invés do nome

**Sintoma:** No `Select` de cliente, o trigger mostrava o UUID (`09fe3240-...`) em vez do nome.

**Causa raiz:** O shadcn Select deste projeto é baseado em `@base-ui/react` (não Radix). O `SelectValue` da base-ui precisa do label passado como **children** — sem isso, mostra o `value` (que é o ID).

**Fix:** Computar `selectedLabel` no parent e passar como children do `SelectValue` em 4 dropdowns:
- `SelectCliente` (Visualizar Calendários)
- `ExportarXlsxClient`
- `ExportarImagensClient`
- `ImportarForm`

```tsx
<SelectValue placeholder="Selecione um cliente">
  {selectedLabel}
</SelectValue>
```

### 5. Cabeçalho ausente nas páginas de export

**Solicitação:** Páginas de export não mostravam `Calendário X / Proprietário: Y` como `/admin/calendarios`.

**Fix:** Adicionado bloco idêntico nas 2 páginas (`components/exportar-xlsx-client.tsx` e `components/exportar-imagens-client.tsx`):

```tsx
{selectedCalendario && (
  <div className="border-b pb-4">
    <h2 className="text-xl font-medium text-foreground">
      {selectedCalendario.titulo}
    </h2>
    <p className="text-sm text-muted-foreground">
      Proprietário: {selectedCalendario.clientes?.nome || 'N/A'}
    </p>
  </div>
)}
```

### 6. Títulos `h1` pequenos

**Solicitação:** Títulos das páginas pouco visíveis.

**Fix:** `text-2xl font-semibold` → `text-3xl font-bold tracking-tight` em 9 páginas (todas do dashboard).

---

## ✨ Features

### 1. Exportação de imagens (zip) preservando qualidade original

**O que:** Permite baixar todas as imagens de um calendário (ou seleção específica) como um `.zip`, com a **qualidade original** do arquivo no Storage (MD5 idêntico, sem re-encoding).

**Estrutura do zip:**
```
calendzip-imagens-2026-07-07.zip
├── Alekcey/
│   ├── 001_Por-que-perfis-medicos..._1.png
│   ├── 001_Por-que-perfis-medicos..._2.png
│   ├── 002_O-paciente-pesquisa..._1.png
│   └── ...
├── Lucas-Dall-Stella/        (vazio se sem imagens)
└── manifest.json             # mapeamento entradaId → numero/tema/arquivos
```

**Arquivos:**
- `app/api/calendario/export-images/route.ts` — `GET` (calendário inteiro) e `POST { urls: string[] }` (seletivo)
- `lib/utils-storage.ts` — `extrairPathStorage()`, `sanitizarNomeArquivo()`

**Dependência:** `jszip@^3.10.1` (pura JS, sem deps nativas).

**Segurança:** Cliente só pode exportar URLs do próprio calendário (validado via JOIN com `calendarios.cliente_id`).

### 2. Exportação xlsx com seleção de entradas

**O que:** Download de planilha com as colunas: `Nº, Data, Plataforma, Pilar, Tema, Objetivo, Formato, Gancho, Legenda Completa, CTA, Compliance, Status`.

**Arquivos:**
- `app/api/calendario/export/route.ts` — `GET` (tudo) e `POST { entradaIds: string[] }` (seletivo)
- Entradas ordenadas por `numero` no servidor

### 3. Páginas dedicadas de seleção (admin)

**Solicitação original:** Botão de export não deve ficar em "Visualizar Calendários" — deve ser por cliente, com escolha de quais entradas/imagens exportar.

**Páginas criadas:**
- `/admin/exportar-xlsx` → `components/exportar-xlsx-client.tsx`
- `/admin/exportar-imagens` → `components/exportar-imagens-client.tsx`

**Padrão comum:**
- Cliente selector (com cookie de "último selecionado")
- Cabeçalho `Calendário X / Proprietário: Y`
- Action bar sticky com contador "X de Y selecionadas" + Selecionar/Desmarcar todas + Exportar
- Tabela (xlsx) ou grid de imagens (imagens) com checkbox por item
- Botão Exportar com spinner + toast de sucesso/erro
- Header grande `text-3xl font-bold`

### 4. Cookie "último cliente selecionado" (admin)

**Problema:** Admin trocava de cliente numa página, navegava pra outra, e a nova página sempre abria no primeiro calendário cadastrado.

**Solução:** Cookie `adminSelectedCliente` (1 ano, `SameSite=Lax`).

**Ordem de prioridade em cada página admin:**
1. `?id=xxx` (ou `?clienteId=xxx`) na URL
2. Cookie `adminSelectedCliente`
3. Primeiro calendário cadastrado

**Validação:** Se o cookie tem ID de cliente deletado, cai no fallback (primeiro calendário).

**Arquivos:**
- `lib/utils-cliente.server.ts` — `getSelectedClienteServer()` (server-only)
- `lib/utils-cliente.ts` — `setSelectedClienteClient()`, `getSelectedClienteClient()`

**Por que dois arquivos:** `next/headers` `cookies()` é server-only. Cliente components só podem usar `document.cookie`. Separar evita o erro de build.

### 5. Nav lateral admin atualizado

- ➕ "Exportar xlsx" (ícone `Download`)
- ➕ "Exportar imagens" (ícone `ImageDown`)
- Removido botão de export do header de `/admin/calendarios` (movido para as novas páginas)

---

## ♻️ Refactor / Infra

### 1. Prevenção de imagens órfãs no `salvarAlteracoes`

**Antes:** Usuário removia imagem pelo dialog → array no DB atualizava, mas o arquivo continuava no bucket.

**Depois:** `salvarAlteracoes` calcula o diff de `imagens` (URLs que existiam antes e não existem mais) e apaga do Storage via `createAdminClient().storage.remove(paths)`.

- Best-effort: se o `storage.remove` falhar, o save não é desfeito (apenas loga)
- Refatoração: helper `extrairPathStorage()` extraído para `lib/utils-storage.ts` (compartilhado entre action e route handler)

### 2. Helper compartilhado `normalizarImagens`

Lida com diferentes shapes do campo `imagens`:
- `string[]` (esperado)
- `null` / `undefined`
- PostgreSQL array literal: `'{url1,url2}'`
- JSON string: `'["url1","url2"]'`

Usado em `components/calendario-cliente.tsx` (UI) e indiretamente no cálculo do diff no servidor.

### 3. Sub-componente `DialogImage`

Extraído do JSX inline do dialog. Cada `<img>` no carrossel agora tem:
- `onError` → fallback com ícone `ImageOff` + texto "Indisponível"
- Hover overlay com botão "Remover" e badge de índice

### 4. Refator de `salvarAlteracoes`

Reorganizado:
- Busca de entradas atuais (mapa por id)
- Validação (cliente não pode mudar status)
- Cálculo de `updates` com merge inteligente
- **NOVO:** Cálculo de `arquivosParaRemover` (diff de imagens)
- `upsert`
- **NOVO:** Remoção do Storage (best-effort)
- Registro de histórico (`alteracoes`)
- Notificações pendentes

---

## 📂 Scripts / Testes

Todos em `app/scripts/`:

| Script | Função |
|---|---|
| `debug-imagens.js` | Inspeção: lista calendarios, contagem de imagens, formato do campo `imagens` |
| `cleanup-orphan-images.js` | **DRY-RUN / `--delete` / `--yes`**: varre bucket, cruza com DB, remove arquivos não referenciados |
| `test-diff-imagens.js` | Teste unitário de `extrairPathStorage` (5 casos) + diff de URLs (3 cenários) |
| `test-export-images.js` | Gera zip localmente sem precisar de dev server, valida estrutura e contagem |
| `test-export-xlsx-selective.js` | Gera xlsx com subset de entradas, valida cabeçalhos e ordenação |
| `test-cliente-cookie.js` | Simula fluxo de seleção de cliente + edge cases (cookie órfão, sem cookie) |
| `test-storage-cleanup.js` | **Requer dev server**: teste end-to-end do fluxo upload→save→remove→cleanup |

**Uso típico:**
```bash
# Verificar se há órfãs (não apaga nada)
node scripts/cleanup-orphan-images.js

# Apagar de verdade (pede confirmação)
node scripts/cleanup-orphan-images.js --delete

# Apagar sem confirmação
node scripts/cleanup-orphan-images.js --delete --yes
```

---

## 📁 Arquivos modificados / criados

### Criados
- `lib/utils-storage.ts`
- `lib/utils-cliente.ts`
- `lib/utils-cliente.server.ts`
- `components/exportar-xlsx-client.tsx`
- `components/exportar-imagens-client.tsx`
- `app/(dashboard)/admin/exportar-xlsx/page.tsx`
- `app/(dashboard)/admin/exportar-imagens/page.tsx`
- `app/api/calendario/export-images/route.ts` (POST)
- `scripts/cleanup-orphan-images.js`
- `scripts/test-diff-imagens.js`
- `scripts/test-export-images.js`
- `scripts/test-export-xlsx-selective.js`
- `scripts/test-cliente-cookie.js`
- `scripts/test-storage-cleanup.js`
- `app/CHANGELOG.md` (este arquivo)

### Modificados
- `app/actions/calendario.ts` — adicionou `imagens` no upsert, cleanup de Storage no save, importou `extrairPathStorage` do helper compartilhado
- `app/api/calendario/export/route.ts` — extraiu `buildXlsx()` helper, adicionou `POST { entradaIds }`
- `app/(dashboard)/admin/calendarios/page.tsx` — lê cookie como default, removido `ExportButton`
- `app/(dashboard)/layout.tsx` — nav admin: + "Exportar xlsx" + "Exportar imagens"
- `app/(dashboard)/admin/page.tsx` — h1 maior
- `app/(dashboard)/admin/usuarios/page.tsx` — h1 maior
- `app/(dashboard)/admin/importar/page.tsx` — h1 maior
- `app/(dashboard)/admin/alteracoes/page.tsx` — h1 maior
- `app/(dashboard)/cliente/page.tsx` — h1 maior
- `app/(dashboard)/cliente/calendario/page.tsx` — h1 maior
- `components/calendario-cliente.tsx` — `ImagensCell` extraído, `DialogImage` extraído, `normalizarImagens` helper, valor 540×540
- `components/select-cliente.tsx` — passa `selectedLabel` ao `SelectValue`, grava cookie no change
- `components/importar-form.tsx` — passa label ao `SelectValue`
- `package.json` / `package-lock.json` — adicionou `jszip@^3.10.1`

### Continuação: regra de tamanho de preview

Aplicada a regra 50% na página de export. Tabela do Visualizar Calendários confirmada em 32×32 (não muda).

- `components/exportar-imagens-client.tsx` — grid de seleção mudou para `grid-cols-1 sm:grid-cols-2 lg:grid-cols-3`, cada `<label>` agora `aspect-square w-[540px] max-w-full`

**Revertido (decisão final):** tentativa de aplicar 540×540 na célula da tabela — revertido porque torna a row gigante e polui a visão geral. Tabela fica em 32×32.

---

## 🔜 Follow-ups sugeridos

1. **Prevenção de órfãs em outros fluxos:** Quando o usuário deleta uma entrada inteira (não tem UI ainda), ou quando um cliente é excluído, o Storage ainda tem os arquivos. A deleção de cliente no `excluirUsuarioECliente` (em `app/actions/admin.ts`) já cascateia calendarios/entradas via FK, mas não apaga os arquivos do bucket.

2. **Página de export para o cliente (`/cliente/exportar-*`):** Hoje o cliente só tem o botão simples no calendar page (export all). Para paridade com o admin, criar seleção dedicada.

3. **Streaming do zip para calendários grandes:** O JSZip bufferiza tudo em memória. Para clientes com 100+ imagens, considerar streaming.

4. **`onError` em mais lugares:** Adicionado nas imagens da tabela e do dialog, mas falta em avatares, logos, etc. (audit visual).

5. **Testes automatizados (Vitest):** Temos scripts `.js` ad-hoc. Migrar para `vitest` (skill `vitest-skill` disponível) para rodar em CI.

6. **Teste de carga do cleanup:** O `cleanup-orphan-images.js` funciona com 55 arquivos, mas precisa ser validado com 10k+ para garantir que não estoura memória ou timeout.

7. **Logs estruturados:** Console.error em vários lugares. Migrar para um logger com níveis (info/warn/error) e contexto.

8. **Remover o `ExportButton` solto de `/admin` (dashboard):** Ainda existe, hoje só exporta o primeiro calendário ou todos. Substituir pelo novo fluxo de seleção.

---

## 🔬 Skills / Metodologia usada

- `ui-ux-pro-max` — guidelines de design (botões, ícones, contraste, etc.)
- `debugging-code` — processo de debugging interativo
- `bug-hunter` — reproduzir → evidência → hipótese → causa raiz → fix
- `diagnosing-bugs` — feedback loop apertado, bisection, hypothesis testing
- `doc-coauthoring` — este changelog
- Supabase queries via service_role key do `.env.local` (com cuidado para não commitar)

---

## 📊 Métricas da sessão

- **Builds executados:** ~25 (todos OK)
- **Testes de regressão:** 5 scripts, ~12 cenários
- **Órfãs removidas no início:** 45 de 55 arquivos
- **Storage final:** 10 arquivos / 10 URLs no DB (0 órfãs)
- **Tamanho do zip de teste:** 18.4MB (11 imagens, byte-perfect MD5 contra o Storage)
- **Rotas adicionadas:** 2 (export-xlsx POST, export-images POST)
- **Páginas adicionadas:** 2 (`/admin/exportar-xlsx`, `/admin/exportar-imagens`)
- **Componentes adicionados:** 4 (`ExportarXlsxClient`, `ExportarImagensClient`, `ImagensCell`, `DialogImage`)
- **Helpers compartilhados:** 4 (`utils-storage.ts`, `utils-cliente*.ts`, `normalizarImagens`, `sanitizarNomeArquivo`)
- **Reverts:** 1 (tentativa de 540×540 na tabela → voltou a 32×32)
- **Linhas de changelog:** ~320 (este arquivo)

---

## ✨ Kanban — iterações subsequentes (mesma sessão)

### v2 — Cards arrastáveis
- Movido `{...attributes} {...listeners}` do botão do grip para o card inteiro
- `cursor: grab` / `cursor: grabbing` em todo o card
- Hint no header: "Arraste entre semanas ou sobre outro card para re-agendar (data + hora). Clique para editar."
- `distance: 6` do PointerSensor preserva click vs drag (mover < 6px = click no dialog)

### v3 — Badges coloridos por plataforma (cores de marca)
- Instagram/Stories/Reels: badge gradient `#F58529 → #DD2A7B → #8134AF`
- LinkedIn: badge sólido `#0A66C2`
- Outras: muted
- Detecção por regex case-insensitive em `lib/utils-plataforma.ts`

### v4 — Card com tint + borda colorida
- Instagram: cardBg gradient `orange/pink/purple` 10% opacity, borda `pink-500/40`
- LinkedIn: cardBg `blue-500/10`, borda `blue-500/40`

### v5 — Cores sólidas pastéis (sem degradê)
- Instagram: badge `bg-pink-500`, card `bg-pink-100`, borda `border-pink-300`
- LinkedIn: badge `bg-blue-600`, card `bg-blue-100`, borda `border-blue-300`
- Dark mode: `dark:bg-pink-950/30` etc.

### v6 — Hora prevista + drop intra-semana
- Migration `0007_add_hora_prevista.sql`: coluna `hora_prevista TIME NOT NULL` (sem DEFAULT, app fornece)
- Entradas existentes recebem `'12:00:00'`
- Index composto `(calendario_id, data_post, hora_prevista)`
- `reagendarEntrada(id, novaData, novaHora?)` — valida formato, registra diff em `alteracoes`
- Drop sobre outro card (intra-semana): A e B ficam com data de B; A recebe hora de B − 1h
- Drop em coluna (cross-semana): preserva dia da semana, hora fica igual
- Detecção via `entradaPorId(entradas, overId)` para diferenciar card vs coluna
- Ordenação: `data_post, hora_prevista, numero`
- Card mostra data + 🕐 hora
- Dialog tem campo `<input type="time">` ao lado da data
- Toast inteligente: mostra data+hora, só data, ou só hora

### v7 — Admin pode editar semanas passadas
- `CalendarioKanban` aceita prop `isAdmin`
- `disabled` do card: `isPending || (isPast && !isAdmin)`
- Drag logic pula check de semana passada se admin
- Cliente continua bloqueado em semanas passadas (não faz sentido reagendar)
- Past week do admin: `opacity-90` em vez de `opacity-60` (sutil, não parece disabled)

### Arquivos finais da feature
- `lib/utils-semana.ts` (cálculos de semana, `subtrairHora`, `agruparPorSemana` com sort por hora)
- `lib/utils-plataforma.ts` (cores sólidas pastéis com dark mode)
- `app/actions/calendario.ts` (`+reagendarEntrada(id, novaData, novaHora?)`)
- `components/calendario-kanban.tsx` (drop cross + intra semana, isAdmin)
- `components/kanban-card.tsx` (draggable, hora visível, cores pastel)
- `components/kanban-column.tsx` (droppable, opacity por isAdmin)
- `components/calendario-view-toggle.tsx` (Tabs Tabela | Kanban)
- `components/calendario-cliente.tsx` (`+viewMode`, `+hora_prevista` no dialog)
- `app/(dashboard)/admin/calendarios/page.tsx` (`+?view=`, + toggle)
- `app/(dashboard)/cliente/calendario/page.tsx` (mesmo)
- `supabase/migrations/0007_add_hora_prevista.sql` ⚠️ **aplicar manualmente no Supabase**
- `lib/supabase/database.types.ts` (`+hora_prevista` em Row/Insert/Update)

## 🖼️ Backup PDF: imagens embutidas (sessão de 2026-07-08)

### O que
Backup PDF agora embute as imagens de duas formas:
- **Thumbnail no corpo** de cada post (4:3, 280×210pt, JPEG q80) — visível inline
- **Originais como anexo** do PDF (tamanho/qualidade preservados, PNG/JPG/WebP) — extraível pelo painel de anexos do reader

### Por que
O backup original listava só URLs do Supabase. Se o admin limpasse o Storage depois, o PDF ficava com refs quebradas. Agora o PDF é self-contained: thumbnails dão contexto visual e os originais ficam disponíveis para extração em alta qualidade.

### Fluxo
1. Admin gera backup (mesmo fluxo de antes)
2. Route handler faz fetch de cada URL no Supabase (paralelo, 5 simultâneas)
3. `sharp` gera thumbnail 1200×900 (4:3, `fit: 'cover'`)
4. Buffer original é preservado (sem resize, sem recompressão)
5. `@react-pdf/renderer` renderiza o PDF com thumbnails no corpo
6. `pdf-lib` carrega o buffer gerado e anexa cada original via `pdfDoc.attach()`
7. PDF final é retornado com ambos: corpo visual + anexos embedded

### Nomenclatura dos anexos
- `post-001_1_alekcey-post-1234.png` (padded numero, idx, basename original)
- Descrição inclui: `Post #N · WxHpx · KB/MB`

### Edge cases tratados
- Imagem que falha o fetch (timeout 15s, 404, formato inválido): vira `null` e cai no fallback "Imagem indisponível: {url}" no corpo, sem anexo
- MIME type detectado via magic bytes (PNG/JPEG/GIF/WebP) com fallback pela extensão da URL
- MIME type passado ao `pdfDoc.attach()` para o reader abrir corretamente

### Arquivos finais da feature
- `lib/image-processor.ts` (novo: fetch + sharp + detecção MIME + nome do arquivo)
- `app/api/backup/pdf/route.ts` (processa imagens, renderiza PDF, anexa originais)
- `components/pdf/backup-document.tsx` (usa `thumbnail`, mostra aviso de anexos na capa)
- `package.json` (`+pdf-lib`)

---

## ✨ Briefing — campo de produção (sessão de 2026-07-11)

### O que
Novo campo TEXT `briefing` na tabela `entradas`, posicionado entre `legenda` e `cta` em todo o app (UI, xlsx, exports, backups). Guarda **instruções de produção** do conteúdo — público-alvo, pontos a destacar, referências, restrições — que auxiliam o admin na hora de produzir a `legenda_final` e a versão final do post.

### Por que
A `legenda` é o texto final (rascunho) do post. Mas cliente e admin precisavam de um espaço separado para **orientar a produção** do conteúdo sem ter que mexer na legenda em si. Isso evita a confusão de "o cliente editou a legenda ou só anotou uma instrução?".

### Diferença para campos vizinhos
| Campo | Quem edita | Onde mora |
|---|---|---|
| `legenda` | cliente + admin | Aba "Calendário" (rascunho final) |
| **`briefing`** *(novo)* | **cliente + admin** | **Aba "Calendário" (instruções)** |
| `legenda_final` | admin | Aba "Post pronto" (produto final) |
| `compliance` | cliente + admin | Aba "Calendário" (notas CFM) |

### Posicionamento
- **No diálogo Editar postagem**: novo `<Textarea rows={4}>` entre "Legenda completa" e "CTA", fundo `bg-teal-500/5` (diferencia visualmente de legenda cyan e CTA orange)
- **No xlsx de import/export**: nova coluna "Briefing" (índice 10) entre "Legenda Completa" e "CTA", total de colunas 13 → 14
- **No PDF de backup**: bloco condicional entre Legenda completa e CTA (só renderiza se preenchido)
- **No JSON de backup completo e no JSON individual da entrada**: campo `briefing` em ambos

### Decisões
- **TEXT NULL** (não obrigatório): xlsx antigos (sem a coluna) continuam importando normalmente — `get('Briefing')` retorna `undefined` e vira `null` via fallback
- **Aba "Calendário"** (não "Post pronto"): briefing é conteúdo de planejamento, fica visível para cliente e admin igual a `legenda`/`compliance`
- **Não conta no "tem post pronto"**: o badge "Post" continua dependendo de `legenda_final` / `hashtags` / `slides_json` (campos do admin na aba "Post pronto")
- **Cor `bg-teal-500/5`**: distinta das outras textareas (cyan=legenda, orange=CTA, slate=compliance, rose=gancho)

### Arquivos
- `supabase/migrations/0013_add_briefing.sql` (novo) — `ADD COLUMN IF NOT EXISTS briefing TEXT` + COMMENT
- `lib/supabase/database.types.ts:110/134/159` — Row/Insert/Update
- `app/actions/admin.ts:686` — leitura opcional da coluna "Briefing" no xlsx
- `app/actions/calendario.ts:152` — `briefing` no payload de `salvarAlteracoes`
- `app/components/calendario-cliente.tsx:793-809` — `<Textarea>` Briefing (Calendário)
- `app/api/calendario/export/route.ts` — type + coluna "Briefing" no xlsx export
- `app/api/backup/pdf/route.ts` — `EntradaCompleta` + `select` + JSON serializado
- `lib/backup-completo.ts` — type `ExportCompleto.entradas` + `select`
- `components/pdf/backup-document.tsx` — bloco condicional entre Legenda completa e CTA
- `lib/export-entrada.ts:66` — `briefing` no JSON individual
- `doc/calendario_teste_new.xlsx` — nova coluna "Briefing" (índice 9)
- `doc/MIGRACAO_BRIEFING.md` (novo) — documentação completa

---

## 🐛 Confirmação obrigatória ao excluir postagem (sessão de 2026-07-11)

### Sintoma
Ícone de lixeira na tabela de postagens (admin) abria um padrão "2 cliques" inline: o primeiro clique no `Trash2` transformava o botão em `variant="destructive"` no mesmo local, e um segundo clique excluía. Era fácil confirmar por acidente — especialmente quando se queria só editar a entrada.

### Fix
Substituído o padrão 2-cliques por um **Dialog modal** dedicado (`AlertTriangle` + texto explicando o que será removido + botões "Cancelar" / "Excluir definitivamente").

- ESC ou click fora do modal cancela (comportamento nativo do `Dialog` da base-ui)
- O dialog mostra qual postagem será excluída (nº + tema) e o que será removido (postagem, imagens no Storage, histórico de alterações, notificações)
- O botão "Excluir definitivamente" continua `variant="destructive"` e fica `disabled` enquanto a action está em andamento

### Arquivo
- `app/components/calendario-cliente.tsx` — removido o ternário inline do botão de lixeira, adicionado novo `<Dialog>` no rodapé do componente (ao lado do Dialog de edição)

---

## 🗑️ Fim do "Post pronto" — consolidação em uma aba (sessão de 2026-07-11)

### Contexto
O app tinha 2 abas no diálogo Editar postagem: **Calendário** (rascunho da legenda, CTA, compliance, briefing, imagens, vídeo) e **Post pronto** (legenda final, hashtags e slides do carrossel — admin-only). Isso:
- confundia o cliente (alguns campos "do post" só apareciam para admin);
- exigia que o admin "produzisse" a `legenda_final` mesmo quando a versão final já era o que estava em `legenda`;
- dava 2 botões "Salvar" no mesmo diálogo, com escopos diferentes.

### O que mudou
- **Removida a aba "Post pronto"** — o diálogo agora tem 1 única aba "Calendário" com todos os campos visíveis para cliente e admin.
- **Removida a coluna `entradas.legenda_final`** (TEXT) — o que era salvo aqui já é a própria `legenda`, que agora representa o texto final do post.
- **Removida a coluna `entradas.slides_json`** (JSONB) e o índice GIN associado — a descrição de cada slide do carrossel agora vai em **texto livre dentro de `briefing`** (o campo já existia desde a migration `0013`).
- **Removida a server action `salvarPostCompleto`** — não há mais um fluxo separado de "salvar post pronto". Tudo é salvo pelo fluxo único `salvarAlteracoes`.
- **Movido `hashtags` para a aba Calendário** — antes ficava em "Post pronto" (admin-only), agora é um Textarea logo após `briefing`, visível para todos.
- **Removido o badge "Post"** da tabela principal e do kanban (dependia de `temPostPronto`/`contarSlidesPost`, que não fazem mais sentido).
- **Briefing ficou maior** (`rows={4}` → `rows={6}`) — agora comporta também a descrição dos slides, e o helper text menciona isso.

### Decisões
- `hashtags` **fica no banco** (continua sendo importado/exportado via xlsx, é dado útil), só mudou de aba na UI.
- `legenda` (rascunho do xlsx) agora é a "fonte da verdade" do texto do post. Se houver divergência com a antiga `legenda_final`, assume-se que a versão do xlsx / campo `legenda` é a final.
- **Nada de migração de dados**: registros antigos que tinham `legenda_final` preenchido NÃO são migrados para `legenda`. A perda é aceita (assume-se que eram duplicatas).
- **Ordem de deploy**: 1) deploy do código novo (esta versão) → 2) aplicar `0014_remove_post_pronto.sql` no Supabase. Inverter essa ordem quebra a aba "Post pronto" com erro de coluna inexistente.

### Arquivos
- `supabase/migrations/0014_remove_post_pronto.sql` (novo) — `DROP COLUMN legenda_final, slides_json` + `DROP INDEX idx_entradas_slides_gin`
- `lib/supabase/database.types.ts` — remove `Slide` type + `legenda_final`/`slides_json` de Row/Insert/Update
- `app/actions/calendario.ts` — remove `salvarPostCompleto` + `PostCompletoPayload`; **adiciona `hashtags`** ao payload de `salvarAlteracoes` (agora editável na aba Calendário)
- `app/components/calendario-cliente.tsx` — remove state/funções de post pronto, remove Tabs, remove badge "Post" da tabela, aumenta briefing, move hashtags para aba Calendário
- `app/components/kanban-card.tsx` — remove badge "Post" e campos `legenda_final`/`hashtags`/`slides_json` do type
- `lib/utils-plataforma.ts` — remove `temPostPronto`, `contarSlidesPost` e type `EntradaResumoPost`
- `lib/events.ts` — remove `'post_atualizado'` do union `TipoEvento`
- `lib/backup-completo.ts` — type `ExportCompleto.entradas` (sem `legenda_final`/`slides_json`)
- `lib/export-entrada.ts` — remove `legenda_final` e `slides_json` do JSON individual
- `app/api/backup/pdf/route.ts` — `EntradaCompleta` + select + JSON sem os campos removidos
- `app/components/pdf/backup-document.tsx` — type local sem os campos removidos
