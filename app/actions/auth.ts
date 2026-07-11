'use server'

import { redirect } from 'next/navigation'
import { revalidatePath } from 'next/cache'
import { createClient, createAdminClient } from '@/lib/supabase/server'
import { getProfile } from '@/lib/auth'

export async function login(prevState: unknown, formData: FormData) {
  const supabase = await createClient()

  const email = String(formData.get('email') || '')
  const password = String(formData.get('password') || '')

  if (!email || !password) {
    return { error: 'Preencha e-mail e senha.' }
  }

  const { error } = await supabase.auth.signInWithPassword({
    email,
    password,
  })

  if (error) {
    console.error('[LOGIN ERROR]', error.message, error.status)
    return { error: `Erro: ${error.message} (código ${error.status})` }
  }

  revalidatePath('/', 'layout')

  const {
    data: { user },
  } = await supabase.auth.getUser()

  console.log('[LOGIN] user after signin:', user?.id, user?.email)

  if (!user) {
    console.error('[LOGIN] No user returned after signin')
    return { error: 'Não foi possível obter a sessão.' }
  }

  const { data: profile, error: profileError } = await supabase
    .from('usuarios')
    .select('papel, ativo')
    .eq('id', user.id)
    .single()

  console.log('[LOGIN] profile:', profile, 'error:', profileError)

  redirect(profile?.papel === 'admin' ? '/admin' : '/cliente')
}

export async function logout() {
  const supabase = await createClient()
  await supabase.auth.signOut()
  redirect('/login')
}

export async function resetPassword(prevState: unknown, formData: FormData) {
  const supabase = await createClient()
  const email = String(formData.get('email') || '')

  if (!email) {
    return { error: 'Informe o e-mail.' }
  }

  const { error } = await supabase.auth.resetPasswordForEmail(email, {
    redirectTo: `${process.env.NEXT_PUBLIC_SITE_URL}/api/auth/callback?next=/atualizar-senha`,
  })

  if (error) {
    console.error('[RESET PASSWORD ERROR]', error)
    return { error: 'Não foi possível enviar o e-mail de redefinição: ' + error.message }
  }

  return { success: true, message: 'E-mail de redefinição enviado.' }
}

export async function atualizarPerfilProprio(nome: string) {
  const { profile } = await getProfile()
  const nomeTrim = nome.trim()

  if (!nomeTrim || nomeTrim.length < 2) {
    return { error: 'O nome deve ter pelo menos 2 caracteres.' }
  }

  if (nomeTrim.length > 100) {
    return { error: 'O nome deve ter no máximo 100 caracteres.' }
  }

  // Usa admin client para contornar RLS (clientes não podem UPDATE em usuarios)
  const admin = await createAdminClient()

  const { error } = await admin
    .from('usuarios')
    .update({ nome: nomeTrim })
    .eq('id', profile.id)

  if (error) {
    return { error: 'Erro ao atualizar nome: ' + error.message }
  }

  // Atualiza os metadados do auth.users também
  await admin.auth.admin.updateUserById(profile.id, {
    user_metadata: { nome: nomeTrim },
  })

  revalidatePath('/', 'layout')
  return { success: true, message: 'Nome atualizado com sucesso.' }
}

export async function alterarSenhaPropria(senha: string, confirmarSenha: string) {
  await getProfile() // garante que está autenticado

  if (!senha || senha.length < 6) {
    return { error: 'A senha deve ter pelo menos 6 caracteres.' }
  }

  if (senha !== confirmarSenha) {
    return { error: 'As senhas não coincidem.' }
  }

  const supabase = await createClient()

  const { error } = await supabase.auth.updateUser({ password: senha })

  if (error) {
    return { error: 'Erro ao alterar senha: ' + error.message }
  }

  return { success: true, message: 'Senha alterada com sucesso.' }
}

