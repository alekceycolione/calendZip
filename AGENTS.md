<!-- BEGIN:nextjs-agent-rules -->
# This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` before writing any code. Heed deprecation notices.
<!-- END:nextjs-agent-rules -->

# calendZip — Notas para agentes >>>>>

## Stack

- Next.js 16 (App Router, Turbopack)
- React 19
- TypeScript
- Tailwind CSS 4 + shadcn/ui
- Supabase (Auth + Postgres)
- SheetJS (`xlsx`) para import/export

## Convenções do projeto

- Use Server Actions para mutações de dados; Route Handlers apenas para downloads/upload de arquivos.
- Autenticação e autorização devem ser verificadas em Server Actions e Route Handlers (não confie apenas no Proxy).
- Proxy (`proxy.ts`) redireciona usuários não autenticados, mas a lógica de segurança final fica na camada de dados.
- Todos os clientes Supabase usam o tipo `Database` em `lib/supabase/database.types.ts`.
- Cores e tipografia seguem o design system gerado em `design-system/calendzip-dashboard/MASTER.md`.

## Componentes de formulário (Base UI / shadcn)

A camada `components/ui/*` é shadcn-style mas usa **Base UI** (`@base-ui/react`) por baixo, não Radix. As APIs divergem do Radix — leia `node_modules/@base-ui/react/<componente>/<Componente>.d.ts` antes de usar.

### `Input` — use `onValueChange`, NÃO `onChange`

O `Input` do Base UI sobrescreve o `onChange` nativo internamente. O callback do React para mudança de valor é `onValueChange`:

```tsx
// ✅ correto
<Input value={x} onValueChange={setX} />

// ✅ correto (com transformação)
<Input value={x} onValueChange={(v) => setX(v.toUpperCase())} />

// ❌ silenciosamente quebrado — onChange é ignorado, estado nunca atualiza
<Input value={x} onChange={(e) => setX(e.target.value)} />
```

A assinatura é `onValueChange: (value: string, eventDetails) => void`. Você recebe **apenas o valor** (string), não o `e.target`.

### File inputs — use `<input type="file">` nativo

O Base UI Input não expõe `e.target.files` — `onValueChange` só passa o path string, e o `onChange` é sobrescrito. Para uploads, use `<input type="file">` nativo com a mesma classe do shadcn Input:

```tsx
<input
  type="file"
  accept="image/png, image/jpeg"
  multiple
  onChange={handleUpload}  // handler recebe ChangeEvent<HTMLInputElement> nativo
  className="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm ring-offset-background file:border-0 file:bg-transparent file:text-sm file:font-medium placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50"
/>
```

### Outros componentes que seguem o mesmo padrão `onValueChange`

- `Select.Root` → `onValueChange`
- `Switch.Root` → `onCheckedChange`
- `Checkbox.Root` → `onCheckedChange`

### Componentes que NÃO são Base UI (ok usar `onChange`)

- `Textarea` (wrapper em `<textarea>` nativo)
- `<select>` nativo
- `<input type="checkbox">` nativo (em tabelas/listas)
- `Button` (`onClick`)
- `Dialog` (`onOpenChange`)

## Variáveis de ambiente

Ver `/.env.local.example`.

## Banco de dados

Migrations em `/supabase/migrations/`. O schema inclui RLS para isolamento por cliente.

## Audit log (toda ação do sistema deve ser registrada)

Duas tabelas distintas para coisas diferentes:

- **`alteracoes`** → mudanças em **uma entrada específica** (diff campo a campo, FK para `entradas`). É deletada em CASCADE quando a entrada some.
- **`eventos`** → **ações do sistema** como um todo: backup gerado, usuário criado, importação, etc. Tabela imutável (RLS bloqueia UPDATE/DELETE), FK opcional para `usuarios`.

**Quando usar qual:**
- Editou campos de uma entrada? → `alteracoes` (criado automaticamente pelo `calendario-cliente.tsx`)
- Fez qualquer outra coisa (backup, criar/excluir usuário, importar, reagendar)? → `eventos`

**Helper** em `lib/events.ts`:
```ts
import { registrarEvento } from '@/lib/events'

await registrarEvento({
  tipo: 'backup_gerado',                  // ver TipoEvento no lib/events.ts
  descricao: 'Backup de Cliente X (01/05 → 30/05)',
  usuarioId: profile.id,                  // id do auth.users, ou null
  metadata: { cliente_id, periodo, ... }, // jsonb livre para contexto
})
```

É **best-effort**: se a inserção falhar, o erro é logado no console mas a ação principal não é bloqueada.

**Tipos definidos** (em `TipoEvento`): `backup_gerado`, `cliente_criado`, `cliente_excluido`, `usuario_criado`, `usuario_excluido`, `importar_xlsx`, `entrada_reagendada`. Adicione novos tipos no union conforme for criando features.

## Antes de commitar

- Rode `npm run build` para garantir que não há erros de TypeScript.
