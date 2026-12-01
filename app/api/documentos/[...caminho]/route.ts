import { NextResponse } from 'next/server'
import { createAdminClient } from '@/lib/supabase/server'
import { getSession } from '@/lib/auth'

export const dynamic = 'force-dynamic'

/**
 * Serve documentos do bucket "postagens" com o Content-Type correto.
 *
 * Por que existe: o CDN do Supabase Storage serve os arquivos do bucket como
 * `text/plain` (com `x-content-type-options: nosniff`), independentemente do
 * Content-Type enviado no upload. Com `text/plain` o navegador exibe o
 * CÓDIGO-FONTE do HTML em vez de renderizar a página — por isso o preview
 * dos documentos HTML não batia com o navegador real.
 *
 * Esta rota busca o objeto no Storage com a service role e devolve o
 * conteúdo com o mime correto (ex: `text/html; charset=utf-8`), permitindo
 * que o mini navegador (e a "abrir em nova aba") renderizem o documento.
 *
 * Segurança:
 * - Exige sessão autenticada (`getSession`).
 * - O caminho segue o padrao `<calendarioId>/<arquivo>`. O `calendarioId` e
 *   validado contra o perfil do usuario: admin acessa tudo, cliente so o
 *   proprio calendario. Isto e MAIS restritivo que o bucket, que hoje e
 *   publico (qualquer pessoa com a URL acessa sem login).
 * - Extensao precisa estar na lista de tipos permitidos.
 * - `Content-Security-Policy` restritiva: o documento roda isolado, sem
 *   poder chamar a API do app.
 */
const TIPOS_PERMITIDOS: Record<string, string> = {
  html: 'text/html; charset=utf-8',
  htm: 'text/html; charset=utf-8',
  svg: 'image/svg+xml',
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  webp: 'image/webp',
  gif: 'image/gif',
  mp4: 'video/mp4',
  webm: 'video/webm',
}

/**
 * Admin acessa qualquer calendario; cliente so os calendarios do seu perfil.
 */
async function usuarioPodeAcessarCalendario(userId: string, calendarioId: string): Promise<boolean> {
  if (!calendarioId) return false

  const supabase = await createAdminClient()

  const { data: perfil } = await supabase
    .from('usuarios')
    .select('papel, ativo, cliente_id')
    .eq('id', userId)
    .maybeSingle()

  if (!perfil || !perfil.ativo) return false
  if (perfil.papel === 'admin') return true

  const { data: calendario } = await supabase
    .from('calendarios')
    .select('id, cliente_id')
    .eq('id', calendarioId)
    .maybeSingle()

  return !!calendario && calendario.cliente_id === perfil.cliente_id
}

export async function GET(
  request: Request,
  { params }: { params: Promise<{ caminho: string[] }> }
) {
  const user = await getSession()
  if (!user) {
    return new NextResponse('Não autorizado', { status: 401 })
  }

  const { caminho } = await params
  const path = (caminho ?? []).map((p) => decodeURIComponent(p)).join('/')

  if (!path || path.includes('..')) {
    return new NextResponse('Caminho inválido', { status: 400 })
  }

  const extensao = path.split('.').pop()?.toLowerCase() ?? ''
  const contentType = TIPOS_PERMITIDOS[extensao]
  if (!contentType) {
    return new NextResponse('Tipo de arquivo não suportado', { status: 415 })
  }

  // O caminho comeca com o id do calendario: valida que o usuario pode
  // acessar aquele calendario antes de servir o arquivo.
  const calendarioId = path.split('/')[0]
  const permitido = await usuarioPodeAcessarCalendario(user.id, calendarioId)
  if (!permitido) {
    return new NextResponse('Acesso negado', { status: 403 })
  }

  const supabase = await createAdminClient()
  const { data, error } = await supabase.storage.from('postagens').download(path)

  if (error || !data) {
    return new NextResponse('Arquivo não encontrado', { status: 404 })
  }

  const buffer = await data.arrayBuffer()

  return new NextResponse(buffer, {
    status: 200,
    headers: {
      'Content-Type': contentType,
      'Cache-Control': 'private, max-age=300',
      // Documento isolado: nao acessa a API nem o storage do app.
      'Content-Security-Policy':
        "default-src 'none'; img-src data: blob: https:; media-src data: blob: https:; style-src 'unsafe-inline' https:; script-src 'unsafe-inline' 'unsafe-eval'; font-src data: https:; connect-src 'none'; frame-ancestors 'self'",
      'X-Content-Type-Options': 'nosniff',
    },
  })
}
