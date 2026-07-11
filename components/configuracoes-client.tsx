'use client'

import { useState, useTransition } from 'react'
import { useTheme } from 'next-themes'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card'
import { toast } from 'sonner'
import { atualizarPerfilProprio, alterarSenhaPropria } from '@/app/actions/auth'
import { User, Lock, Palette, Mail, Shield, Building2, Check, Sun, Moon, Monitor } from 'lucide-react'

type Props = {
  perfil: {
    nome: string
    email: string
    papel: 'admin' | 'cliente'
    cliente_id: string | null
    created_at: string
  }
  nomeCliente: string | null
}

export default function ConfiguracoesClient({ perfil, nomeCliente }: Props) {
  const { theme, setTheme } = useTheme()

  // — Perfil —
  const [nome, setNome] = useState(perfil.nome)
  const [isPendingNome, startNome] = useTransition()

  const handleSalvarNome = (e: React.FormEvent) => {
    e.preventDefault()
    startNome(async () => {
      const res = await atualizarPerfilProprio(nome)
      if (res.error) {
        toast.error(res.error)
      } else {
        toast.success(res.message)
      }
    })
  }

  // — Senha —
  const [senha, setSenha] = useState('')
  const [confirmar, setConfirmar] = useState('')
  const [isPendingSenha, startSenha] = useTransition()

  const handleAlterarSenha = (e: React.FormEvent) => {
    e.preventDefault()
    startSenha(async () => {
      const res = await alterarSenhaPropria(senha, confirmar)
      if (res.error) {
        toast.error(res.error)
      } else {
        toast.success(res.message)
        setSenha('')
        setConfirmar('')
      }
    })
  }

  const temas = [
    { value: 'light', label: 'Claro', icon: Sun },
    { value: 'dark', label: 'Escuro', icon: Moon },
    { value: 'system', label: 'Sistema', icon: Monitor },
  ] as const

  const dataCriacao = new Date(perfil.created_at).toLocaleDateString('pt-BR', {
    day: '2-digit',
    month: 'long',
    year: 'numeric',
  })

  return (
    <div className="space-y-6 max-w-2xl">
      <div>
        <h1 className="text-2xl font-bold text-foreground">Configurações</h1>
        <p className="text-muted-foreground mt-1">Gerencie seu perfil, senha e aparência.</p>
      </div>

      {/* Informações da Conta */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-lg">
            <User className="h-5 w-5 text-primary" />
            Informações da Conta
          </CardTitle>
          <CardDescription>Dados básicos da sua conta no sistema.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="flex items-center gap-3 rounded-lg border border-border bg-muted/50 px-4 py-3">
              <Mail className="h-4 w-4 text-muted-foreground shrink-0" />
              <div className="min-w-0">
                <p className="text-xs text-muted-foreground">E-mail</p>
                <p className="text-sm font-medium text-foreground truncate">{perfil.email}</p>
              </div>
            </div>
            <div className="flex items-center gap-3 rounded-lg border border-border bg-muted/50 px-4 py-3">
              <Shield className="h-4 w-4 text-muted-foreground shrink-0" />
              <div className="min-w-0">
                <p className="text-xs text-muted-foreground">Função</p>
                <p className="text-sm font-medium text-foreground capitalize">{perfil.papel}</p>
              </div>
            </div>
            {nomeCliente && (
              <div className="flex items-center gap-3 rounded-lg border border-border bg-muted/50 px-4 py-3">
                <Building2 className="h-4 w-4 text-muted-foreground shrink-0" />
                <div className="min-w-0">
                  <p className="text-xs text-muted-foreground">Cliente</p>
                  <p className="text-sm font-medium text-foreground truncate">{nomeCliente}</p>
                </div>
              </div>
            )}
            <div className="flex items-center gap-3 rounded-lg border border-border bg-muted/50 px-4 py-3">
              <User className="h-4 w-4 text-muted-foreground shrink-0" />
              <div className="min-w-0">
                <p className="text-xs text-muted-foreground">Membro desde</p>
                <p className="text-sm font-medium text-foreground">{dataCriacao}</p>
              </div>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Editar Nome */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-lg">
            <User className="h-5 w-5 text-primary" />
            Nome de Exibição
          </CardTitle>
          <CardDescription>Este nome será exibido na barra lateral e nos registros de alterações.</CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={handleSalvarNome} className="flex flex-col sm:flex-row gap-3">
            <div className="flex-1 space-y-1.5">
              <Label htmlFor="nome" className="sr-only">Nome</Label>
              <Input
                id="nome"
                value={nome}
                onValueChange={setNome}
                placeholder="Seu nome"
                disabled={isPendingNome}
              />
            </div>
            <Button type="submit" disabled={isPendingNome || nome.trim() === perfil.nome} className="shrink-0">
              {isPendingNome ? 'Salvando...' : 'Salvar nome'}
            </Button>
          </form>
        </CardContent>
      </Card>

      {/* Alterar Senha */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-lg">
            <Lock className="h-5 w-5 text-primary" />
            Alterar Senha
          </CardTitle>
          <CardDescription>Defina uma nova senha de acesso. Mínimo de 6 caracteres.</CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={handleAlterarSenha} className="space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="nova_senha">Nova senha</Label>
              <Input
                id="nova_senha"
                type="password"
                value={senha}
                onValueChange={setSenha}
                placeholder="••••••••"
                disabled={isPendingSenha}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="confirmar_senha">Confirmar nova senha</Label>
              <Input
                id="confirmar_senha"
                type="password"
                value={confirmar}
                onValueChange={setConfirmar}
                placeholder="••••••••"
                disabled={isPendingSenha}
              />
            </div>
            <Button type="submit" disabled={isPendingSenha || !senha}>
              {isPendingSenha ? 'Alterando...' : 'Alterar senha'}
            </Button>
          </form>
        </CardContent>
      </Card>

      {/* Aparência */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-lg">
            <Palette className="h-5 w-5 text-primary" />
            Aparência
          </CardTitle>
          <CardDescription>Escolha entre tema claro, escuro ou automático do sistema.</CardDescription>
        </CardHeader>
        <CardContent>
          <div className="grid grid-cols-3 gap-3">
            {temas.map((t) => {
              const Icon = t.icon
              const isActive = theme === t.value
              return (
                <button
                  key={t.value}
                  type="button"
                  onClick={() => setTheme(t.value)}
                  className={`relative flex flex-col items-center gap-2 rounded-xl border-2 px-4 py-5 text-sm font-medium transition-all ${
                    isActive
                      ? 'border-primary bg-primary/10 text-primary shadow-sm'
                      : 'border-border bg-card text-muted-foreground hover:border-primary/40 hover:bg-accent/50'
                  }`}
                >
                  {isActive && (
                    <span className="absolute top-2 right-2">
                      <Check className="h-4 w-4 text-primary" />
                    </span>
                  )}
                  <Icon className="h-6 w-6" />
                  {t.label}
                </button>
              )
            })}
          </div>
        </CardContent>
      </Card>
    </div>
  )
}
