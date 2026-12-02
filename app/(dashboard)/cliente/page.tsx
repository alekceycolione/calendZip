import { getCalendarioDoCliente, listarAlteracoesDoCalendario } from '@/app/actions/calendario'
import { getProfile } from '@/lib/auth'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import {
  FileSpreadsheet,
  Clock,
  Edit,
  CheckCircle,
  ThumbsUp,
  ArrowRight,
  CalendarOff,
  Eye,
} from 'lucide-react'
import Link from 'next/link'
import { badgeDe, labelDe } from '@/lib/status'

export default async function ClientePage() {
  const { profile } = await getProfile()
  const calendario = await getCalendarioDoCliente()

  if (!calendario) {
    return (
      <div className="space-y-6">
        <div>
          <h1 className="text-3xl font-bold tracking-tight text-foreground">Olá, {profile.nome}!</h1>
          <p className="text-muted-foreground">
            Acompanhe o andamento das postagens e as alterações recentes no seu calendário.
          </p>
        </div>
        <div className="flex flex-col items-center justify-center gap-3 rounded-xl border border-dashed bg-card p-12 text-center">
          <CalendarOff className="h-10 w-10 text-muted-foreground/50" />
          <h2 className="text-xl font-semibold">Seu calendário ainda não foi criado</h2>
          <p className="max-w-md text-sm text-muted-foreground">
            O administrador precisa importar a planilha (.xlsx) com as postagens para gerar o seu calendário.
            Assim que o import for feito, você verá aqui as métricas e o histórico de postagens.
          </p>
        </div>
      </div>
    )
  }

  const alteracoes = await listarAlteracoesDoCalendario(calendario.id)

  const total = calendario.entradas.length
  const planejado = calendario.entradas.filter((e) => e.status === 'planejado').length
  const aguardando = calendario.entradas.filter((e) => e.status === 'aguardando_aprovacao').length
  const modificacoes = calendario.entradas.filter((e) => e.status === 'modificacoes_pedidas').length
  const aprovado = calendario.entradas.filter((e) => e.status === 'aprovado').length
  const publicado = calendario.entradas.filter((e) => e.status === 'publicado').length
  const porcentagemPublicado = total > 0 ? Math.round((publicado / total) * 100) : 0

  const aguardandoRevisao = calendario.entradas.filter((e) => e.status === 'aguardando_aprovacao')
  const alteracoesPedidas = calendario.entradas.filter((e) => e.status === 'modificacoes_pedidas')

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-3xl font-bold tracking-tight text-foreground">Olá, {profile.nome}!</h1>
          <p className="text-muted-foreground">
            Acompanhe o andamento das postagens e as alterações recentes no seu calendário.
          </p>
        </div>
        <Link href="/cliente/calendario">
          <Button className="gap-2">
            Ver Calendário Editorial
            <ArrowRight className="h-4 w-4" />
          </Button>
        </Link>
      </div>

      {/* ---------------- Fila de trabalho do cliente ---------------- */}
      {(aguardandoRevisao.length > 0 || alteracoesPedidas.length > 0) && (
        <div className="rounded-xl border bg-card shadow-sm p-6 space-y-5">
          <div>
            <h2 className="text-lg font-semibold">Aguardando você</h2>
            <p className="text-sm text-muted-foreground">
              Postagens que precisam da sua aprovação antes de irem ao ar.
            </p>
          </div>

          {aguardandoRevisao.length > 0 && (
            <ListaFluxo
              status="aguardando_aprovacao"
              entradas={aguardandoRevisao}
              vazio=""
              descricao="Abra a postagem, revise o criativo e aprove ou peça alteração."
            />
          )}

          {alteracoesPedidas.length > 0 && (
            <ListaFluxo
              status="modificacoes_pedidas"
              entradas={alteracoesPedidas}
              vazio=""
              descricao="Você pediu alteração e o administrador está corrigindo."
            />
          )}
        </div>
      )}

      {/* Cards de Métricas */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
        <MetricCard
          title="Total de Posts"
          value={total}
          icon={<FileSpreadsheet className="h-5 w-5" />}
        />
        <MetricCard
          title="Aguardando minha aprovação"
          value={aguardando}
          icon={<Eye className="h-5 w-5" />}
        />
        <MetricCard
          title="Alterações Solicitadas"
          value={modificacoes}
          icon={<Edit className="h-5 w-5" />}
        />
        <MetricCard
          title="Aprovados por mim"
          value={aprovado}
          icon={<ThumbsUp className="h-5 w-5" />}
        />
        <MetricCard
          title="Posts Publicados"
          value={publicado}
          icon={<CheckCircle className="h-5 w-5" />}
        />
        <MetricCard
          title="Posts Planejados"
          value={planejado}
          icon={<Clock className="h-5 w-5" />}
        />
      </div>

      {/* Progresso de Publicação */}
      <div className="rounded-xl border bg-card p-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-4">
          <div>
            <h2 className="text-lg font-semibold">Progresso da Grade Editorial</h2>
            <p className="text-sm text-muted-foreground">
              Porcentagem de postagens publicadas nas redes sociais.
            </p>
          </div>
          <span className="text-2xl font-bold text-primary">{porcentagemPublicado}%</span>
        </div>
        <div className="h-3 w-full bg-muted rounded-full overflow-hidden">
          <div
            className="h-full bg-primary transition-all duration-500 rounded-full"
            style={{ width: `${porcentagemPublicado}%` }}
          />
        </div>
      </div>

      {/* Histórico Recente */}
      <div className="rounded-xl border bg-card p-6">
        <h2 className="text-lg font-semibold mb-4">Atividade recente no seu calendário</h2>
        {alteracoes.length === 0 ? (
          <p className="text-muted-foreground text-sm">Nenhuma atividade registrada ainda.</p>
        ) : (
          <ul className="space-y-3">
            {alteracoes.map((a) => (
              <li
                key={a.id}
                className="flex items-start justify-between border-b last:border-0 pb-3 last:pb-0"
              >
                <div>
                  <p className="text-sm font-medium">
                    {a.usuarios?.nome} editou #{a.entradas?.numero} — {a.entradas?.tema}
                  </p>
                  <p className="text-xs text-muted-foreground">
                    {new Date(a.criado_em).toLocaleString('pt-BR')}
                  </p>
                </div>
                <Badge variant="outline">
                  {Object.keys(a.diff).length} campo(s) alterado(s)
                </Badge>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  )
}

function MetricCard({
  title,
  value,
  icon,
}: {
  title: string
  value: number
  icon: React.ReactNode
}) {
  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between pb-2">
        <CardTitle className="text-sm font-medium text-muted-foreground">{title}</CardTitle>
        <div className="text-primary">{icon}</div>
      </CardHeader>
      <CardContent>
        <p className="text-3xl font-bold text-card-foreground">{value}</p>
      </CardContent>
    </Card>
  )
}

/**
 * Lista as postagens de uma etapa do fluxo, com link para o calendário.
 * `status` define o badge exibido.
 */
function ListaFluxo({
  status,
  entradas,
  vazio,
  descricao,
}: {
  status: 'aguardando_aprovacao' | 'modificacoes_pedidas'
  entradas: Array<{ id: string; numero: number; tema: string | null; data_post: string }>
  vazio: string
  descricao: string
}) {
  if (entradas.length === 0) {
    return vazio ? <p className="text-sm text-muted-foreground">{vazio}</p> : null
  }

  return (
    <div className="space-y-2">
      <div className="flex items-center gap-2">
        <Badge variant="outline" className={badgeDe(status)}>
          {labelDe(status)}
        </Badge>
        <span className="text-xs text-muted-foreground">{descricao}</span>
      </div>
      <ul className="divide-y rounded-lg border">
        {entradas.map((e) => (
          <li key={e.id}>
            <Link
              href={`/cliente/calendario?entrada=${e.id}`}
              className="flex items-center justify-between gap-3 px-3 py-2.5 text-sm transition-colors hover:bg-muted/50"
            >
              <span className="flex min-w-0 items-baseline gap-2">
                <span className="font-medium tabular-nums">#{e.numero}</span>
                <span className="truncate">{e.tema || 'sem tema'}</span>
              </span>
              <ArrowRight className="h-4 w-4 shrink-0 text-muted-foreground" />
            </Link>
          </li>
        ))}
      </ul>
    </div>
  )
}
