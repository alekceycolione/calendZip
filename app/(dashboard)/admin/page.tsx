import { getCalendarioAdmin } from '@/app/actions/calendario'
import type { CalendarioComEntradas } from '@/app/actions/calendario'
import { listarAlteracoes } from '@/app/actions/admin'
import type { AlteracaoComDetalhes } from '@/app/actions/admin'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { CalendarDays, Users, Bell, FileSpreadsheet, ArrowRight } from 'lucide-react'
import { ExportButton } from '@/components/export-button'
import Link from 'next/link'
import { badgeDe, labelDe, type StatusEntrada } from '@/lib/status'

export default async function AdminPage() {
  const calendarios: CalendarioComEntradas[] = await getCalendarioAdmin()
  const alteracoes: AlteracaoComDetalhes[] = await listarAlteracoes()

  const listaCalendarios = Array.isArray(calendarios) ? calendarios : [calendarios]
  const totalEntradas = listaCalendarios.reduce(
    (acc, c) => acc + (c.entradas?.length || 0),
    0
  )

  const naoVistas = alteracoes.filter((a) => {
    const notif = (a as unknown as { notificacoes?: { estado: string }[] }).notificacoes
    return !notif || notif.some((n) => n.estado === 'falha' || n.estado === 'falha_definitiva')
  }).length

  // Postagens de cada etapa do fluxo, em todos os calendários.
  // O dashboard mistura clientes diferentes — cada postagem precisa dizer de
  // quem é, senão não há como saber a quem avisar.
  const nomeDoCliente = new Map<string, string>()
  for (const c of listaCalendarios) {
    if (c.clientes?.nome) nomeDoCliente.set(c.id, c.clientes.nome)
  }

  const porStatus = (status: StatusEntrada) =>
    listaCalendarios.flatMap((c) =>
      (c.entradas ?? [])
        .filter((e) => e.status === status)
        .map((e) => ({ ...e, clienteNome: nomeDoCliente.get(c.id) ?? 'Sem cliente' }))
    )

  const aguardando = porStatus('aguardando_aprovacao')
  const modificacoes = porStatus('modificacoes_pedidas')
  const prontosParaPublicar = porStatus('aprovado')

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-3xl font-bold tracking-tight text-foreground">Dashboard</h1>
          <p className="text-muted-foreground">Visão geral dos calendários e atividades recentes.</p>
        </div>
        <ExportButton />
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <MetricCard
          title="Calendários"
          value={calendarios.length}
          icon={<CalendarDays className="h-5 w-5" />}
        />
        <MetricCard
          title="Postagens"
          value={totalEntradas}
          icon={<FileSpreadsheet className="h-5 w-5" />}
        />
        <MetricCard
          title="Clientes"
          value={calendarios.length}
          icon={<Users className="h-5 w-5" />}
        />
        <MetricCard
          title="Alterações recentes"
          value={alteracoes.length}
          icon={<Bell className="h-5 w-5" />}
        />
      </div>

      {/* ---------------- Fluxo de aprovação ---------------- */}
      <div className="rounded-xl border bg-card shadow-sm p-6 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-semibold">Fluxo de aprovação</h2>
            <p className="text-sm text-muted-foreground">
              O que está esperando por você em cada etapa.
            </p>
          </div>
          <Link href="/admin/calendarios?view=board">
            <Button variant="outline" size="sm">
              Abrir board do fluxo
              <ArrowRight className="ml-2 h-4 w-4" />
            </Button>
          </Link>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <FluxoCard
            status="aguardando_aprovacao"
            total={aguardando.length}
            entradas={aguardando}
            vazio="Nenhuma postagem aguardando o cliente."
            destaque="Esperando o cliente revisar"
          />
          <FluxoCard
            status="modificacoes_pedidas"
            total={modificacoes.length}
            entradas={modificacoes}
            vazio="Nenhuma alteração pedida."
            destaque="Você precisa corrigir"
          />
          <FluxoCard
            status="aprovado"
            total={prontosParaPublicar.length}
            entradas={prontosParaPublicar}
            vazio="Nenhuma postagem pronta para publicar."
            destaque="Falta publicar"
          />
        </div>
      </div>

      <div className="rounded-xl border bg-card shadow-sm p-6">
        <h2 className="text-lg font-semibold mb-4">Alterações mais recentes</h2>
        {alteracoes.slice(0, 5).length === 0 ? (
          <p className="text-muted-foreground text-sm">Nenhuma alteração registrada ainda.</p>
        ) : (
          <ul className="space-y-3">
            {alteracoes.slice(0, 5).map((a) => (
              <li key={a.id} className="flex items-start justify-between border-b last:border-0 pb-3 last:pb-0">
                <div>
                  <p className="text-sm font-medium">
                    {a.usuarios?.nome} editou #{a.entradas?.numero} — {a.entradas?.tema}
                  </p>
                  <p className="text-xs text-muted-foreground">
                    {new Date(a.criado_em).toLocaleString('pt-BR')}
                  </p>
                </div>
                <Badge variant="outline">
                  {Object.keys(a.diff).length} campo(s)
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
 * Card de uma etapa do fluxo: total + as postagens que estão nela.
 * O link de cada postagem abre a postagem direto no calendário (o dialog
 * de edição), não a listagem — é de lá que sai a ação da etapa.
 */
function FluxoCard({
  status,
  total,
  entradas,
  vazio,
  destaque,
}: {
  status: StatusEntrada
  total: number
  entradas: Array<{
    id: string
    numero: number
    tema: string | null
    data_post: string
    calendario_id: string
    clienteNome: string
  }>
  vazio: string
  destaque: string
}) {
  return (
    <Card>
      <CardHeader className="pb-2">
        <div className="flex items-center justify-between gap-2">
          <Badge variant="outline" className={badgeDe(status)}>
            {labelDe(status)}
          </Badge>
          <span className="text-2xl font-bold tabular-nums">{total}</span>
        </div>
        <CardTitle className="text-xs font-normal text-muted-foreground">{destaque}</CardTitle>
      </CardHeader>
      <CardContent>
        {entradas.length === 0 ? (
          <p className="text-xs text-muted-foreground">{vazio}</p>
        ) : (
          <ul className="space-y-1.5">
            {entradas.slice(0, 5).map((e) => (
              <li key={e.id}>
                <Link
                  href={`/admin/calendarios?id=${e.calendario_id}&view=board&entrada=${e.id}`}
                  className="flex items-baseline gap-2 text-sm hover:underline"
                >
                  <span className="font-medium tabular-nums">#{e.numero}</span>
                  <span className="truncate">{e.tema || 'sem tema'}</span>
                </Link>
                <p className="text-[11px] text-muted-foreground">{e.clienteNome}</p>
              </li>
            ))}
            {entradas.length > 5 && (
              <li className="text-xs text-muted-foreground">
                +{entradas.length - 5} outra(s)
              </li>
            )}
          </ul>
        )}
      </CardContent>
    </Card>
  )
}
